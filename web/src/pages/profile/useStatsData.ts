import type { MmrHistory, MyCharacterStatRow, MyPlayerStatRow } from '@bindings/types';
import { useCallback } from 'react';
import { useAuth } from '@/auth/authStore';
import { useStdbConnection } from '@/stdb/connectionContext';
import { useReferenceSet } from '@/stdb/referenceSet';
import { type RouteSubscriptionState, useRouteSubscriptions } from '@/stdb/useRouteSubscriptions';
import { useRows } from '@/stdb/useRows';
import { useProfileFrameContext } from './profileFrameContext';
import { MY_STATS_QUERY } from './profileModel';
import type { GroupState, StatsData } from './StatsDashboard';
import { type ModeFilter, MY_CHARACTER_STATS_QUERY, mmrHistoryQueries } from './statsModel';
import { useMyProfile } from './useProfileData';

/*
 * The stats view's data (S14.5d2; docs/frontend/subscriptions.md "/profile/stats"). Views only, each its own route
 * subscription so one failure stalls only its own cards, all dropped when the view unmounts (`useRouteSubscriptions`):
 *
 * - `view_my_player_stats` (the tiles). The home subscribes it too, but the home is another route: it is dropped there
 *   before it is subscribed here.
 * - `view_my_character_stats` (the four ranked charts), with the reference set's base group for display names: the
 *   stats view may start it (A226 R1); it is kept for the session.
 * - `view_my_mmr_history(page, mode)`, pages 0 to 2 (A231 item 21), for the rating charts; the Mode filter picks the
 *   argument set (one at a time). Not for a guest: guests play casual matches only (D-23, `update_lobby_settings`
 *   forces Casual), and a rating row is written for ranked matches only.
 *
 * Reused from the frame (no second subscription): the active season, the per-mode ratings (`view_my_mmr_ratings` with
 * the Elo settings' starting rating).
 */

const NONE: readonly string[] = [];

export function useStatsData(mode: ModeFilter): StatsData {
    const auth = useAuth();
    const profile = useMyProfile();
    const frame = useProfileFrameContext();
    const conn = useStdbConnection();
    const db = conn?.db;
    const isGuest = profile?.isGuest ?? auth.user?.isGuest ?? false;

    // Egress (review S4 of S14.5d2): these subscriptions are dropped on leaving the view, so every return to it
    // downloads the whole set again, and the three views send every past season's rows too (filtered in the page,
    // `ofSeason`). Fine with one season; narrow them in the backend (active season only, a small trend view for the
    // history) before a second season is created. Not built yet.
    const players = useRouteSubscriptions(
        profile && db?.viewMyPlayerStats ? [MY_STATS_QUERY] : NONE,
    );
    const characters = useRouteSubscriptions(
        profile && db?.viewMyCharacterStats ? [MY_CHARACTER_STATS_QUERY] : NONE,
    );
    const history = useRouteSubscriptions(
        profile && !isGuest && db?.viewMyMmrHistory ? mmrHistoryQueries(mode) : NONE,
    );
    const ref = useReferenceSet();

    const playerRows = useRows<MyPlayerStatRow>((c) => c.db.viewMyPlayerStats, players.ready);
    const characterRows = useRows<MyCharacterStatRow>(
        (c) => c.db.viewMyCharacterStats,
        characters.ready,
    );
    const historyRows = useRows<MmrHistory>((c) => c.db.viewMyMmrHistory, history.ready);

    const { characterByName } = ref;
    const nameOf = useCallback(
        (key: string) => characterByName.get(key)?.displayName,
        [characterByName],
    );

    // A group is ready once its rows are in and the season is known; the season's failure fails every group.
    const stateOf = (sub: RouteSubscriptionState, extra = true): GroupState => {
        if (frame.seasonFailed || sub.error !== undefined) return 'failed';
        return profile !== undefined && sub.ready && frame.seasonReady && extra
            ? 'ready'
            : 'loading';
    };

    return {
        seasonId: frame.seasonId,
        players: { state: stateOf(players), rows: playerRows },
        characters: {
            // Names: wait for the reference set; if it failed, the stored names stand in.
            state: stateOf(characters, ref.ready || ref.error !== undefined),
            rows: characterRows,
            nameOf,
        },
        history: {
            state: isGuest
                ? 'guest'
                : frame.mmrState === 'failed'
                  ? 'failed'
                  : stateOf(history, frame.mmrState === 'ready'),
            rows: historyRows,
            current: frame.mmr,
        },
    };
}
