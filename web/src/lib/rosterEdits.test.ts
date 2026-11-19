import { describe, expect, it } from 'vitest';
import {
    type Batch,
    createRosterEdits,
    edit,
    editMany,
    effectiveCharacters,
    type Failure,
    failureOfRefusal,
    hasPending,
    isQuiet,
    ROSTER_CALL_LIMIT,
    ROSTER_CALL_WINDOW_MS,
    ROSTER_CEILING_MS,
    ROSTER_IDLE_MS,
    ROSTER_ROWS_WAIT_MS,
    type RosterEdits,
    requestFlush,
    retain,
    setOnline,
    setServer,
    settled,
    statusOf,
    step,
} from './rosterEdits';

/*
 * T-S14.5b3: the roster save queue's pure model (lib/rosterEdits.ts; research section 2.4, A231 item 10): the overlay
 * over the server rows, the net diff per flush, the 5 s wait and 15 s ceiling, one flush in flight per account, the
 * call budget, the refusal cases (too quick, stale name, account gone, lobby lock), the connection, and the rows of
 * another tab.
 */

const A = 1;
const server = (entries: Record<string, number>) => new Map(Object.entries(entries));

function start(entries: Record<string, number> = { kafka: 2, robin: 0 }): RosterEdits {
    return setServer(createRosterEdits(), A, server(entries));
}

/** The batch failed before any call went through. */
const failedWith = (s: RosterEdits, batch: Batch, failure: Failure, now: number) =>
    settled(s, batch, { upserted: false, removed: false, failure }, now);

/** Runs `step` and returns the one batch it sends (fails the test if not exactly one). */
function sendOne(s: RosterEdits, now: number): { state: RosterEdits; batch: Batch } {
    const r = step(s, now);
    expect(r.send).toHaveLength(1);
    return { state: r.state, batch: r.send[0] as Batch };
}

describe('the overlay', () => {
    it('shows an edit at once over the server rows; an edit back to the server value leaves nothing to send', () => {
        let s = start();
        s = edit(s, A, 'kafka', 4, 0);
        s = edit(s, A, 'firefly', 0, 10);
        s = edit(s, A, 'robin', 'removed', 20);
        const shown = effectiveCharacters(s, A, server({ kafka: 2, robin: 0 }));
        expect([...shown]).toEqual([
            ['kafka', 4],
            ['firefly', 0],
        ]);
        expect(hasPending(s, A)).toBe(true);
        // Add then remove before a flush, and the levels taken back: nothing at all is sent.
        s = edit(s, A, 'firefly', 'removed', 30);
        s = edit(s, A, 'kafka', 2, 40);
        s = edit(s, A, 'robin', 0, 50);
        expect(hasPending(s, A)).toBe(false);
        expect(step(s, 100_000).send).toEqual([]);
        expect(statusOf(s, A, 100_000)).toEqual({ kind: 'idle' });
    });

    it('one flush carries the net changes: one upsert list and one remove list', () => {
        let s = start();
        s = edit(s, A, 'kafka', 3, 0);
        s = edit(s, A, 'kafka', 5, 100);
        s = edit(s, A, 'seele', 0, 200);
        s = edit(s, A, 'robin', 'removed', 300);
        const { batch } = sendOne(s, 300 + ROSTER_IDLE_MS);
        expect(batch).toEqual({
            accountId: A,
            upserts: [
                { characterName: 'kafka', eidolonLevel: 5 },
                { characterName: 'seele', eidolonLevel: 0 },
            ],
            removes: ['robin'],
        });
    });
});

