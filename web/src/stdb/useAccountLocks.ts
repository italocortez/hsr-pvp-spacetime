import type { MyLockedAccountRow } from '@bindings/types';
import { useEffect, useMemo, useState } from 'react';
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
 * Fails soft: `locks` is `undefined` until the view's first result, and while the subscription is failed (the live
 * database does not have the view until the module is published: the server refuses the query) or the connection has
 * no handle for it (an older bindings copy, a test double). The caller then keeps its fallback (the roster's general
 * lobby notice). A good result after a failure (a replay after a reconnect) brings the locks back (fix pass, review
 * L1: the subscription's first error is not read once it is ready again).
 *
 * `pending` (fix pass, review L2): the view is live and has neither answered nor failed yet, for at most
 * LOCKS_WAIT_MS. The caller holds its fallback back meanwhile, so the general notice does not flash before the lock
 * note; past the wait the fallback shows as before.
 */

export const MY_LOCKED_ACCOUNTS_QUERY = 'SELECT * FROM "view_my_locked_accounts"';

/** How long the fallback waits for the view's first answer. */
export const LOCKS_WAIT_MS = 1500;

export type AccountLocksState = {
    /** The locked accounts; undefined while the view has not answered or is failed. */
    locks: AccountLocks | undefined;
    /** The first answer is still awaited (at most LOCKS_WAIT_MS): hold the fallback back. */
    pending: boolean;
};

const NONE: readonly string[] = [];

export function useAccountLocks(enabled: boolean): AccountLocksState {
    const db = useStdbConnection()?.db;
    const live = enabled && db?.viewMyLockedAccounts !== undefined;
    const sub = useRouteSubscriptions(live ? [MY_LOCKED_ACCOUNTS_QUERY] : NONE);
    const rows = useRows<MyLockedAccountRow>((c) => c.db.viewMyLockedAccounts, sub.ready);
    const locks = useMemo(() => accountLocksFromRows(rows), [rows]);

    // The bounded wait starts when the view becomes live (the profile arrived, a verified viewer).
    const [waited, setWaited] = useState(false);
    useEffect(() => {
        setWaited(false);
        if (!live) return;
        const timer = setTimeout(() => setWaited(true), LOCKS_WAIT_MS);
        return () => clearTimeout(timer);
    }, [live]);

    // `ready` is false after an error and true again after a good replay; the error is kept by the shared hook.
    const answered = live && sub.ready;
    const failed = live && !sub.ready && sub.error !== undefined;
    return {
        locks: answered ? locks : undefined,
        pending: live && !answered && !failed && !waited,
    };
}
