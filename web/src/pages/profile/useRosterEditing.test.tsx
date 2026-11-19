import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameAccount } from '@/lib/gameAccounts';
import {
    createRosterEditStore,
    type RosterEditStore,
    type RosterTransport,
} from '@/lib/rosterEditStore';
import { hasPending, ROSTER_IDLE_MS, statusOf, type UpsertItem } from '@/lib/rosterEdits';
import { useRosterEditing } from './useRosterEditing';

/*
 * T-S14.5b3 second fix pass (second review S1, hook level): the queue is fed the rows read from the cache when the
 * hook's effect runs, never the rows its render saw. A render made before a call landed whose effect runs after the
 * call settled (React runs pending effects first when the settle publishes) is played here by rendering the hook
 * with that render's accounts after the settle. A fake cache takes a call's rows before the call resolves, as the
 * SDK does.
 */

const ID = 1;

function accountOf(characters: ReadonlyMap<string, number>): GameAccount {
    return {
        id: ID,
        label: 'Main',
        uid: '700124588',
        region: 'Europe',
        isActive: true,
        isRosterPublic: false,
        isRatingPublic: false,
        isDuplicateUid: false,
        rating: 0,
        characters: new Map(characters),
    };
}

function setup(initial: Record<string, number>) {
    const cache = new Map(Object.entries(initial));
    const read = () => [accountOf(cache)];
    /** Calls on their way: releasing one applies its rows to the cache, then resolves it. */
    const held: (() => void)[] = [];
    const upsert = vi.fn<RosterTransport['upsert']>(
        (_id, items: readonly UpsertItem[]) =>
            new Promise<void>((resolve) => {
                held.push(() => {
                    for (const item of items) cache.set(item.characterName, item.eidolonLevel);
                    resolve();
                });
            }),
    );
    const remove = vi.fn<RosterTransport['remove']>(
        (_id, names) =>
            new Promise<void>((resolve) => {
                held.push(() => {
                    for (const name of names) cache.delete(name);
                    resolve();
                });
            }),
    );
    const store: RosterEditStore = createRosterEditStore({
        transport: { upsert, remove },
        now: () => Date.now(),
    });
    const hook = renderHook(
        ({ accounts }: { accounts: readonly GameAccount[] }) =>
            useRosterEditing(store, accounts, true, read),
        { initialProps: { accounts: read() } },
    );
    const release = async () => {
        await act(async () => {
            held.shift()?.();
            await vi.advanceTimersByTimeAsync(0);
        });
    };
    return { cache, read, store, hook, release, upsert, remove };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
});
afterEach(() => {
    vi.useRealTimers();
});

describe('useRosterEditing: the feed reads the cache when it runs (second review S1)', () => {
    it('N1b, two calls: Add on Kafka during the removal survives a late effect of a render made between the calls', async () => {
        const { cache, read, store, hook, release, upsert } = setup({ kafka: 6, seele: 0 });
        act(() => {
            store.editMany(ID, [
                ['seele', 2],
                ['kafka', 'removed'],
            ]);
        });
        await act(() => vi.advanceTimersByTimeAsync(0));
        // The upsert lands; a render reads {kafka 6, seele 2}; its effect is not run yet.
        await release();
        const between = read();
        expect(between[0]?.characters.get('kafka')).toBe(6);
        // During the removal the person presses Add on Kafka: E6 comes back.
        act(() => {
            store.edit(ID, 'kafka', hook.result.current.restoreLevelOf(ID, 'kafka'));
        });
        // The removal lands and the batch settles.
        await release();
        expect(cache.has('kafka')).toBe(false);
        // Now the render made between the calls runs its effect, then the next render.
        hook.rerender({ accounts: between });
        expect(store.getState().accounts[ID]?.server).toEqual(cache);
        hook.rerender({ accounts: read() });
        expect(hasPending(store.getState(), ID)).toBe(true);
        expect(statusOf(store.getState(), ID, Date.now()).kind).not.toBe('saved');
        expect(hook.result.current.accounts[0]?.characters.get('kafka')).toBe(6);
        // Sent after the wait: Kafka is on the account again.
        await act(() => vi.advanceTimersByTimeAsync(ROSTER_IDLE_MS));
        await release();
        expect(upsert).toHaveBeenLastCalledWith(ID, [{ characterName: 'kafka', eidolonLevel: 6 }]);
        expect(cache.get('kafka')).toBe(6);
    });

    it('N1a, one call: back to E0 during the flight survives a late effect of a render made before the result', async () => {
        const { cache, read, store, hook, release, upsert } = setup({ kafka: 0, robin: 1 });
        act(() => {
            store.edit(ID, 'kafka', 3);
            store.flush(ID);
        });
        await act(() => vi.advanceTimersByTimeAsync(0));
        // A render with changed roster rows just before the result (another tab changed Robin): effect pending.
        cache.set('robin', 2);
        const before = read();
        act(() => {
            store.edit(ID, 'kafka', 0);
        });
        await release();
        expect(cache.get('kafka')).toBe(3);
        hook.rerender({ accounts: before });
        expect(store.getState().accounts[ID]?.server?.get('kafka')).toBe(3);
        expect(hasPending(store.getState(), ID)).toBe(true);
        await act(() => vi.advanceTimersByTimeAsync(ROSTER_IDLE_MS));
        await release();
        expect(upsert).toHaveBeenLastCalledWith(ID, [{ characterName: 'kafka', eidolonLevel: 0 }]);
        expect(cache.get('kafka')).toBe(0);
    });

    it('a feed never carries rows older than the last settle, whatever the render held', async () => {
        const { cache, read, store, hook, release } = setup({ kafka: 0 });
        const stale = read();
        act(() => {
            store.edit(ID, 'kafka', 4);
            store.flush(ID);
        });
        await act(() => vi.advanceTimersByTimeAsync(0));
        await release();
        hook.rerender({ accounts: stale });
        expect(store.getState().accounts[ID]?.server).toEqual(cache);
        expect(statusOf(store.getState(), ID, Date.now()).kind).toBe('saved');
    });
});
