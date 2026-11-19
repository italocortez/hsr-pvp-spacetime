import { createRosterEditStore, type RosterEditStore } from '@/lib/rosterEditStore';
import { getCurrentConnection } from './connectionContext';
import { connectionStatusStore } from './connectionStatus';
import type { AppReducersLike } from './types';
import { NotConnectedError } from './useReducerCall';

/*
 * The page's one roster save queue (S14.5b3): made on first use and kept for the session, so a flush outlives the
 * roster view (research section 2.4). Its transport calls `batch_upsert_characters` and `batch_remove_characters` on
 * the connection current at call time (`getCurrentConnection`), so a call made after a reconnect uses the new
 * connection; with none open it rejects with `NotConnectedError`, as `useReducerCall` does. The connection status
 * feeds the queue's online flag: a reconnect sends what waited for it. `pagehide` and a hidden tab send at once.
 */

let queue: RosterEditStore | null = null;
let stopStatus: (() => void) | null = null;

function call(run: (reducers: AppReducersLike) => Promise<void> | undefined): Promise<void> {
    const reducers = getCurrentConnection()?.reducers;
    if (!reducers || connectionStatusStore.getSnapshot().status.state !== 'connected') {
        return Promise.reject(new NotConnectedError());
    }
    try {
        return run(reducers) ?? Promise.reject(new NotConnectedError());
    } catch (error) {
        return Promise.reject(error);
    }
}

const isOnline = () => connectionStatusStore.getSnapshot().status.state === 'connected';

export function getRosterEditQueue(): RosterEditStore {
    if (queue) return queue;
    const store = createRosterEditStore({
        lifecycle: true,
        online: isOnline(),
        transport: {
            upsert: (hsrAccountId, items) =>
                call((r) =>
                    r.batchUpsertCharacters?.({
                        hsrAccountId,
                        charactersJson: JSON.stringify(items),
                    }),
                ),
            remove: (hsrAccountId, names) =>
                call((r) =>
                    r.batchRemoveCharacters?.({
                        hsrAccountId,
                        characterNamesJson: JSON.stringify(names),
                    }),
                ),
        },
    });
    stopStatus = connectionStatusStore.subscribe(() => store.setOnline(isOnline()));
    queue = store;
    return store;
}

/** Test helper: drop the session's queue. */
export function resetRosterEditQueueForTests(): void {
    stopStatus?.();
    stopStatus = null;
    queue?.dispose();
    queue = null;
}