describe('when a flush goes', () => {
    it('5 s after the last edit; every edit restarts the wait', () => {
        let s = start();
        s = edit(s, A, 'kafka', 3, 0);
        expect(step(s, ROSTER_IDLE_MS - 1).send).toEqual([]);
        expect(step(s, ROSTER_IDLE_MS - 1).wakeAt).toBe(ROSTER_IDLE_MS);
        s = edit(s, A, 'kafka', 4, 3000);
        expect(step(s, ROSTER_IDLE_MS).send).toEqual([]);
        expect(statusOf(s, A, 4000)).toEqual({ kind: 'waiting', due: 3000 + ROSTER_IDLE_MS });
        expect(step(s, 3000 + ROSTER_IDLE_MS).send).toHaveLength(1);
    });

    it('at the latest 15 s after the first unsent edit, while the clicks go on', () => {
        let s = start();
        // Levels 3 to 6 only: a click back to the stored E2 would leave nothing unsent and end the wait.
        for (let t = 0; t <= 16_000; t += 2000) s = edit(s, A, 'kafka', 3 + ((t / 2000) % 4), t);
        expect(step(s, ROSTER_CEILING_MS - 1).send).toEqual([]);
        expect(step(s, ROSTER_CEILING_MS).send).toHaveLength(1);
    });

    it('at once on requestFlush (leaving, hiding the tab, switching account, a copy)', () => {
        let s = start();
        s = edit(s, A, 'kafka', 3, 0);
        s = requestFlush(s, A);
        expect(step(s, 1).send).toHaveLength(1);
    });

    it('not before the server rows are known', () => {
        let s = createRosterEdits();
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        expect(step(s, 10).send).toEqual([]);
        s = setServer(s, A, server({ kafka: 2 }));
        expect(step(s, 10).send).toHaveLength(1);
    });

    it('one flush in flight per account; edits made meanwhile go in the next one', () => {
        let s = start();
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const first = sendOne(s, 0);
        s = first.state;
        expect(statusOf(s, A, 0)).toEqual({ kind: 'saving' });
        s = requestFlush(edit(s, A, 'seele', 1, 10), A);
        expect(step(s, 20).send).toEqual([]);
        s = settled(s, first.batch, { upserted: true, removed: false }, 30);
        const second = sendOne(s, 40);
        expect(second.batch.upserts).toEqual([{ characterName: 'seele', eidolonLevel: 1 }]);
    });

    it('never more than 8 calls in 10 s from this tab', () => {
        let s = createRosterEdits();
        let now = 0;
        let calls = 0;
        // Five accounts, each flushing an upsert and a remove: 10 calls wanted at once.
        for (let id = 1; id <= 5; id++) {
            s = setServer(s, id, server({ robin: 0 }));
            s = editMany(
                s,
                id,
                [
                    ['kafka', 1],
                    ['robin', 'removed'],
                ],
                now,
            );
        }
        s = requestFlush(s);
        let r = step(s, now);
        for (const b of r.send) calls += (b.upserts.length ? 1 : 0) + (b.removes.length ? 1 : 0);
        expect(calls).toBe(ROSTER_CALL_LIMIT);
        expect(r.wakeAt).toBe(ROSTER_CALL_WINDOW_MS);
        s = r.state;
        for (const b of r.send) s = settled(s, b, { upserted: true, removed: true }, now);
        now = ROSTER_CALL_WINDOW_MS - 1;
        expect(step(s, now).send).toEqual([]);
        now = ROSTER_CALL_WINDOW_MS;
        r = step(s, now);
        expect(r.send).toHaveLength(1);
    });
});

