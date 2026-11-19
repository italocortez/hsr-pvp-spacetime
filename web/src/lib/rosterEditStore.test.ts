import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotConnectedError } from '@/stdb/useReducerCall';
import { createRosterEditStore, type RosterTransport, rosterFailureOf } from './rosterEditStore';
import { ROSTER_IDLE_MS, ROSTER_REFUSAL, statusOf } from './rosterEdits';

/*
 * T-S14.5b3: the roster queue's runner (lib/rosterEditStore.ts) with fake timers and a fake transport: the clock and
 * the timer drive the pure model; upserts go before removes; a flush waited for resolves when nothing is on its way
 * (or after its limit); the hidden tab sends at once.
 */

class Refusal extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SenderError';
    }
}

const server = (entries: Record<string, number>) => new Map(Object.entries(entries));

function setup(transport?: Partial<RosterTransport>, lifecycle = false) {
    const calls: string[] = [];
    const t: RosterTransport = {
        upsert: vi.fn(async (id, items) => {
            calls.push(`upsert ${id} ${JSON.stringify(items)}`);
        }),
        remove: vi.fn(async (id, names) => {
            calls.push(`remove ${id} ${JSON.stringify(names)}`);
        }),
        ...transport,
    };
    const store = createRosterEditStore({ transport: t, now: () => Date.now(), lifecycle });
    store.syncServer([{ id: 1, server: server({ kafka: 2, robin: 0 }) }]);
    return { store, transport: t, calls };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
});
afterEach(() => {
    vi.useRealTimers();
});

