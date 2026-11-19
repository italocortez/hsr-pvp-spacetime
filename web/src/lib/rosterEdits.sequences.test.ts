import { describe, expect, it } from 'vitest';
import {
    type Batch,
    createRosterEdits,
    dismissRefusal,
    edit,
    editMany,
    effectiveCharacters,
    type Failure,
    failureOfRefusal,
    hasPending,
    type Outcome,
    ROSTER_IDLE_MS,
    ROSTER_ROWS_WAIT_MS,
    type RosterEdits,
    requestFlush,
    requestLeaveFlush,
    restoreLevel,
    retain,
    retry,
    setOnline,
    setServer,
    settled,
    statusOf,
    step,
    type Want,
} from './rosterEdits';

/*
 * T-S14.5b3 fix pass: the review's failing sequences (probe P1, P1b, P2, P3, P5, P7) as tests of the pure model, the
 * fix pass's rules for them (S1, S4, M1, M2, M4, lows 1 and 2), and a seeded randomised run of the model against a
 * simulated server.
 *
 * T-S14.5b3 second fix pass: the second review's sequences (S1 in its two-call and single-call forms, lows 1, 2, 3
 * and 5) and a stricter simulated server for the randomised run (M1); its rules are in the comment above `play`.
 */

const A = 1;
const server = (entries: Record<string, number>) => new Map(Object.entries(entries));
const shown = (s: RosterEdits, rows: ReadonlyMap<string, number>) =>
    Object.fromEntries([...effectiveCharacters(s, A, rows)].sort(([x], [y]) => (x < y ? -1 : 1)));

/** A batch that failed before any call went through. */
const fail = (failure: Failure): Outcome => ({ upserted: false, removed: false, failure });
const removeAll = (names: readonly string[]) => names.map((n) => [n, 'removed'] as const);
const notFound = (name: string) => `Character "${name}" not found on this account`;

function sendOne(s: RosterEdits, now: number): { state: RosterEdits; batch: Batch } {
    const r = step(s, now);
    expect(r.send).toHaveLength(1);
    return { state: r.state, batch: r.send[0] as Batch };
}

