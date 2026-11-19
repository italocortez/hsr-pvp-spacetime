import type { HsrCharacter, MyProfileRow } from '@bindings/types';
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useAuth } from '@/auth/authStore';
import { useRouteSubscriptions } from './useRouteSubscriptions';
import { useRows } from './useRows';

/*
 * The signed-in viewer's avatar character (S14.5a2, A231 item 9): the one `hsr_character` row of the avatar the
 * profile names, subscribed once for the whole shell, so the bar's account chip (members and guests) and the profile
 * frame (header and portrait) read the same row and `/profile` never subscribes it twice. Never the reference set: a
 * filtered query of one row (about 190 bytes). Nothing for a visitor (no `view_my_profile` row, so no name). A new
 * avatar changes the query: the old row's subscription is dropped and the new one's taken (`useRouteSubscriptions`).
 * Session-wide like Layer 0, and unsubscribed when the shell unmounts or the viewer signs out. Plain SQL and the
 * SDK-free hooks of this folder: this file is in the entry chunk with the bar.
 */

const NONE: readonly string[] = [];

/** SQL text with a quoted string (a quote doubled). */
function quoted(value: string): string {
    return `'${value.replaceAll("'", "''")}'`;
}

/** The one character row of an avatar. */
export function avatarCharacterQuery(characterName: string): string {
    return `SELECT * FROM "hsr_character" WHERE "hsr_character"."name" = ${quoted(characterName)}`;
}

export type AvatarCharacter = {
    /** The avatar's character name from the profile row ('' for none, or no row). */
    name: string;
    /** The character's row, once in. */
    character: HsrCharacter | undefined;
    /** A name is set and its row is not in yet (false once the query failed). */
    loading: boolean;
};

const NO_AVATAR: AvatarCharacter = { name: '', character: undefined, loading: false };

const AvatarCharacterContext = createContext<AvatarCharacter>(NO_AVATAR);

/** Subscribes the viewer's avatar row while they are signed in and hands it to `useAvatarCharacter`. */
export function AvatarCharacterProvider({ children }: { children?: ReactNode }) {
    // Signed in by the auth store's word (Layer 0 has answered, not suspended): the row in the cache alone is not that.
    const user = useAuth().user;
    const signedIn = user !== undefined;
    // Re-read when the auth store changes too: Layer 0 may answer with rows that arrived without row events.
    const profile = useRows<MyProfileRow>((c) => c.db.viewMyProfile, user)[0];
    const name = (signedIn && profile?.avatarCharacterName) || '';
    const sub = useRouteSubscriptions(name ? [avatarCharacterQuery(name)] : NONE);
    const rows = useRows<HsrCharacter>((c) => c.db.hsrCharacter, sub.ready);
    const character = name ? rows.find((c) => c.name === name) : undefined;
    // A failed query is not loading any more (review M6): the portrait card falls back to the initial, not "…".
    const loading = name !== '' && !sub.ready && !sub.error && !character;
    const value = useMemo(() => ({ name, character, loading }), [name, character, loading]);
    return (
        <AvatarCharacterContext.Provider value={value}>{children}</AvatarCharacterContext.Provider>
    );
}

/** The viewer's avatar character (nothing outside the provider or for a visitor). */
export function useAvatarCharacter(): AvatarCharacter {
    return useContext(AvatarCharacterContext);
}
