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

    it('no connection: held until the connection is back, then sent', async () => {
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
        expect(upsert).toHaveBeenCalledTimes(2);
    });

    it('flushAndWait sends at once and resolves when the call is back; with nothing to send at once', async () => {
        let finish: () => void = () => {};
        const upsert = vi.fn<RosterTransport['upsert']>(
            () =>
                new Promise<void>((resolve) => {
                    finish = resolve;
                }),
        );
        const { store } = setup({ upsert });
        await expect(store.flushAndWait()).resolves.toBeUndefined();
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

    it('rosterFailureOf: no connection, a refusal, anything else', () => {
        expect(rosterFailureOf(new NotConnectedError())).toEqual({ kind: 'offline' });
        expect(rosterFailureOf(new Refusal('Not your account'))).toEqual({ kind: 'gone' });
        expect(rosterFailureOf(new Error('socket closed'))).toEqual({ kind: 'unknown' });
    });
});