describe('the review’s sequences', () => {
    it('S1 (P1): an edit back to the old value while the call flies is sent after it; never "Saved" over E3', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }));
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = edit(sent.state, A, 'kafka', 0, 50);
        expect(shown(s, server({ kafka: 0 }))).toEqual({ kafka: 0 });
        expect(hasPending(s, A)).toBe(true);
        s = settled(s, sent.batch, { upserted: true, removed: false }, 100);
        // Before the rows: E0 is unsent against the E3 that landed.
        expect(statusOf(s, A, 100).kind).toBe('waiting');
        s = setServer(s, A, server({ kafka: 3 }));
        expect(shown(s, server({ kafka: 3 }))).toEqual({ kafka: 0 });
        const again = sendOne(requestFlush(s, A), 200);
        expect(again.batch.upserts).toEqual([{ characterName: 'kafka', eidolonLevel: 0 }]);
    });

    it('S1 (P1b): Add all in flight, then Owned pressed on one: the removal is sent after the add', () => {
        let s = setServer(createRosterEdits(), A, server({}));
        s = requestFlush(
            editMany(
                s,
                A,
                [
                    ['kafka', 0],
                    ['seele', 0],
                ],
                0,
            ),
            A,
        );
        const sent = sendOne(s, 0);
        s = edit(sent.state, A, 'kafka', 'removed', 50);
        s = settled(s, sent.batch, { upserted: true, removed: false }, 100);
        s = setServer(s, A, server({ kafka: 0, seele: 0 }));
        expect(shown(s, server({ kafka: 0, seele: 0 }))).toEqual({ seele: 0 });
        const again = sendOne(requestFlush(s, A), 200);
        expect(again.batch).toMatchObject({ upserts: [], removes: ['kafka'] });
    });

    it('S1: the same with a result not known that did land: sent once the rows are replayed', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }));
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = edit(sent.state, A, 'kafka', 0, 50);
        s = setOnline(s, false);
        s = settled(s, sent.batch, fail({ kind: 'unknown' }), 60);
        // Old rows fed while the connection is down change nothing.
        s = setServer(s, A, server({ kafka: 0 }));
        expect(shown(s, server({ kafka: 0 }))).toEqual({ kafka: 0 });
        s = setOnline(s, true);
        s = setServer(s, A, server({ kafka: 3 }), true);
        const again = sendOne(s, 100);
        expect(again.batch.upserts).toEqual([{ characterName: 'kafka', eidolonLevel: 0 }]);
    });

    it('S1: an edit back to the old value during a flight whose result is unknown and did not land is resent once', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }));
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = edit(sent.state, A, 'kafka', 0, 50);
        s = settled(s, sent.batch, fail({ kind: 'unknown' }), 60);
        // No fresh rows within the wait: E0 is sent anyway (the uncertain E3 may have landed).
        const r = step(s, 60 + 10_000);
        expect(r.send).toHaveLength(1);
        expect(r.send[0]?.upserts).toEqual([{ characterName: 'kafka', eidolonLevel: 0 }]);
    });

    it('low 1 (P2): an edit made and undone during a flight leaves no early timer', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0, seele: 0 }));
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = edit(sent.state, A, 'seele', 2, 10);
        s = edit(s, A, 'seele', 0, 20);
        s = settled(
            s,
            sent.batch,
            { upserted: false, removed: false, failure: { kind: 'refused', message: 'x' } },
            30,
        );
        s = edit(s, A, 'seele', 1, 100_000);
        expect(step(s, 100_001).send).toEqual([]);
        expect(step(s, 100_000 + ROSTER_IDLE_MS).send).toHaveLength(1);
    });

    it('low 2 (P7): after "too quickly", undoing everything ends the pause and its count', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }));
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = settled(sent.state, sent.batch, fail({ kind: 'too-fast' }), 10);
        s = edit(s, A, 'kafka', 0, 20);
        expect(statusOf(s, A, 20)).toEqual({ kind: 'idle' });
        s = edit(s, A, 'kafka', 2, 500_000);
        expect(statusOf(s, A, 500_000)).toEqual({ kind: 'waiting', due: 500_000 + ROSTER_IDLE_MS });
        // The next "too quickly" starts the steps again at 10 s.
        const next = sendOne(s, 500_000 + ROSTER_IDLE_MS);
        s = settled(next.state, next.batch, fail({ kind: 'too-fast' }), 600_000);
        expect(statusOf(s, A, 600_000)).toEqual({ kind: 'paused', retryAt: 610_000 });
    });

    it('M1 (P3): a confirmed value whose rows were never read, changed elsewhere: the next fresh rows win', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }));
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = settled(sent.state, sent.batch, { upserted: true, removed: false }, 10);
        // The view was left before its rows were read; another device set E5; the view opens again.
        s = setServer(s, A, server({ kafka: 5 }), true);
        expect(shown(s, server({ kafka: 5 }))).toEqual({ kafka: 5 });
        expect(hasPending(s, A)).toBe(false);
        expect(step(requestFlush(s), 600_000).send).toEqual([]);
        expect(statusOf(s, A, 600_000)).toEqual({ kind: 'saved' });
    });

    it('M1: an edit made after the confirmed value is still sent over the fresh rows', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }));
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = settled(sent.state, sent.batch, { upserted: true, removed: false }, 10);
        s = edit(s, A, 'kafka', 4, 20);
        s = setServer(s, A, server({ kafka: 5 }), true);
        expect(sendOne(requestFlush(s), 30).batch.upserts).toEqual([
            { characterName: 'kafka', eidolonLevel: 4 },
        ]);
    });

    it('S4 (P5): Remove all, dropped in flight, it did land: after the reconnect one look at the rows, no call', () => {
        const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'];
        let s = setServer(createRosterEdits(), A, new Map(names.map((n) => [n, 0])));
        s = requestFlush(editMany(s, A, removeAll(names), 0), A);
        const sent = sendOne(s, 0);
        s = setOnline(sent.state, false);
        s = settled(s, sent.batch, fail({ kind: 'unknown' }), 1);
        s = setOnline(s, true);
        // Connected, the rows not replayed yet: nothing goes.
        expect(step(s, 2).send).toEqual([]);
        s = setServer(s, A, new Map(), true);
        expect(hasPending(s, A)).toBe(false);
        expect(step(s, 3).send).toEqual([]);
    });

    it('S4: a "not found" refusal for a group removal resends the rest once with the next rows', () => {
        const names = ['a', 'b', 'c', 'd', 'e', 'f'];
        let s = setServer(createRosterEdits(), A, new Map(names.map((n) => [n, 0])));
        s = requestFlush(editMany(s, A, removeAll(names), 0), A);
        const sent = sendOne(s, 0);
        // Another tab removed a, b and c meanwhile.
        s = settled(sent.state, sent.batch, fail(failureOfRefusal(notFound('a'))), 10);
        expect(step(s, 11).send).toEqual([]);
        s = setServer(s, A, server({ d: 0, e: 0, f: 0 }));
        expect(sendOne(s, 12).batch.removes).toEqual(['d', 'e', 'f']);
    });

    it('S4: with no rows coming (the view closed), the resend goes after ROSTER_ROWS_WAIT_MS', () => {
        let s = setServer(createRosterEdits(), A, server({ a: 0, b: 0 }));
        s = requestFlush(
            editMany(
                s,
                A,
                [
                    ['a', 'removed'],
                    ['b', 'removed'],
                ],
                0,
            ),
            A,
        );
        const sent = sendOne(s, 0);
        s = settled(sent.state, sent.batch, fail(failureOfRefusal(notFound('a'))), 10);
        const held = step(s, 11);
        expect(held.send).toEqual([]);
        expect(held.wakeAt).toBe(10 + ROSTER_ROWS_WAIT_MS);
        expect(sendOne(held.state, 10 + ROSTER_ROWS_WAIT_MS).batch.removes).toEqual(['b']);
    });

    it('M2: a server failure keeps the edits, shows "failed", retries only on Try again or a new edit', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }));
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = settled(sent.state, sent.batch, fail({ kind: 'internal' }), 10);
        expect(statusOf(s, A, 10)).toEqual({ kind: 'failed' });
        expect(shown(s, server({ kafka: 0 }))).toEqual({ kafka: 3 });
        expect(step(s, 3_600_000).send).toEqual([]);
        expect(sendOne(retry(s, A), 3_600_000).batch.upserts).toEqual([
            { characterName: 'kafka', eidolonLevel: 3 },
        ]);
        s = edit(s, A, 'seele', 1, 20);
        expect(statusOf(s, A, 20).kind).toBe('waiting');
        expect(sendOne(s, 20 + ROSTER_IDLE_MS).batch.upserts).toHaveLength(2);
    });

    it('M4: undoing an unsent removal restores the level held; after a saved removal it is E0', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 6 }));
        s = edit(s, A, 'kafka', 'removed', 0);
        expect(restoreLevel(s, A, 'kafka')).toBe(6);
        s = requestFlush(s, A);
        const sent = sendOne(s, 0);
        // In flight, not landed yet: the account still holds E6.
        expect(restoreLevel(sent.state, A, 'kafka')).toBe(6);
        s = settled(sent.state, sent.batch, { upserted: false, removed: true }, 10);
        expect(restoreLevel(s, A, 'kafka')).toBe(0);
        s = setServer(s, A, server({}));
        expect(restoreLevel(s, A, 'kafka')).toBe(0);
    });

    it('a refusal after an earlier write landed falls back to that write, not to the old rows', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }));
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        let sent = sendOne(s, 0);
        s = settled(sent.state, sent.batch, { upserted: true, removed: false }, 10);
        s = requestFlush(edit(s, A, 'kafka', 5, 20), A);
        sent = sendOne(s, 20);
        s = settled(sent.state, sent.batch, fail({ kind: 'refused', message: 'No.' }), 30);
        expect(shown(s, server({ kafka: 0 }))).toEqual({ kafka: 3 });
        expect(hasPending(s, A)).toBe(false);
    });
});

