import type { UsernameTakenRow } from '@bindings/types';
import { usernameRuleError } from '@shared/identity/username';
import { useEffect, useState } from 'react';
import { useAuth } from '@/auth/authStore';
import { useStdbConnection } from './connectionContext';
import { useRouteSubscriptions } from './useRouteSubscriptions';
import { useRows } from './useRows';

/*
 * S14.5a (A226 R2), S14.5a2 (A231 item 5): "is this username taken?" while the person types, through the module's
 * per-caller argument view `view_username_taken(name)`: one row `{ username, taken: true }` when another account holds
 * the name, none when it is free (or is the viewer's own); nothing of the holder. It answers signed-in callers only, so
 * it is asked only while the viewer is signed in. The rule runs first (`usernameRuleError`; the view does not run it),
 * and the name is lowercased (the view lowercases too; the rule allows lowercase only). One argument at a time: the
 * candidate is looked up after a pause in typing, and a new candidate replaces the old subscription
 * (`useRouteSubscriptions` drops it). Plain SQL, no SDK import. The module's refusal on Save stays the authority: a
 * name freed or taken between the check and the save is reported there. Until the module with the view is published
 * the subscription fails, and the check says "checked when you save" (`unknown`).
 */

/** The pause after the last keystroke before a name is looked up. */
export const USERNAME_CHECK_PAUSE_MS = 500;

/** The lookup's SQL for `name` (a quote is doubled; the username rule allows none anyway). */
export function usernameLookupQuery(name: string): string {
    return `SELECT * FROM view_username_taken('${name.replaceAll("'", "''")}')`;
}

export type UsernameCheck =
    /** Nothing to check (no candidate). */
    | { state: 'idle' }
    /** Waiting for the pause or for the lookup's answer. */
    | { state: 'checking'; name: string }
    | { state: 'free'; name: string }
    | { state: 'taken'; name: string }
    /** The lookup failed (or the connection has no such view, or no one is signed in): only Save can tell. */
    | { state: 'unknown'; name: string };

const NONE: readonly string[] = [];

/**
 * The state of the lookup for `candidate` (a name that is not the viewer's own; null for none). A name the rule
 * refuses is not looked up (idle: the rule's sentence says what is wrong).
 */
export function useUsernameCheck(
    candidate: string | null,
    pauseMs: number = USERNAME_CHECK_PAUSE_MS,
): UsernameCheck {
    const conn = useStdbConnection();
    const signedIn = useAuth().user !== undefined;
    const supported = signedIn && conn?.db.viewUsernameTaken !== undefined;
    const name =
        candidate !== null && usernameRuleError(candidate) === null
            ? candidate.trim().toLowerCase()
            : null;
    const [looked, setLooked] = useState<string | null>(null);

    useEffect(() => {
        if (name === null) {
            setLooked(null);
            return;
        }
        const timer = setTimeout(() => setLooked(name), pauseMs);
        return () => clearTimeout(timer);
    }, [name, pauseMs]);

    const active = supported && looked !== null && looked === name;
    const { ready, error } = useRouteSubscriptions(active ? [usernameLookupQuery(looked)] : NONE);
    const rows = useRows<UsernameTakenRow>((c) => c.db.viewUsernameTaken, ready);

    if (name === null) return { state: 'idle' };
    if (!supported) return { state: 'unknown', name };
    if (!active) return { state: 'checking', name };
    if (error) return { state: 'unknown', name };
    if (!ready) return { state: 'checking', name };
    return rows.some((r) => r.username === name && r.taken)
        ? { state: 'taken', name }
        : { state: 'free', name };
}