describe('rosterEditStore', () => {
    it('several clicks give one upsert and one remove call, 5 s after the last click, upserts first', async () => {
        const { store, transport, calls } = setup();
        store.edit(1, 'kafka', 3);
        await vi.advanceTimersByTimeAsync(2000);
        store.edit(1, 'kafka', 4);
        store.edit(1, 'robin', 'removed');
        await vi.advanceTimersByTimeAsync(ROSTER_IDLE_MS - 1);
        expect(transport.upsert).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(calls).toEqual([
            'upsert 1 [{"characterName":"kafka","eidolonLevel":4}]',
            'remove 1 ["robin"]',
        ]);
        expect(statusOf(store.getState(), 1, Date.now())).toEqual({ kind: 'saved' });
    });

    it('a group action is sent at once as one call', async () => {
        const { store, transport } = setup();
        store.editMany(1, [
            ['seele', 0],
            ['firefly', 0],
            ['acheron', 0],
        ]);
        await vi.advanceTimersByTimeAsync(0);
        expect(transport.upsert).toHaveBeenCalledTimes(1);
        expect(transport.remove).not.toHaveBeenCalled();
    });

    it('too quick: retried after 10 s with the edits kept', async () => {
        const upsert = vi
            .fn<RosterTransport['upsert']>()
            .mockRejectedValueOnce(new Refusal(ROSTER_REFUSAL.tooFast))
            .mockResolvedValue(undefined);
        const { store } = setup({ upsert });
        store.edit(1, 'kafka', 3);
        store.flush(1);
        await vi.advanceTimersByTimeAsync(0);
        const paused = { kind: 'paused', retryAt: 10_000 };
        expect(statusOf(store.getState(), 1, Date.now())).toEqual(paused);
        await vi.advanceTimersByTimeAsync(9_999);
        expect(upsert).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(upsert).toHaveBeenCalledTimes(2);
    });

    // Changed by the fix pass (S4): back online, the resend waits for the replayed rows.
    it('no connection: held until the connection is back and the rows are replayed, then sent', async () => {
        const upsert = vi
            .fn<RosterTransport['upsert']>()
            .mockRejectedValueOnce(new NotConnectedError())
            .mockResolvedValue(undefined);
        const { store } = setup({ upsert });
        store.edit(1, 'kafka', 3);
        store.flush(1);
        await vi.advanceTimersByTimeAsync(0);
        store.setOnline(false);
        expect(statusOf(store.getState(), 1, Date.now())).toEqual({ kind: 'offline' });
        await vi.advanceTimersByTimeAsync(60_000);
        expect(upsert).toHaveBeenCalledTimes(1);
        store.setOnline(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(upsert).toHaveBeenCalledTimes(1);
        store.syncServer([{ id: 1, server: server({ kafka: 2, robin: 0 }) }], true);
        await vi.advanceTimersByTimeAsync(0);
        expect(upsert).toHaveBeenCalledTimes(2);
    });

    // Changed by the fix pass (S3): it resolves true when everything is sent.
    it('flushAndWait sends at once and resolves when the call is back; with nothing to send at once', async () => {
        let finish: () => void = () => {};
        const upsert = vi.fn<RosterTransport['upsert']>(
            () =>
                new Promise<void>((resolve) => {
                    finish = resolve;
                }),
        );
        const { store } = setup({ upsert });
        await expect(store.flushAndWait()).resolves.toBe(true);
        store.edit(1, 'kafka', 3);
        let done = false;
        void store.flushAndWait().then(() => {
            done = true;
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(upsert).toHaveBeenCalledTimes(1);
        expect(done).toBe(false);
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(done).toBe(true);
    });

    it('flushAndWait gives up after its limit (the leave guard’s 3 s)', async () => {
        const upsert = vi.fn<RosterTransport['upsert']>(() => new Promise<void>(() => {}));
        const { store } = setup({ upsert });
        store.edit(1, 'kafka', 3);
        let done = false;
        void store.flushAndWait(undefined, 3000).then(() => {
            done = true;
        });
        await vi.advanceTimersByTimeAsync(2999);
        expect(done).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(done).toBe(true);
    });

    it('a hidden tab sends at once', async () => {
        const { store, transport } = setup(undefined, true);
        store.edit(1, 'kafka', 3);
        const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(0);
        expect(transport.upsert).toHaveBeenCalledTimes(1);
        visibility.mockRestore();
        store.dispose();
    });

    // Changed by the second fix pass (low 4): an error of no known kind is a failure with Try again, not "unknown".
    it('rosterFailureOf: no connection, a refusal, anything else', () => {
        expect(rosterFailureOf(new NotConnectedError())).toEqual({ kind: 'offline' });
        expect(rosterFailureOf(new Refusal('Not your account'))).toEqual({ kind: 'gone' });
        expect(rosterFailureOf(new Error('socket closed'))).toEqual({ kind: 'internal' });
    });
});

/* T-S14.5b3 fix pass: S3 (flushAndWait), M2 (server failures), M3 (an empty list for one render). */

class ServerFailure extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'InternalError';
    }
}

describe('rosterEditStore, fix pass', () => {
    it('S3: flushAndWait waits for the edits queued behind a flight; nothing goes between their two batches', async () => {
        const order: string[] = [];
        const pending: (() => void)[] = [];
        const hold = (label: string) => () =>
            new Promise<void>((resolve) => {
                order.push(label);
                pending.push(resolve);
            });
        const { store } = setup({
            upsert: vi.fn(hold('upsert')),
            remove: vi.fn(hold('remove')),
        });
        store.edit(1, 'kafka', 3);
        store.flush(1);
        await vi.advanceTimersByTimeAsync(0);
        // Queued behind the flight: a removal.
        store.edit(1, 'robin', 'removed');
        let result: boolean | undefined;
        void store.flushAndWait([1], 10_000).then((ok) => {
            result = ok;
            order.push('copy');
        });
        for (let i = 0; i < 3 && pending.length > 0; i++) {
            pending.shift()?.();
            await vi.advanceTimersByTimeAsync(0);
        }
        expect(result).toBe(true);
        expect(order).toEqual(['upsert', 'remove', 'copy']);
    });

    it('S3: flushAndWait answers false at once when the account is held back (no connection, a server failure)', async () => {
        const { store } = setup({
            upsert: vi.fn<RosterTransport['upsert']>().mockRejectedValue(new ServerFailure('boom')),
        });
        store.setOnline(false);
        store.edit(1, 'kafka', 3);
        await expect(store.flushAndWait([1])).resolves.toBe(false);
        store.setOnline(true);
        store.syncServer([{ id: 1, server: server({ kafka: 2, robin: 0 }) }], true);
        await vi.advanceTimersByTimeAsync(0);
        expect(statusOf(store.getState(), 1, Date.now())).toEqual({ kind: 'failed' });
        await expect(store.flushAndWait([1])).resolves.toBe(false);
        // Another account with nothing unsent is ready at once.
        await expect(store.flushAndWait([2])).resolves.toBe(true);
    });

    it('M2: an InternalError is a server failure: kept, not retried on its own, sent again on retry', async () => {
        const upsert = vi
            .fn<RosterTransport['upsert']>()
            .mockRejectedValueOnce(new ServerFailure('out of energy'))
            .mockResolvedValue(undefined);
        const { store } = setup({ upsert });
        expect(rosterFailureOf(new ServerFailure('x'))).toEqual({ kind: 'internal' });
        store.edit(1, 'kafka', 3);
        store.flush(1);
        await vi.advanceTimersByTimeAsync(0);
        expect(statusOf(store.getState(), 1, Date.now())).toEqual({ kind: 'failed' });
        await vi.advanceTimersByTimeAsync(600_000);
        expect(upsert).toHaveBeenCalledTimes(1);
        store.retry(1);
        await vi.advanceTimersByTimeAsync(0);
        expect(upsert).toHaveBeenCalledTimes(2);
        expect(statusOf(store.getState(), 1, Date.now())).toEqual({ kind: 'saved' });
    });

    it('M3: an empty account list for one render does not drop a queue with unsent edits', async () => {
        const { store, transport } = setup();
        store.edit(1, 'kafka', 3);
        store.syncServer([]);
        expect(store.getState().accounts[1]).toBeDefined();
        await vi.advanceTimersByTimeAsync(ROSTER_IDLE_MS);
        expect(transport.upsert).toHaveBeenCalledTimes(1);
        // With nothing unsent, an empty list does forget the account (it is gone).
        store.syncServer([{ id: 1, server: server({ kafka: 3, robin: 0 }) }]);
        store.syncServer([]);
        expect(store.getState().accounts[1]).toBeUndefined();
    });

    it('a refusal is dismissed on request and by the next successful save', async () => {
        const upsert = vi
            .fn<RosterTransport['upsert']>()
            .mockRejectedValueOnce(new Refusal('Cannot edit characters in a lobby.'))
            .mockResolvedValue(undefined);
        const { store } = setup({ upsert });
        store.edit(1, 'kafka', 3);
        store.flush(1);
        await vi.advanceTimersByTimeAsync(0);
        expect(statusOf(store.getState(), 1, Date.now()).kind).toBe('refused');
        store.dismissRefusal(1);
        expect(statusOf(store.getState(), 1, Date.now()).kind).toBe('idle');
    });
});

/* T-S14.5b3 second fix pass: low 4 (errors of no known kind) and low 5 (leaving after a server failure). */

/** The SDK's error shapes, by name (the queue reads them by name, no SDK import). */
function named(name: string, message = name): Error {
    const error = new Error(message);
    error.name = name;
    return error;
}

describe('rosterEditStore, second fix pass', () => {
    it('low 4: the SDK’s errors by name; anything unclassified is a failure, never "reconnecting"', () => {
        expect(rosterFailureOf(named('DisconnectedError'))).toEqual({ kind: 'offline' });
        expect(rosterFailureOf(named('UnknownCallResultError'))).toEqual({ kind: 'unknown' });
        expect(rosterFailureOf(named('InternalError'))).toEqual({ kind: 'internal' });
        expect(rosterFailureOf(new TypeError('x is undefined'))).toEqual({ kind: 'internal' });
        expect(rosterFailureOf('a string')).toEqual({ kind: 'internal' });
        expect(rosterFailureOf(named('SenderError', '  '))).toEqual({ kind: 'internal' });
    });

    it('low 4: an exception while making the call shows "failed" with Try again and is not retried alone', async () => {
        const upsert = vi
            .fn<RosterTransport['upsert']>()
            .mockRejectedValueOnce(new TypeError('cannot read properties of undefined'))
            .mockResolvedValue(undefined);
        const { store } = setup({ upsert });
        store.edit(1, 'kafka', 3);
        store.flush(1);
        await vi.advanceTimersByTimeAsync(0);
        expect(statusOf(store.getState(), 1, Date.now())).toEqual({ kind: 'failed' });
        await vi.advanceTimersByTimeAsync(600_000);
        expect(upsert).toHaveBeenCalledTimes(1);
    });

    it('low 5: after a server failure, leaving (and a hidden tab) still sends once', async () => {
        const upsert = vi
            .fn<RosterTransport['upsert']>()
            .mockRejectedValueOnce(new ServerFailure('out of energy'))
            .mockRejectedValueOnce(new ServerFailure('out of energy'))
            .mockResolvedValue(undefined);
        const { store } = setup({ upsert }, true);
        store.edit(1, 'kafka', 3);
        store.flush(1);
        await vi.advanceTimersByTimeAsync(0);
        expect(statusOf(store.getState(), 1, Date.now())).toEqual({ kind: 'failed' });
        // A plain flush does not resend a failure.
        store.flush();
        await vi.advanceTimersByTimeAsync(0);
        expect(upsert).toHaveBeenCalledTimes(1);
        // Leaving: one attempt, which fails again and stops again.
        store.leave();
        await vi.advanceTimersByTimeAsync(0);
        expect(upsert).toHaveBeenCalledTimes(2);
        expect(statusOf(store.getState(), 1, Date.now())).toEqual({ kind: 'failed' });
        await vi.advanceTimersByTimeAsync(600_000);
        expect(upsert).toHaveBeenCalledTimes(2);
        // The tab hidden: one more attempt, which lands.
        const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(0);
        visibility.mockRestore();
        expect(upsert).toHaveBeenCalledTimes(3);
        expect(statusOf(store.getState(), 1, Date.now())).toEqual({ kind: 'saved' });
        store.dispose();
    });
});
