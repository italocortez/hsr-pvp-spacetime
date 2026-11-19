import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { GameAccount } from '@/lib/gameAccounts';
import type { RosterEditStore } from '@/lib/rosterEditStore';
import {
    effectiveCharacters,
    hasPending,
    type RosterSaveStatus,
    statusOf,
    type Want,
} from '@/lib/rosterEdits';

/*
 * The roster view's side of the save queue (S14.5b3), for the route (`RosterView`, the real queue) and the dev
 * fixture (its own queue with a fake transport):
 * - feeds the queue the server rows of every account once they are known (`ready`), which also forgets the queue of
 *   an account that is gone;
 * - gives the accounts as the person sees them (the server's characters with the unsent edits on top: the grid, the
 *   owned counts and the copy dialog's numbers all read these), which accounts have edits on their way (their rating
 *   is marked as pending: the stored value is shown until the batch lands; no client copy of the formula), and each
 *   account's save status.
 */

export type RosterEditing = {
    accounts: readonly GameAccount[];
    pendingIds: ReadonlySet<number>;
    statusOf: (accountId: number) => RosterSaveStatus;
    set: (accountId: number, name: string, want: Want) => void;
    setMany: (accountId: number, changes: readonly (readonly [string, Want])[]) => void;
    flush: (accountId?: number) => void;
    flushAndWait: (accountIds?: readonly number[]) => Promise<void>;
};

export function useRosterEditing(
    store: RosterEditStore,
    accounts: readonly GameAccount[],
    ready: boolean,
): RosterEditing {
    const state = useSyncExternalStore(store.subscribe, store.getState);

    useEffect(() => {
        if (!ready) return;
        store.syncServer(accounts.map((a) => ({ id: a.id, server: a.characters })));
    }, [store, accounts, ready]);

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
    return {
        accounts: shown,
        pendingIds,
        statusOf: status,
        set: store.edit,
        setMany: store.editMany,
        flush: store.flush,
        flushAndWait: store.flushAndWait,
    };
}