/*
 * The second review's S1: rows from a render made before a call landed, fed after the call settled, dropped an edit
 * made during the flight. The fix is in the feed (`useRosterEditing` reads the cache when its effect runs, so a late
 * effect feeds rows that hold the call); these are the review's two sequences with the feed as it now is: the rows
 * fed after the settle are the cache's at that moment. The hook-level form is in `useRosterEditing.test.tsx`.
 */
describe('the second review’s sequences', () => {
    it('S1 (N1b, two calls): Owned on Kafka and a level on Seele, then Add on Kafka during the removal: E6 is sent after it', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 6, seele: 0 }), true);
        s = requestFlush(
            editMany(
                s,
                A,
                [
                    ['seele', 2],
                    ['kafka', 'removed'],
                ],
                0,
            ),
            A,
        );
        const sent = sendOne(s, 0);
        // The upsert lands: a render reads {kafka 6, seele 2}; its effect is still pending.
        const level = restoreLevel(sent.state, A, 'kafka');
        expect(level).toBe(6);
        s = edit(sent.state, A, 'kafka', level, 50);
        // The removal lands (the cache now {seele 2}) and the batch settles.
        const cache = server({ seele: 2 });
        s = settled(s, sent.batch, { upserted: true, removed: true }, 100);
        // The pending effect runs now and reads the cache: {seele 2}, not the render's {kafka 6, seele 2}.
        s = setServer(s, A, cache);
        expect(shown(s, cache)).toEqual({ kafka: 6, seele: 2 });
        expect(hasPending(s, A)).toBe(true);
        expect(statusOf(s, A, 100).kind).toBe('waiting');
        expect(sendOne(requestFlush(s, A), 200).batch.upserts).toEqual([
            { characterName: 'kafka', eidolonLevel: 6 },
        ]);
    });

    it('S1 (N1a, one call): E0 to E3 sent, back to E0 in flight, a late feed after the settle: E0 is sent after it', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }), true);
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = edit(sent.state, A, 'kafka', 0, 50);
        const cache = server({ kafka: 3 });
        s = settled(s, sent.batch, { upserted: true, removed: false }, 100);
        // The late effect of a render made before the result reads the cache, which holds E3.
        s = setServer(s, A, cache);
        expect(shown(s, cache)).toEqual({ kafka: 0 });
        expect(statusOf(s, A, 100).kind).toBe('waiting');
        expect(sendOne(requestFlush(s, A), 200).batch.upserts).toEqual([
            { characterName: 'kafka', eidolonLevel: 0 },
        ]);
    });

    it.each([12, 60])(
        'low 1 (N2): a landed Remove all of %i names, the result not known, the view closed: one refused call, then quiet',
        (count) => {
            const names = Array.from({ length: count }, (_, i) => `c${String(i).padStart(2, '0')}`);
            let s = setServer(createRosterEdits(), A, new Map(names.map((n) => [n, 0])), true);
            s = requestFlush(editMany(s, A, removeAll(names), 0), A);
            const sent = sendOne(s, 0);
            s = setOnline(sent.state, false);
            s = settled(s, sent.batch, fail({ kind: 'unknown' }), 1);
            s = setOnline(s, true);
            // No rows come (the view is closed): every call is refused, the first name not found.
            let now = 2;
            let calls = 0;
            for (let i = 0; i < 200; i++) {
                const r = step(s, now);
                s = r.state;
                const batch = r.send[0];
                if (!batch) {
                    if (r.wakeAt === null) break;
                    now = r.wakeAt;
                    continue;
                }
                calls++;
                s = settled(
                    s,
                    batch,
                    fail(failureOfRefusal(notFound(batch.removes[0] ?? ''))),
                    now,
                );
            }
            // One call, then the queue waits for the rows (an hour of steps above sent nothing more).
            expect(calls).toBe(1);
            expect(shown(s, server({}))).toEqual({});
            // The view opens again: the rows show the removal landed; nothing is left and nothing goes.
            s = setServer(s, A, new Map(), true);
            expect(hasPending(s, A)).toBe(false);
            expect(s.accounts[A]?.overlay.size).toBe(0);
            expect(step(s, now + 1).send).toEqual([]);
        },
    );

    it('low 1: an uncertain removal that did not land waits for the rows (or the page left), then is sent', () => {
        let s = setServer(createRosterEdits(), A, server({ a: 0, b: 0 }), true);
        s = requestFlush(editMany(s, A, removeAll(['a', 'b']), 0), A);
        const sent = sendOne(s, 0);
        s = settled(sent.state, sent.batch, fail({ kind: 'unknown' }), 1);
        // Lost; meanwhile another tab removed a. The resend (after the first 10 s step) is refused for a.
        const resend = sendOne(s, 1 + 10_000);
        s = settled(resend.state, resend.batch, fail(failureOfRefusal(notFound('a'))), 10_002);
        expect(step(s, 3_600_000).send).toEqual([]);
        expect(hasPending(s, A)).toBe(true);
        // Leaving the page sends once more.
        expect(sendOne(requestLeaveFlush(s), 3_600_000).batch.removes).toEqual(['b']);
        // The rows show b still there: it is sent again.
        s = setServer(s, A, server({ b: 0 }));
        expect(sendOne(s, 10_003).batch.removes).toEqual(['b']);
    });

    it('low 2 (N5): an account that keeps the call budget full does not starve another', () => {
        const B = 2;
        let s = setServer(createRosterEdits(), A, server({ a: 0, b: 0 }), true);
        s = setServer(s, B, server({ a: 0, b: 0 }), true);
        // B needs two calls (an upsert and a removal); A makes a two-call group edit every 250 ms.
        s = editMany(
            s,
            B,
            [
                ['a', 1],
                ['b', 'removed'],
            ],
            0,
        );
        let firstB: number | null = null;
        for (let now = 0; now < 30_000; now += 250) {
            s = requestFlush(
                editMany(
                    s,
                    A,
                    [
                        ['a', ((now / 250) % 6) + 1],
                        ['b', (now / 250) % 2 ? 'removed' : 0],
                    ],
                    now,
                ),
                A,
            );
            const r = step(s, now);
            s = r.state;
            for (const batch of r.send) {
                if (batch.accountId === B) firstB ??= now;
                s = settled(s, batch, { upserted: true, removed: true }, now);
                const rows = new Map(s.accounts[batch.accountId]?.server);
                for (const u of batch.upserts) rows.set(u.characterName, u.eidolonLevel);
                for (const n of batch.removes) rows.delete(n);
                s = setServer(s, batch.accountId, rows);
            }
            expect(s.sends.length).toBeLessThanOrEqual(8);
        }
        // B is due at 5 s; the budget starts to free at 10 s, and B's two calls go with the first room for them
        // (without turns, B never went in 100 s).
        expect(firstB).not.toBeNull();
        expect(firstB).toBeLessThanOrEqual(10_500);
    });

    it('low 3 (N3): a "not found" naming something outside the batch is a failure with Try again, not a loop', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }), true);
        s = requestFlush(edit(s, A, 'kafka', 'removed', 0), A);
        const sent = sendOne(s, 0);
        s = settled(sent.state, sent.batch, fail(failureOfRefusal(notFound('Kafka'))), 10);
        expect(statusOf(s, A, 10)).toEqual({ kind: 'failed' });
        expect(step(s, 3_600_000).send).toEqual([]);
        // The edit is kept and goes again on Try again.
        expect(shown(s, server({ kafka: 0 }))).toEqual({});
        expect(sendOne(retry(s, A), 3_600_000).batch.removes).toEqual(['kafka']);
    });

    it('low 5 (N4): after a server failure, leaving sends once; a plain flush does not', () => {
        let s = setServer(createRosterEdits(), A, server({ kafka: 0 }), true);
        s = requestFlush(edit(s, A, 'kafka', 3, 0), A);
        const sent = sendOne(s, 0);
        s = settled(sent.state, sent.batch, fail({ kind: 'internal' }), 10);
        expect(step(requestFlush(s), 3_600_000).send).toEqual([]);
        expect(sendOne(requestLeaveFlush(s), 3_600_000).batch.upserts).toEqual([
            { characterName: 'kafka', eidolonLevel: 3 },
        ]);
    });
});

