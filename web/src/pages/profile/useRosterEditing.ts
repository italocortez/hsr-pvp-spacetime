import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { GameAccount } from '@/lib/gameAccounts';
import type { RosterEditStore } from '@/lib/rosterEditStore';
import {
    effectiveCharacters,
    hasPending,
    isAllSent,
    type RosterEdits,
    type RosterSaveStatus,
    restoreLevel,
    statusOf,
    type Want,
} from '@/lib/rosterEdits';
import { ROSTER_TEXT } from './rosterText';

/**
 * The sentence of a copy held back by unsent edits (S14.5w fix pass, review L6): it names the account whose changes
 * wait, read from the queue after the wait (the target's may be the ones a server failure holds back). For the route
 * and the dev fixture.
 */
export function copyUnsavedText(
    state: RosterEdits,
    source: GameAccount,
    target: GameAccount,
): string {
    const sourceWaits = !isAllSent(state, [source.id]);
    const targetWaits = !isAllSent(state, [target.id]);
    return ROSTER_TEXT.copyUnsaved(
        source.label,
        target.label,
        sourceWaits && targetWaits ? 'both' : targetWaits ? 'target' : 'source',
    );
}

/*
 * The roster view's side of the save queue (S14.5b3), for the route (`RosterView`, the real queue) and the dev
 * fixture (its own queue with a fake transport):
 * - feeds the queue the server rows of every account, read from the cache when the feed runs (second review S1), while
 *   they are fresh (`fresh`: every query has answered since
 *   the connection was last open, so rows that are not replayed yet after a reconnect are never fed; fix pass S4, M3),
 *   which also forgets the queue of an account that is gone. The first rows after the view mounts or after `fresh`
 *   came back are a fresh read for the queue (`setServer`'s `fresh`, review M1);
 * - gives the accounts as the person sees them (the server's characters with the unsent edits on top: the grid, the
 *   owned counts and the copy dialog's numbers all read these), which accounts have edits on their way (their rating
 *   is marked as pending: the stored value is shown until the batch lands; no client copy of the formula), and each
 *   account's save status.
 */

export type RosterEditing = {
    accounts: readonly GameAccount[];
    pendingIds: ReadonlySet<number>;
    statusOf: (accountId: number) => RosterSaveStatus;
    /** The level a character added back gets (review M4). */
    restoreLevelOf: (accountId: number, name: string) => number;
    set: (accountId: number, name: string, want: Want) => void;
    setMany: (accountId: number, changes: readonly (readonly [string, Want])[]) => void;
    flush: (accountId?: number) => void;
    flushAndWait: (accountIds?: readonly number[], timeoutMs?: number) => Promise<boolean>;
    retry: (accountId: number) => void;
    dismissRefusal: (accountId?: number) => void;
};

/**
 * `accounts`: the render's accounts (what the grid shows under the edits; a new list also means "the rows changed").
 * `read`: the same accounts read from the client cache at the moment it is called. The queue is fed only from `read`.
 */
export function useRosterEditing(
    store: RosterEditStore,
    accounts: readonly GameAccount[],
    fresh: boolean,
    read: () => readonly GameAccount[],
): RosterEditing {
    const state = useSyncExternalStore(store.subscribe, store.getState);

    // Second review S1: the rows are read when the effect runs, not taken from the render that scheduled it. A
    // render's passive effect can run after a later call settled (React runs pending effects first when the settle
    // publishes); its render's rows would then be older than that call, and the queue would drop an edit made during
    // the flight. The cache applies a call's rows before the call resolves, so rows read here hold every call that
    // has settled, whenever the effect runs.
    const fedSinceFresh = useRef(false);
    // biome-ignore lint/correctness/useExhaustiveDependencies: `accounts` only means "the rows changed"; they are read through `read`
    useEffect(() => {
        if (!fresh) {
            fedSinceFresh.current = false;
            return;
        }
        store.syncServer(
            read().map((a) => ({ id: a.id, server: a.characters })),
            !fedSinceFresh.current,
        );
        fedSinceFresh.current = true;
    }, [store, accounts, fresh, read]);

    const shown = useMemo(
        () =>
            accounts.map((a) => {
                const characters = effectiveCharacters(state, a.id, a.characters);
                return characters === a.characters ? a : { ...a, characters };
            }),
        [accounts, state],
    );
    const pendingIds = useMemo(
        () => new Set(accounts.filter((a) => hasPending(state, a.id)).map((a) => a.id)),
        [accounts, state],
    );

    const status = useCallback((id: number) => statusOf(state, id, store.now()), [state, store]);
    const restoreLevelOf = useCallback(
        (id: number, name: string) => restoreLevel(store.getState(), id, name),
        [store],
    );
    return {
        accounts: shown,
        pendingIds,
        statusOf: status,
        restoreLevelOf,
        set: store.edit,
        setMany: store.editMany,
        flush: store.flush,
        flushAndWait: store.flushAndWait,
        retry: store.retry,
        dismissRefusal: store.dismissRefusal,
    };
}
