import type { MyLockedAccountRow } from '@bindings/types';
import { useMemo } from 'react';
import { type AccountLocks, accountLocksFromRows } from '@/lib/accountLocks';
import { useStdbConnection } from './connectionContext';
import { useRouteSubscriptions } from './useRouteSubscriptions';
import { useRows } from './useRows';

/*
 * The viewer's locked game accounts (S14.5w, A233 item 6): one route subscription to `view_my_locked_accounts`
 * (per caller, no argument; a row only for a locked account, about 40 B), made by the route that calls this and
 * dropped when it unmounts (`useRouteSubscriptions`). For a verified viewer only (`enabled`): a guest has no game
 * account. For the roster view now, the lobby room's account selection later.
 *
 * Fails soft: the answer is `undefined` until the view's first result, and stays `undefined` when the subscription
 * fails (the live database does not have the view until the module is published: the server refuses the query) or
 * the connection has no handle for it (an older bindings copy, a test double). The caller then keeps its fallback
 * (the roster's general lobby notice).
 */

export const MY_LOCKED_ACCOUNTS_QUERY = 'SELECT * FROM "view_my_locked_accounts"';

const NONE: readonly string[] = [];

export function useAccountLocks(enabled: boolean): AccountLocks | undefined {
    const db = useStdbConnection()?.db;
    const live = enabled && db?.viewMyLockedAccounts !== undefined;
    const sub = useRouteSubscriptions(live ? [MY_LOCKED_ACCOUNTS_QUERY] : NONE);
    const rows = useRows<MyLockedAccountRow>((c) => c.db.viewMyLockedAccounts, sub.ready);
    const locks = useMemo(() => accountLocksFromRows(rows), [rows]);
    return live && sub.ready && sub.error === undefined ? locks : undefined;
}
