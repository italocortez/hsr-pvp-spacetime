import type { UserByUsernameRow } from '@bindings/types';
import { useEffect, useState } from 'react';
import { useStdbConnection } from './connectionContext';
import { useRouteSubscriptions } from './useRouteSubscriptions';
import { useRows } from './useRows';

/*
 * S14.5a (A226 R2): "is this username taken?" while the person types, through the exact lookup the module already
 * serves: `view_user_by_username(name)`, an argument view that reads the unique `User.username` index (one row or
 * none; the `User` table itself is private and never subscribed). One argument at a time: the candidate is looked up
 * after a pause in typing, and a new candidate replaces the old subscription (`useRouteSubscriptions` drops it).
 * Plain SQL, no SDK import. The module's refusal on Save stays the authority: a name freed or taken between the
 * check and the save is reported there.
 */

/** The pause after the last keystroke before a name is looked up. */
export const USERNAME_CHECK_PAUSE_MS = 500;

/** The lookup's SQL for `name` (a quote is doubled; the username rule allows none anyway). */
export function usernameLookupQuery(name: string): string {
    return `SELECT * FROM view_user_by_username('${name.replaceAll("'", "''")}')`;
}

export type UsernameCheck =
    /** Nothing to check (no candidate). */
    | { state: 'idle' }
    /** Waiting for the pause or for the lookup's answer. */
    | { state: 'checking'; name: string }
    | { state: 'free'; name: string }
    | { state: 'taken'; name: string }
    /** The lookup failed (or the connection has no such view): only Save can tell. */
    | { state: 'unknown'; name: string };

const NONE: readonly string[] = [];

/**
 * The state of the lookup for `candidate` (a trimmed name the rule accepts and that is not the viewer's own; null for
 * none). `ownId`: a row with the viewer's own id is not "taken".
 */
export function useUsernameCheck(
    candidate: string | null,
    ownId: number | undefined,
    pauseMs: number = USERNAME_CHECK_PAUSE_MS,
): UsernameCheck {
    const conn = useStdbConnection();
    const supported = conn?.db.viewUserByUsername !== undefined;
    const [looked, setLooked] = useState<string | null>(null);

    useEffect(() => {
        if (candidate === null) {
            setLooked(null);
            return;
        }
        const timer = setTimeout(() => setLooked(candidate), pauseMs);
        return () => clearTimeout(timer);
    }, [candidate, pauseMs]);

    const active = supported && looked !== null && looked === candidate;
    const { ready, error } = useRouteSubscriptions(active ? [usernameLookupQuery(looked)] : NONE);
    const rows = useRows<UserByUsernameRow>((c) => c.db.viewUserByUsername, ready);

    if (candidate === null) return { state: 'idle' };
    if (!supported) return { state: 'unknown', name: candidate };
    if (!active) return { state: 'checking', name: candidate };
    if (error) return { state: 'unknown', name: candidate };
    if (!ready) return { state: 'checking', name: candidate };
    const holder = rows.find((r) => r.username === candidate);
    return holder && holder.userId !== ownId
        ? { state: 'taken', name: candidate }
        : { state: 'free', name: candidate };
}
