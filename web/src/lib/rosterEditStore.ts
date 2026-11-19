import { NotConnectedError } from '@/stdb/useReducerCall';
import { refusalOf } from './reducerError';
import {
    type Batch,
    type Characters,
    createRosterEdits,
    dismissRefusal,
    edit,
    editMany,
    type Failure,
    failureOfRefusal,
    forget,
    hasPending,
    isAllSent,
    type RosterEdits,
    requestFlush,
    requestLeaveFlush,
    retain,
    retry,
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
 * `lifecycle`: on `pagehide` and when the tab is hidden, everything unsent goes at once, as on `leave` (best effort: a
 * call made while the page unloads may not reach the server).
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
    /**
     * The server rows of every account the person has (others are forgotten). `fresh`: read fresh (the view mounting,
     * the rows replayed after a reconnect; see `setServer`).
     */
    syncServer: (accounts: readonly { id: number; server: Characters }[], fresh?: boolean) => void;
    edit: (accountId: number, name: string, want: Want) => void;
    /** A group action: one edit, sent at once. */
    editMany: (accountId: number, changes: readonly (readonly [string, Want])[]) => void;
    /** Sends what is unsent now (one account, or all). */
    flush: (accountId?: number) => void;
    /** Leaving: sends everything unsent now, an account stopped by a server failure included (one attempt). */
    leave: () => void;
    /**
     * Sends what is unsent now and waits (fix pass S3). Resolves true once nothing of those accounts is unsent or on
     * its way; false when something is held back (call budget, too quick, no connection, waiting for the rows, a
     * server failure) or after `timeoutMs`. Never rejects.
     */
    flushAndWait: (accountIds?: readonly number[], timeoutMs?: number) => Promise<boolean>;
    /** "Try again" after a server failure. */
    retry: (accountId: number) => void;
    /** Stops showing a refusal (one account, or all). */
    dismissRefusal: (accountId?: number) => void;
    setOnline: (online: boolean) => void;
    forget: (accountId: number) => void;
    dispose: () => void;
};

/**
 * An error of a roster call as the queue reads it. The SDK's errors are checked by name, as `refusalOf` checks
 * `SenderError` (review M2): `DisconnectedError` (not sent) and our `NotConnectedError` are no connection,
 * `UnknownCallResultError` (the connection dropped in flight) is a result not known, `InternalError` a server failure.
 * Anything else (an exception while making the call) is a failure too, with "Try again", never "reconnecting" retried
 * for ever (second review low 4).
 */
export function rosterFailureOf(error: unknown): Failure {
    if (error instanceof NotConnectedError) return { kind: 'offline' };
    const name = error instanceof Error ? error.name : undefined;
    if (name === 'DisconnectedError') return { kind: 'offline' };
    if (name === 'UnknownCallResultError') return { kind: 'unknown' };
    if (name === 'InternalError') return { kind: 'internal' };
    const refusal = refusalOf(error);
    return refusal === undefined ? { kind: 'internal' } : failureOfRefusal(refusal);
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
    /** `flushAndWait` checks, run after each pump (not on each publish: a settled batch is published before the
     * pump sends the next one, review S3). */
    const waiters = new Set<(final?: boolean) => void>();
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
        for (const check of [...waiters]) check();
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
        publish(requestLeaveFlush(state));
        pump();
    };
    const onHidden = () => {
        if (document.visibilityState === 'hidden') flushNow();
    };
    if (lifecycle && typeof window !== 'undefined') {
        window.addEventListener('pagehide', flushNow);
        document.addEventListener('visibilitychange', onHidden);
    }

    /** true: all sent; false: held back (nothing on its way, something unsent); undefined: still sending. */
    const verdict = (ids: readonly number[] | undefined): boolean | undefined => {
        if (isAllSent(state, ids)) return true;
        const list = ids ?? Object.keys(state.accounts).map(Number);
        const flying = list.some((id) => state.accounts[id]?.inFlight);
        return flying ? undefined : false;
    };

    return {
        getState: () => state,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        now,
        syncServer: (accounts, fresh = false) => {
            // Rows read while the connection is down are the dropped connection's: not fed (see `setServer`).
            if (!state.online) return;
            // An empty list for one render (a connection swap) must not drop queues with unsent edits (review M3).
            if (accounts.length === 0) {
                const ids = Object.keys(state.accounts).map(Number);
                if (ids.some((id) => hasPending(state, id))) return;
            }
            let next = state;
            for (const a of accounts) next = setServer(next, a.id, a.server, fresh);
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
        leave: flushNow,
        flushAndWait: (accountIds, timeoutMs = 3000) => {
            if (accountIds === undefined) publish(requestFlush(state));
            else for (const id of accountIds) publish(requestFlush(state, id));
            pump();
            const first = verdict(accountIds);
            if (first !== undefined || disposed) return Promise.resolve(first ?? false);
            return new Promise<boolean>((resolve) => {
                const done = (ok: boolean) => {
                    clearTimeout(limit);
                    waiters.delete(check);
                    resolve(ok);
                };
                const check = (final?: boolean) => {
                    const v = verdict(accountIds);
                    if (v !== undefined || final) done(v ?? false);
                };
                const limit = setTimeout(() => done(false), timeoutMs);
                waiters.add(check);
            });
        },
        retry: (accountId) => {
            publish(retry(state, accountId));
            pump();
        },
        dismissRefusal: (accountId) => publish(dismissRefusal(state, accountId)),
        setOnline: (value) => {
            publish(setOnline(state, value));
            pump();
        },
        forget: (accountId) => {
            publish(forget(state, accountId));
            pump();
        },
        dispose: () => {
            disposed = true;
            clearTimeout(timer);
            listeners.clear();
            for (const check of [...waiters]) check(true);
            waiters.clear();
            if (lifecycle && typeof window !== 'undefined') {
                window.removeEventListener('pagehide', flushNow);
                document.removeEventListener('visibilitychange', onHidden);
            }
        },
    };
}