describe('outcomes', () => {
    it('success: shown as saved; the values are not sent again before the rows arrive; the rows clear the overlay', () => {
        let s = start();
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = settled(sent.state, sent.batch, { upserted: true, removed: false }, 100);
        expect(statusOf(s, A, 100)).toEqual({ kind: 'saved' });
        expect(step(requestFlush(s), 200).send).toEqual([]);
        s = setServer(s, A, server({ kafka: 3, robin: 0 }));
        expect(hasPending(s, A)).toBe(false);
        expect(effectiveCharacters(s, A, server({ kafka: 3 })).get('kafka')).toBe(3);
    });

    it('too quick: the edits stay; retried after 10, 20, 40, then 60 s', () => {
        let s = start();
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        let now = 0;
        for (const wait of [10_000, 20_000, 40_000, 60_000, 60_000]) {
            const sent = sendOne(s, now);
            s = failedWith(sent.state, sent.batch, { kind: 'too-fast' }, now);
            expect(statusOf(s, A, now)).toEqual({ kind: 'paused', retryAt: now + wait });
            expect(effectiveCharacters(s, A, server({ kafka: 2 })).get('kafka')).toBe(3);
            expect(step(s, now + wait - 1).send).toEqual([]);
            now += wait;
        }
    });

    // Changed by the fix pass (S4): back online, the resend waits for the replayed rows (or ROSTER_ROWS_WAIT_MS).
    it('no connection: kept, marked offline, sent once the connection is back and the rows are replayed', () => {
        let s = start();
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        s = setOnline(s, false);
        s = step(s, 0).state;
        expect(statusOf(s, A, 0)).toEqual({ kind: 'offline' });
        s = setOnline(s, true);
        const held = step(s, 1);
        expect(held.send).toEqual([]);
        expect(held.wakeAt).toBe(1 + ROSTER_ROWS_WAIT_MS);
        s = setServer(held.state, A, server({ kafka: 2, robin: 0 }), true);
        expect(step(s, 2).send).toHaveLength(1);
    });

    it('a result not known (dropped in flight): kept and resent; the resend is diffed against the latest rows', () => {
        let s = start();
        s = requestFlush(edit(s, A, 'robin', 'removed', 0), A);
        const sent = sendOne(s, 0);
        s = failedWith(sent.state, sent.batch, { kind: 'unknown' }, 0);
        expect(statusOf(s, A, 0)).toEqual({ kind: 'offline' });
        // The call did land: the rows show it, nothing is sent again.
        s = setServer(s, A, server({ kafka: 2 }));
        expect(hasPending(s, A)).toBe(false);
        expect(step(s, 60_000).send).toEqual([]);
    });

    // Changed by the fix pass (S4): the rest goes once against the next rows, not at once (one call per name).
    it('a stale name (removed elsewhere, or no longer in the game list): dropped, the rest goes again with the next rows', () => {
        let s = start();
        s = requestFlush(
            editMany(
                s,
                A,
                [
                    ['robin', 'removed'],
                    ['kafka', 'removed'],
                ],
                0,
            ),
            A,
        );
        const sent = sendOne(s, 0);
        const stale = failureOfRefusal('Character "robin" not found on this account');
        s = failedWith(sent.state, sent.batch, stale, 0);
        expect(step(s, 1).send).toEqual([]);
        s = setServer(s, A, server({ kafka: 2 }));
        const again = sendOne(s, 1);
        expect(again.batch.removes).toEqual(['kafka']);
    });

    it('a lobby lock: the batch is rolled back, the module’s sentence kept until the next edit; nothing retried', () => {
        let s = start();
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        // Changed again while the call flew: that newer edit stays.
        s = edit(sent.state, A, 'seele', 1, 5);
        const refusal =
            'Cannot edit characters on this account while you have an account selected in lobby K7QX2. Leave the lobby first.';
        s = failedWith(s, sent.batch, failureOfRefusal(refusal), 10);
        const shown = effectiveCharacters(s, A, server({ kafka: 2, robin: 0 }));
        expect(shown.get('kafka')).toBe(2);
        expect(shown.get('seele')).toBe(1);
        // The newer edit waits as usual (an edit clears the refusal); taken back, nothing is left.
        s = edit(s, A, 'seele', 'removed', 20);
        expect(statusOf(s, A, 20)).toEqual({ kind: 'idle' });
        s = requestFlush(edit(start(), A, 'kafka', 3, 0), A);
        const again = sendOne(s, 0);
        s = failedWith(again.state, again.batch, failureOfRefusal(refusal), 0);
        expect(statusOf(s, A, 0)).toEqual({ kind: 'refused', message: refusal });
        expect(step(s, 120_000).send).toEqual([]);
    });

    it('the upsert landed and the remove was refused: only the remove is rolled back', () => {
        let s = start();
        s = requestFlush(
            editMany(
                s,
                A,
                [
                    ['kafka', 4],
                    ['robin', 'removed'],
                ],
                0,
            ),
            A,
        );
        const sent = sendOne(s, 0);
        s = settled(
            sent.state,
            sent.batch,
            { upserted: true, removed: false, failure: { kind: 'refused', message: 'No.' } },
            0,
        );
        const shown = effectiveCharacters(s, A, server({ kafka: 2, robin: 0 }));
        expect(shown.get('kafka')).toBe(4);
        expect(shown.get('robin')).toBe(0);
    });

    it('the account is gone: its queue is forgotten', () => {
        let s = start();
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = failedWith(sent.state, sent.batch, failureOfRefusal('HSR account not found'), 0);
        expect(s.accounts[A]).toBeUndefined();
    });
});

describe('rows from elsewhere and the account list', () => {
    it('another tab wrote the same value: the overlay entry goes; a different value: ours is sent (last write wins)', () => {
        let s = start();
        s = edit(s, A, 'kafka', 5, 0);
        s = edit(s, A, 'seele', 2, 0);
        s = setServer(s, A, server({ kafka: 5, robin: 0, seele: 4 }));
        const { batch } = sendOne(requestFlush(s, A), 1);
        expect(batch.upserts).toEqual([{ characterName: 'seele', eidolonLevel: 2 }]);
        expect(batch.removes).toEqual([]);
    });

    it('a removal the server already shows is not sent', () => {
        let s = start();
        s = edit(s, A, 'robin', 'removed', 0);
        s = setServer(s, A, server({ kafka: 2 }));
        expect(hasPending(s, A)).toBe(false);
    });

    it('retain forgets accounts no longer listed, but not one with a call on its way', () => {
        let s = start();
        s = setServer(s, 2, server({}));
        s = requestFlush(edit(s, 2, 'kafka', 0, 0), 2);
        const sent = sendOne(s, 0);
        s = retain(sent.state, new Set([A]));
        expect(s.accounts[2]).toBeDefined();
        expect(isQuiet(s, [2])).toBe(false);
        s = settled(s, sent.batch, { upserted: true, removed: false }, 1);
        expect(isQuiet(s)).toBe(true);
        s = retain(s, new Set([A]));
        expect(s.accounts[2]).toBeUndefined();
    });
});

describe('failureOfRefusal', () => {
    it('reads the module’s texts', () => {
        expect(failureOfRefusal('You are doing that too quickly. Please wait a moment.')).toEqual({
            kind: 'too-fast',
        });
        expect(failureOfRefusal('Not your account')).toEqual({ kind: 'gone' });
        expect(failureOfRefusal('Invalid character: "nobody"')).toEqual({
            kind: 'stale',
            name: 'nobody',
        });
        expect(failureOfRefusal('Something else')).toEqual({
            kind: 'refused',
            message: 'Something else',
        });
    });
});
