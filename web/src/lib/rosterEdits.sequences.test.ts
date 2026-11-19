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
    type Outcome,
    ROSTER_IDLE_MS,
    ROSTER_ROWS_WAIT_MS,
    type RosterEdits,
    requestFlush,
    restoreLevel,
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
 * simulated server. The simulation is realistic about order: a call lands on the server before it resolves, the
 * queue reads the rows at any time before or after that (one render behind the cache), a dropped connection fails
 * the call in flight with an unknown result, and the rows are fed again fresh after a reconnect.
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

type Kind = 'success' | 'too-fast' | 'refused' | 'internal' | 'unknown-landed' | 'unknown-lost';

type Call = { batch: Batch; landed: Outcome | null };

/**
 * One sequence. `kinds`: the outcomes the server may give. Returns the server, what the screen showed before the
 * drain, what the person asked for last per name, and the model after the drain.
 */
function play(seed: number, kinds: readonly Kind[], ops = 60) {
    const rnd = random(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)] as T;
    const truth = new Map<string, number>();
    for (const name of NAMES) if (rnd() < 0.5) truth.set(name, Math.floor(rnd() * 7));
    const intent = new Map<string, Want>(NAMES.map((n) => [n, truth.get(n) ?? 'removed']));
    let now = 0;
    let online = true;
    let rowsFresh = true;
    let s = setServer(createRosterEdits(), A, new Map(truth), true);
    let call = null as Call | null;

    const pump = () => {
        const r = step(s, now);
        s = r.state;
        for (const batch of r.send) call = { batch, landed: null };
    };
    /** The server applies the batch as the module does: the upsert, then the remove (refused whole if a name is
     * missing, which leaves the upsert in place). */
    const apply = (batch: Batch): Outcome => {
        for (const u of batch.upserts) truth.set(u.characterName, u.eidolonLevel);
        const missing = batch.removes.find((n) => !truth.has(n));
        if (missing !== undefined) {
            const failure: Failure = failureOfRefusal(notFound(missing));
            return { upserted: batch.upserts.length > 0, removed: false, failure };
        }
        for (const n of batch.removes) truth.delete(n);
        return { upserted: batch.upserts.length > 0, removed: batch.removes.length > 0 };
    };
    const land = (c: Call, kind: Kind) => {
        if (kind === 'success') c.landed = apply(c.batch);
        else if (kind === 'unknown-landed') {
            apply(c.batch);
            c.landed = { upserted: false, removed: false, failure: { kind: 'unknown' } };
        } else if (kind === 'unknown-lost')
            c.landed = { upserted: false, removed: false, failure: { kind: 'unknown' } };
        else if (kind === 'too-fast')
            c.landed = { upserted: false, removed: false, failure: { kind: 'too-fast' } };
        else if (kind === 'internal')
            c.landed = { upserted: false, removed: false, failure: { kind: 'internal' } };
        else
            c.landed = {
                upserted: false,
                removed: false,
                failure: { kind: 'refused', message: 'Cannot edit characters in a lobby.' },
            };
    };
    const settle = (c: Call) => {
        const outcome = c.landed as Outcome;
        call = null;
        if (outcome.failure?.kind === 'unknown') {
            online = false;
            rowsFresh = false;
            s = setOnline(s, false);
        }
        s = settled(s, c.batch, outcome, now);
    };
    const wantOf = (): Want => (rnd() < 0.25 ? 'removed' : Math.floor(rnd() * 7));
    /** The person's edit, as the grid makes it (a click on Add / Owned, a stepper press, a level typed in). */
    const userEdit = (name: string, want: Want) => {
        s = edit(s, A, name, want, now);
        if (!kinds.includes('refused')) intent.set(name, want);
    };

    for (let i = 0; i < ops; i++) {
        const r = rnd();
        if (r < 0.3) {
            const name = pick(NAMES);
            const roll = rnd();
            if (roll < 0.3) {
                const rows = s.accounts[A]?.server ?? new Map<string, number>();
                const owned = effectiveCharacters(s, A, rows).has(name);
                userEdit(name, owned ? 'removed' : restoreLevel(s, A, name));
            } else userEdit(name, wantOf());
        } else if (r < 0.36) {
            const changes = NAMES.filter(() => rnd() < 0.4).map((n) => [n, wantOf()] as const);
            if (changes.length > 0) {
                s = requestFlush(editMany(s, A, changes, now), A);
                if (!kinds.includes('refused')) for (const [n, w] of changes) intent.set(n, w);
            }
        } else if (r < 0.5) {
            now += Math.floor(rnd() * 8000);
        } else if (r < 0.62) {
            if (call && !call.landed) land(call, pick(kinds));
        } else if (r < 0.74) {
            if (call?.landed) settle(call);
        } else if (r < 0.86) {
            // The rows as the cache holds them, read by the queue one render later.
            if (online && rowsFresh) s = setServer(s, A, new Map(truth));
        } else if (r < 0.92) {
            if (!online) {
                online = true;
                s = setOnline(s, true);
            } else if (!rowsFresh) {
                rowsFresh = true;
                s = setServer(s, A, new Map(truth), true);
            }
        } else if (r < 0.95) {
            s = retry(s, A);
        } else {
            s = requestFlush(s, A);
        }
        pump();
    }

    // A call the server already answered keeps its answer (a refusal rolls back before the screen is read).
    if (call?.landed) settle(call);
    pump();
    const before = shown(s, s.accounts[A]?.server ?? new Map());
    // A name shown from rows the queue knows may be behind (an unknown result, no fresh rows since, nothing asked
    // for it since a refusal rolled it back): the screen shows the rows until they are read fresh, so it is left out.
    const account = s.accounts[A];
    const uncertain = [...(account?.maybe.keys() ?? [])].filter((n) => !account?.overlay.has(n));

    // Drain: from here every call succeeds, the connection is back and the rows are read.
    for (let guard = 0; guard < 400; guard++) {
        if (call) {
            if (!call.landed) land(call, 'success');
            settle(call);
        }
        if (!online) {
            online = true;
            s = setOnline(s, true);
        }
        s = setServer(s, A, new Map(truth), !rowsFresh);
        rowsFresh = true;
        s = retry(s, A);
        s = requestFlush(s, A);
        const r = step(s, now);
        s = r.state;
        for (const batch of r.send) call = { batch, landed: null };
        if (!call && r.wakeAt === null && !hasPending(s, A)) break;
        now = Math.max(now + 1, r.wakeAt ?? now + 1);
    }
    return { truth, before, uncertain, intent, s, now };
}

