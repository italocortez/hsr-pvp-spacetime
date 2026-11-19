import { NotConnectedError } from '@/stdb/useReducerCall';
import { refusalOf } from './reducerError';
import {
    type Batch,
    type Characters,
    createRosterEdits,
    edit,
    editMany,
    type Failure,
    failureOfRefusal,
    forget,
    isQuiet,
    type RosterEdits,
    requestFlush,
    retain,
    setOnline,
    setServer,
    settled,
    step,
    type UpsertItem,
    type Want,
} from './rosterEdits';

/*
 * The roster save queue's runner (S14.5b3): the pure model of `rosterEdits.ts` with a clock, one timer and a
 * transport (the two reducer calls). An external store (`subscribe` / `getState`, for `useSyncExternalStore`), so it
 * outlives the grid: a flush started when the person leaves the view still reports, and comes back with them
 * (research section 2.4). The page's one store is `stdb/rosterEditQueue.ts` (the real reducers); the dev fixture makes
 * its own with a fake transport.
 *
 * `lifecycle`: on `pagehide` and when the tab is hidden, everything unsent goes at once (best effort: a call made
 * while the page unloads may not reach the server).
 */

export type RosterTransport = {
    upsert: (accountId: number, items: readonly UpsertItem[]) => Promise<void>;
    remove: (accountId: number, names: readonly string[]) => Promise<void>;
};

export type RosterEditStore = {
    getState: () => RosterEdits;
    subscribe: (listener: () => void) => () => void;
    /** The current time on the store's clock (for statuses). */
    now: () => number;
    /** The server rows of every account the person has (others are forgotten). */
    syncServer: (accounts: readonly { id: number; server: Characters }[]) => void;
    edit: (accountId: number, name: string, want: Want) => void;
    /** A group action: one edit, sent at once. */
    editMany: (accountId: number, changes: readonly (readonly [string, Want])[]) => void;
    /** Sends what is unsent now (one account, or all). */
    flush: (accountId?: number) => void;
    /**
     * Sends what is unsent now and resolves when nothing is on its way for those accounts (or after `timeoutMs`).
     * Never rejects.
     */
    flushAndWait: (accountIds?: readonly number[], timeoutMs?: number) => Promise<void>;
    setOnline: (online: boolean) => void;
    forget: (accountId: number) => void;
    dispose: () => void;
};

/** An error of a roster call as the queue reads it. */
export function rosterFailureOf(error: unknown): Failure {
    if (error instanceof NotConnectedError) return { kind: 'offline' };
    const refusal = refusalOf(error);
    return refusal === undefined ? { kind: 'unknown' } : failureOfRefusal(refusal);
}

export function createRosterEditStore({
    transport,
    now = () => Date.now(),
    online = true,
    lifecycle = false,
}: {
    transport: RosterTransport;
    now?: () => number;
    online?: boolean;
    lifecycle?: boolean;
}): RosterEditStore {
    let state = createRosterEdits(online);
    const listeners = new Set<() => void>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    const publish = (next: RosterEdits) => {
        if (next === state) return;
        state = next;
        for (const listener of listeners) listener();
    };

    const pump = () => {
        if (disposed) return;
        const result = step(state, now());
        publish(result.state);
        for (const batch of result.send) void run(batch);
        clearTimeout(timer);
        timer = undefined;
        if (result.wakeAt !== null) {
            timer = setTimeout(pump, Math.max(0, result.wakeAt - now()));
        }
    };

    const run = async (batch: Batch) => {
        let upserted = false;
        let removed = false;
        let failure: Failure | undefined;
        try {
            if (batch.upserts.length > 0) {
                await transport.upsert(batch.accountId, batch.upserts);
                upserted = true;
            }
            if (batch.removes.length > 0) {
                await transport.remove(batch.accountId, batch.removes);
                removed = true;
            }
        } catch (error) {
            failure = rosterFailureOf(error);
        }
        if (disposed) return;
        publish(settled(state, batch, { upserted, removed, failure }, now()));
        pump();
    };

    const flushNow = () => {
        publish(requestFlush(state));
        pump();
    };
    const onHidden = () => {
        if (document.visibilityState === 'hidden') flushNow();
    };
    if (lifecycle && typeof window !== 'undefined') {
        window.addEventListener('pagehide', flushNow);
        document.addEventListener('visibilitychange', onHidden);
    }

    return {
        getState: () => state,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        now,
        syncServer: (accounts) => {
            let next = state;
            for (const a of accounts) next = setServer(next, a.id, a.server);
            next = retain(next, new Set(accounts.map((a) => a.id)));
            publish(next);
            pump();
        },
        edit: (accountId, name, want) => {
            publish(edit(state, accountId, name, want, now()));
            pump();
        },
        editMany: (accountId, changes) => {
            publish(requestFlush(editMany(state, accountId, changes, now()), accountId));
            pump();
        },
        flush: (accountId) => {
            publish(requestFlush(state, accountId));
            pump();
        },
        flushAndWait: (accountIds, timeoutMs = 3000) => {
            if (accountIds === undefined) publish(requestFlush(state));
            else for (const id of accountIds) publish(requestFlush(state, id));
            pump();
            if (isQuiet(state, accountIds)) return Promise.resolve();
            return new Promise<void>((resolve) => {
                const done = () => {
                    clearTimeout(limit);
                    unsubscribe();
                    resolve();
                };
                const limit = setTimeout(done, timeoutMs);
                const listener = () => {
                    if (isQuiet(state, accountIds)) done();
                };
                listeners.add(listener);
                const unsubscribe = () => listeners.delete(listener);
            });
        },
        setOnline: (value) => {
            publish(setOnline(state, value));
            pump();
        },
        forget: (accountId) => publish(forget(state, accountId)),
        dispose: () => {
            disposed = true;
            clearTimeout(timer);
            listeners.clear();
            if (lifecycle && typeof window !== 'undefined') {
                window.removeEventListener('pagehide', flushNow);
                document.removeEventListener('visibilitychange', onHidden);
            }
        },
    };
}