/* ── The randomised run ─────────────────────────────────────────────────────────────────────────────────────── */

/** mulberry32: a small seeded generator, so every run plays the same sequences. */
function random(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const NAMES = ['acheron', 'kafka', 'pela', 'robin', 'seele', 'sunday'];

/** How the server answers one call. `offline`: the call is not sent (no connection, the queue not told yet). */
type Kind = 'success' | 'too-fast' | 'refused' | 'internal' | 'offline';

type Config = {
    kinds: readonly Kind[];
    /** Another tab or device writes too. */
    writer: boolean;
    /** The connection drops, in flight or not. */
    drops: boolean;
    /** The account is deleted elsewhere at some point. */
    gone: boolean;
};

type Rows = Map<string, number>;

/** One call of a batch on its way; `answer`: the server's result, not delivered yet (`at`: the log entry it shows). */
type Flight = {
    batch: Batch;
    phase: 'upsert' | 'remove';
    upserted: boolean;
    removed: boolean;
    answer: { failure?: Failure; at: number } | null;
};

/*
 * One sequence against a simulated server and client, as close to the SDK and the page as stays deterministic:
 * - The server keeps an ordered log of versions of the account (null: deleted). The client cache moves along the log
 *   in order: a call's result shows the log entry its write made, and the cache can never pass a write of ours whose
 *   result has not arrived (the SDK applies a call's rows, then resolves it).
 * - A batch is the runner's two real calls, the upsert then the removal, each processed by the server at its own time
 *   with its own outcome (success, too quick, refused, server failure, not sent, "not found" for a name gone, the
 *   account gone), so "the upsert landed, the removal did not" happens. The batch settles once, as the runner does.
 * - A second writer changes the account; its rows reach the cache later, in order.
 * - The connection drops with or without a call on its way: a call in flight fails with an unknown result whether the
 *   server got it or not; the rows are replayed fresh after the reconnect.
 * - The page feeds the queue as `useRosterEditing` does: a render schedules an effect; the effect runs then or later
 *   (also right after a settle, before the next render: the second review's S1); when it runs it reads the cache as
 *   it is then, with the render's `fresh`. An empty account list does not drop a queue with unsent edits (the
 *   store's rule). The view closes (its effect flushes as leaving does) and opens again (a fresh read).
 *
 * Invariants, checked after the drain (every call succeeds, the connection is back, the rows are read fresh):
 * 1. Always: nothing pending or on its way; the screen equals the server; no written, uncertain or overlay entry is
 *    left; the save line is idle, saved or refused. With the account deleted, its queue is forgotten and nothing goes.
 * 2. Without a second writer: the server holds what the screen showed before the drain (names whose rows are known
 *    to be behind, an unknown result with no edit since, are left out: the screen shows the rows until replayed).
 * 3. Without refusals: the server ends with the person's last edit of every character the second writer never
 *    touched.
 */
function play(seed: number, cfg: Config, ops = 80) {
    const rnd = random(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)] as T;
    let truth: Rows | null = new Map();
    for (const name of NAMES) if (rnd() < 0.5) truth.set(name, Math.floor(rnd() * 7));
    const log: (Rows | null)[] = [new Map(truth)];
    let cacheAt = 0;
    let barrier: number | null = null;
    const cache = () => log[cacheAt] ?? null;
    const commit = () => log.push(truth ? new Map(truth) : null) - 1;
    const intent = new Map<string, Want>(NAMES.map((n) => [n, truth?.get(n) ?? 'removed']));
    const touched = new Set<string>();
    const refusals = cfg.kinds.includes('refused');
    let now = 0;
    let online = true;
    let rowsFresh = true;
    let mounted = true;
    let fedSinceFresh = false;
    let pendingEffect: { fresh: boolean } | null = null;
    // Widened on purpose: the closures below set it, which narrowing does not see.
    let flight = null as Flight | null;
    let s = createRosterEdits();

    const feed = (fresh: boolean) => {
        const rows = cache();
        if (rows === null) {
            if (!hasPending(s, A)) s = retain(s, new Set());
            return;
        }
        s = setServer(s, A, new Map(rows), fresh);
    };
    const runEffect = () => {
        const e = pendingEffect;
        pendingEffect = null;
        if (e) feed(e.fresh);
    };
    const render = () => {
        runEffect();
        if (!mounted) return;
        if (!(online && rowsFresh)) {
            fedSinceFresh = false;
            return;
        }
        pendingEffect = { fresh: !fedSinceFresh };
        fedSinceFresh = true;
    };
    const pump = () => {
        const r = step(s, now);
        s = r.state;
        for (const batch of r.send) {
            if (flight) throw new Error(`seed ${seed}: two flights`);
            const phase = batch.upserts.length > 0 ? 'upsert' : 'remove';
            flight = { batch, phase, upserted: false, removed: false, answer: null };
        }
        return r.wakeAt;
    };
    const settle = (f: Flight, failure?: Failure) => {
        flight = null;
        const outcome = { upserted: f.upserted, removed: f.removed, failure };
        s = settled(s, f.batch, outcome, now);
        // The settle publishes; React may run a pending effect before its next render.
        if (rnd() < 0.5) runEffect();
    };
    const process = (f: Flight, kind: Kind) => {
        if (truth === null) {
            f.answer = { failure: failureOfRefusal('HSR account not found'), at: log.length - 1 };
            return;
        }
        if (kind === 'offline') return settle(f, { kind: 'offline' });
        if (kind !== 'success') {
            const failure: Failure =
                kind === 'too-fast'
                    ? { kind: 'too-fast' }
                    : kind === 'internal'
                      ? { kind: 'internal' }
                      : { kind: 'refused', message: 'Cannot edit characters in a lobby.' };
            f.answer = { failure, at: log.length - 1 };
            return;
        }
        if (f.phase === 'upsert') {
            for (const u of f.batch.upserts) truth.set(u.characterName, u.eidolonLevel);
        } else {
            const missing = f.batch.removes.find((n) => !truth?.has(n));
            if (missing !== undefined) {
                f.answer = { failure: failureOfRefusal(notFound(missing)), at: log.length - 1 };
                return;
            }
            for (const n of f.batch.removes) truth.delete(n);
        }
        barrier = commit();
        f.answer = { at: barrier };
    };
    const deliver = (f: Flight) => {
        const a = f.answer;
        if (!a) return;
        f.answer = null;
        cacheAt = Math.max(cacheAt, a.at);
        if (barrier !== null && a.at >= barrier) barrier = null;
        if (a.failure) return settle(f, a.failure);
        if (f.phase === 'upsert') {
            f.upserted = true;
            if (f.batch.removes.length > 0) {
                f.phase = 'remove';
                return;
            }
        } else f.removed = true;
        settle(f);
    };
    const drop = () => {
        online = false;
        rowsFresh = false;
        s = setOnline(s, false);
        const f = flight;
        if (f) {
            // Not processed yet: the server may still get it. Either way the result is lost.
            if (!f.answer && rnd() < 0.5)
                process(f, pick(cfg.kinds.filter((k) => k !== 'offline')));
            if (flight === f) settle(f, { kind: 'unknown' });
        }
        // No result of ours is on its way any more: the replay brings the latest rows.
        barrier = null;
        // The status change renders the page, which first runs a pending effect.
        render();
    };
    const wantOf = (): Want => (rnd() < 0.25 ? 'removed' : Math.floor(rnd() * 7));
    const userEdit = (name: string, want: Want) => {
        s = edit(s, A, name, want, now);
        if (!refusals) intent.set(name, want);
    };
    /** The view's leave guard and unmount: everything unsent goes, the refusal is not shown again. */
    const leave = () => {
        s = dismissRefusal(requestLeaveFlush(s));
    };

    render();
    runEffect();
    for (let i = 0; i < ops; i++) {
        const r = rnd();
        // The grid shows only while the account is in the view's rows.
        const visible = mounted && cache() !== null;
        if (r < 0.26) {
            if (visible) {
                const name = pick(NAMES);
                if (rnd() < 0.35) {
                    const rows = s.accounts[A]?.server ?? new Map<string, number>();
                    const owned = effectiveCharacters(s, A, rows).has(name);
                    userEdit(name, owned ? 'removed' : restoreLevel(s, A, name));
                } else userEdit(name, wantOf());
            }
        } else if (r < 0.31) {
            const changes = NAMES.filter(() => rnd() < 0.4).map((n) => [n, wantOf()] as const);
            if (visible && changes.length > 0) {
                s = requestFlush(editMany(s, A, changes, now), A);
                if (!refusals) for (const [n, w] of changes) intent.set(n, w);
            }
        } else if (r < 0.41) {
            now += Math.floor(rnd() * 8000);
        } else if (r < 0.52) {
            if (flight && !flight.answer && online) process(flight, pick(cfg.kinds));
        } else if (r < 0.63) {
            if (flight?.answer && online) deliver(flight);
        } else if (r < 0.73) {
            render();
            if (rnd() < 0.5) runEffect();
        } else if (r < 0.77) {
            runEffect();
        } else if (r < 0.81) {
            if (cfg.writer && truth !== null) {
                const name = pick(NAMES);
                const w = wantOf();
                if (w === 'removed') truth.delete(name);
                else truth.set(name, w);
                touched.add(name);
                commit();
            }
        } else if (r < 0.85) {
            // Rows of the other writer reach the cache, in order, never past our undelivered write.
            if (online && rowsFresh) {
                const limit = barrier === null ? log.length - 1 : barrier - 1;
                if (limit > cacheAt) {
                    cacheAt = limit;
                    render();
                }
            }
        } else if (r < 0.88) {
            if (cfg.drops && online) drop();
        } else if (r < 0.92) {
            if (!online) {
                online = true;
                s = setOnline(s, true);
                render();
            } else if (!rowsFresh) {
                cacheAt = log.length - 1;
                rowsFresh = true;
                render();
            }
        } else if (r < 0.95) {
            if (mounted) {
                // Leaving the view: its last effect runs, then the leave flush and the refusal dismissed.
                runEffect();
                mounted = false;
                leave();
            } else {
                mounted = true;
                fedSinceFresh = false;
                render();
            }
        } else if (r < 0.96) {
            if (cfg.gone && truth !== null && rnd() < 0.3) {
                truth = null;
                commit();
            }
        } else if (r < 0.98) {
            s = retry(s, A);
        } else {
            s = requestFlush(s, A);
        }
        pump();
    }

    // A call the server already answered keeps its answer (a refusal rolls back before the screen is read).
    while (flight?.answer) deliver(flight);
    pump();
    const before = shown(s, s.accounts[A]?.server ?? new Map());
    const account = s.accounts[A];
    const uncertain = [...(account?.maybe.keys() ?? [])].filter((n) => !account?.overlay.has(n));

    // Drain: from here every call succeeds, the connection is back and the rows are read.
    let drained = false;
    mounted = true;
    for (let guard = 0; guard < 400; guard++) {
        if (!online) {
            online = true;
            s = setOnline(s, true);
        }
        if (!rowsFresh) {
            cacheAt = log.length - 1;
            rowsFresh = true;
            fedSinceFresh = false;
        }
        if (flight) {
            if (!flight.answer) process(flight, 'success');
            if (flight) deliver(flight);
        }
        if (barrier === null) cacheAt = log.length - 1;
        render();
        runEffect();
        s = retry(s, A);
        s = requestFlush(s, A);
        const wakeAt = pump();
        if (!flight && wakeAt === null && !hasPending(s, A)) {
            drained = true;
            break;
        }
        now = Math.max(now + 1, wakeAt ?? now + 1);
    }
    // The view opens again: a fresh read.
    fedSinceFresh = false;
    pendingEffect = null;
    render();
    runEffect();
    return { truth, before, uncertain, intent, touched, s, now, drained };
}

