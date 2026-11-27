import type { MyLobbyListRow } from '@bindings/types';
import { LOBBY_LIVE_STAGES, lobbyHoldOf } from '@shared/lobby-rules/lobbySettings';
import { useSyncExternalStore } from 'react';
import { notifyAll } from './guard';

/*
 * The viewer's lobbies (`view_my_lobbies`, Layer 0): the rows and whether the view has had its first result on the
 * current connection. Layer 0 (`layer0.ts`) writes it; pages read it. Kept apart from `layer0.ts` since S14.4c so a
 * page chunk can read it without the SDK (`layer0.ts` builds its SQL with the SDK's `toSql`): the landing page's
 * "Play Now" (the one-lobby rule) and the lobby placeholder at `/lobby/$lobbyId`.
 */

export type MyLobbiesState = {
    rows: readonly MyLobbyListRow[];
    /** The view's first result has arrived on the current connection. */
    ready: boolean;
};

const EMPTY: MyLobbiesState = { rows: [], ready: false };
let state: MyLobbiesState = EMPTY;
const listeners = new Set<() => void>();

/** Layer 0's writer: the rows after a change (`ready` once the view has applied), or nothing (stopped). */
export function setMyLobbies(rows: readonly MyLobbyListRow[], ready: boolean): void {
    if (state.ready === ready && rows.length === 0 && state.rows.length === 0) return;
    state = { rows, ready };
    notifyAll(listeners);
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** The current state, outside React (a handler that has just awaited a call). */
export function getMyLobbies(): MyLobbiesState {
    return state;
}

/** Calls `listener` on every change; returns the unsubscribe. */
export function subscribeMyLobbies(listener: () => void): () => void {
    return subscribe(listener);
}

/** The viewer's lobbies (`view_my_lobbies`), empty until the first result. */
export function useMyLobbies(): readonly MyLobbyListRow[] {
    return useSyncExternalStore(subscribe, () => state.rows);
}

/** The rows and whether they have arrived. */
export function useMyLobbiesState(): MyLobbiesState {
    return useSyncExternalStore(subscribe, () => state);
}

/**
 * The lobby the viewer is in now (S14.5b2 fix S2 as the roster's `noticeLobbyOf`; moved here in S14.5w for the bar's
 * guest sign-out, A233 item 1), from `view_my_lobbies`: the membership that holds the person (`lobbyHoldOf` is
 * `held`: not AwaitingResult, the match being over) and that they have not left (`isAway`: a left player's leftover
 * row). The one-lobby rule (D-22) allows one such row; should the cache ever hold two, a live match wins over a
 * waiting room, so a link leads to the game in progress. Never the first row blindly: a finished or left lobby may
 * come first.
 */
export function currentLobbyOf<R extends { stage: { tag: string }; isAway: boolean }>(
    rows: readonly R[],
): R | undefined {
    const current = rows.filter((r) => !r.isAway && lobbyHoldOf(r) === 'held');
    return (
        current.find((r) => (LOBBY_LIVE_STAGES as readonly string[]).includes(r.stage.tag)) ??
        current[0]
    );
}