const asObject = (m: ReadonlyMap<string, number>) =>
    Object.fromEntries([...m].sort(([x], [y]) => (x < y ? -1 : 1)));

describe('the randomised run (seeded)', () => {
    // 20,000 of each passed once when the run was written; 1,000 keep the suite quick.
    const SEQUENCES = 1000;

    it(`${SEQUENCES} sequences with every outcome: once drained, the server holds what the screen showed`, () => {
        const kinds: Kind[] = [
            ...['success', 'success', 'success', 'too-fast', 'refused', 'internal'],
            ...['unknown-landed', 'unknown-lost'],
        ] as Kind[];
        for (let seed = 1; seed <= SEQUENCES; seed++) {
            const { truth, before, uncertain, s, now } = play(seed, kinds);
            const context = `seed ${seed}`;
            const known = (m: Record<string, number>) =>
                Object.fromEntries(Object.entries(m).filter(([n]) => !uncertain.includes(n)));
            expect(hasPending(s, A), context).toBe(false);
            expect(known(asObject(truth)), context).toEqual(known(before));
            expect(shown(s, truth), context).toEqual(asObject(truth));
            expect(['idle', 'saved', 'refused'], context).toContain(statusOf(s, A, now).kind);
        }
    });

    it(`${SEQUENCES} sequences without refusals: the server ends with the person’s last edit of every character`, () => {
        const kinds: Kind[] = [
            ...['success', 'success', 'too-fast', 'internal'],
            ...['unknown-landed', 'unknown-lost'],
        ] as Kind[];
        for (let seed = 1; seed <= SEQUENCES; seed++) {
            const { truth, intent, s, now } = play(seed + 10_000, kinds);
            const context = `seed ${seed + 10_000}`;
            const wanted = Object.fromEntries(
                [...intent].filter(([, w]) => w !== 'removed').sort(([x], [y]) => (x < y ? -1 : 1)),
            );
            expect(asObject(truth), context).toEqual(wanted);
            expect(shown(s, truth), context).toEqual(wanted);
            expect(statusOf(s, A, now).kind, context).not.toBe('waiting');
        }
    });
});