const asObject = (m: ReadonlyMap<string, number>) =>
    Object.fromEntries([...m].sort(([x], [y]) => (x < y ? -1 : 1)));

const EVERY: Kind[] = [
    'success',
    'success',
    'success',
    'too-fast',
    'refused',
    'internal',
    'offline',
];
const NO_REFUSALS: Kind[] = ['success', 'success', 'too-fast', 'internal', 'offline'];
const config = (kinds: Kind[], writer: boolean, gone = false): Config => ({
    kinds,
    writer,
    drops: true,
    gone,
});

describe('the randomised run (seeded)', () => {
    // 30,000 of each configuration passed once when the run was written; 600 keep the suite quick.
    const SEQUENCES = 600;
    const configs: [string, number, Config][] = [
        ['every outcome, drops', 1, config(EVERY, false)],
        ['every outcome, a second writer, drops', 20_001, config(EVERY, true)],
        ['no refusals, drops', 10_001, config(NO_REFUSALS, false)],
        ['no refusals, a second writer, drops', 30_001, config(NO_REFUSALS, true)],
        ['every outcome, a second writer, the account deleted', 40_001, config(EVERY, true, true)],
    ];

    for (const [label, first, cfg] of configs) {
        it(`${SEQUENCES} sequences, ${label}: the invariants hold once drained`, () => {
            for (let seed = first; seed < first + SEQUENCES; seed++) {
                const run = play(seed, cfg);
                const { truth, before, uncertain, intent, touched, s, now, drained } = run;
                const context = `seed ${seed}`;
                expect(drained, context).toBe(true);
                expect(hasPending(s, A), context).toBe(false);
                if (truth === null) {
                    // 1, the account deleted: its queue is forgotten and nothing goes.
                    expect(s.accounts[A], context).toBeUndefined();
                    expect(step(requestFlush(s), now + 600_000).send, context).toEqual([]);
                    continue;
                }
                // 1. The screen equals the server, no bookkeeping is left, the line is at rest.
                const account = s.accounts[A];
                expect(shown(s, truth), context).toEqual(asObject(truth));
                expect(account?.overlay.size ?? 0, context).toBe(0);
                expect(account?.confirmed.size ?? 0, context).toBe(0);
                expect(account?.maybe.size ?? 0, context).toBe(0);
                expect(['idle', 'saved', 'refused'], context).toContain(statusOf(s, A, now).kind);
                // 2. Without a second writer: the server holds what the screen showed.
                if (!cfg.writer) {
                    const known = (m: Record<string, number>) =>
                        Object.fromEntries(
                            Object.entries(m).filter(([n]) => !uncertain.includes(n)),
                        );
                    expect(known(asObject(truth)), context).toEqual(known(before));
                }
                // 3. Without refusals: the person's last edit of every character nobody else touched.
                if (!cfg.kinds.includes('refused')) {
                    for (const name of NAMES) {
                        if (touched.has(name)) continue;
                        const want = intent.get(name);
                        const held = truth.get(name) ?? 'removed';
                        expect(held, `${context} ${name}`).toBe(want);
                    }
                }
            }
        });
    }
});
