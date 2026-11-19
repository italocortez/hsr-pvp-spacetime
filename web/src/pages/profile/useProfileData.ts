import type {
    AccountRatingConfig,
    Achievement,
    EloConfig,
    MyMmrRatingRow,
    MyPlayerStatRow,
    MyProfileRow,
    MyRosterAccountRow,
    PlayerCardRow,
    Season,
} from '@bindings/types';
import { useMemo, useRef } from 'react';
import { useAvatarCharacter } from '@/stdb/avatarCharacter';
import { useStdbConnection } from '@/stdb/connectionContext';
import {
    type RouteSubscriptionState,
    useFreshRouteSubscriptions,
    useRouteSubscriptions,
} from '@/stdb/useRouteSubscriptions';
import { useRows } from '@/stdb/useRows';
import type { ProfileFrame } from './profileFrameContext';
import {
    ACTIVE_SEASON_QUERY,
    achievementQuery,
    activeAccount,
    activeSeasonId,
    cardOf,
    ELO_CONFIG_QUERY,
    MY_CARDS_QUERY,
    MY_MMR_QUERY,
    MY_ROSTER_QUERY,
    MY_STATS_QUERY,
    mmrSummary,
    RATING_CONFIG_QUERY,
    statTotals,
} from './profileModel';

/*
 * The profile's data (S14.5a). Only views and public rows, never `User` and never the reference set (A226 R1). Each
 * group is its own route subscription, so a change in one (a new avatar, a title equipped) resubscribes that one
 * alone, and a view the live database lacks (the player cards before the S14.5s publish) fails alone. Everything is
 * dropped when the route that subscribed it unmounts (`useRouteSubscriptions`).
 *
 * - The frame (every `/profile` route: header and rail): the avatar's one character row (subscribed by the shell,
 *   `@/stdb/avatarCharacter`, shared with the bar's chip since S14.5a2); the active season; the Elo
 *   settings with `view_my_mmr_ratings`; for a verified user `view_my_roster` (the active account) with the account
 *   rating weights (four groups, so one failure stalls only its own card). The profile row itself is Layer 0's
 *   (`view_my_profile`), read from the cache.
 * - The home: `view_my_player_stats`, `view_my_player_cards`, and the equipped title's achievement row.
 */

const NONE: readonly string[] = [];

/** A card's data: still coming, in, or a subscription failed (the card says so instead of guessing). */
export type LoadState = 'loading' | 'ready' | 'failed';

function loadState(
    sub: RouteSubscriptionState,
    gate: boolean,
    gateError: string | undefined,
): LoadState {
    if (sub.error !== undefined || gateError !== undefined) return 'failed';
    return sub.ready && gate ? 'ready' : 'loading';
}

/**
 * The viewer's `view_my_profile` row (Layer 0 keeps it subscribed for the whole session). A row that goes missing
 * while the page is open (a new connection's empty cache before the replay) is bridged by the last one seen, so the
 * page does not flip to its guest or loading form and an edit in progress stays open (review M1). A real sign-out or
 * deletion leaves the route anyway (the guard, `signOut`).
 */
export function useMyProfile(): MyProfileRow | undefined {
    const row = useRows<MyProfileRow>((c) => c.db.viewMyProfile)[0];
    const last = useRef<MyProfileRow | undefined>(row);
    if (row) last.current = row;
    return row ?? last.current;
}

export function useProfileFrame(profile: MyProfileRow | undefined) {
    const conn = useStdbConnection();
    const db = conn?.db;
    const verified = profile !== undefined && !profile.isGuest;
    // The avatar's character row is the shell's (S14.5a2): the bar's chip reads it too, so it is subscribed once.
    const avatar = useAvatarCharacter();

    // Three groups (review S4), so one failure stalls only its own cards: the season (the stats bar and the MMR card
    // read it), the MMR card's rows, the account card's rows.
    const season = useRouteSubscriptions(profile && db?.season ? [ACTIVE_SEASON_QUERY] : NONE);
    const mmrQueries: string[] = [];
    if (profile && db?.eloConfigTable) mmrQueries.push(ELO_CONFIG_QUERY);
    if (profile && db?.viewMyMmrRatings) mmrQueries.push(MY_MMR_QUERY);
    const mmrSub = useRouteSubscriptions(mmrQueries);
    const accountQueries: string[] = [];
    if (verified && db?.viewMyRoster) accountQueries.push(MY_ROSTER_QUERY);
    if (verified && db?.accountRatingConfig) accountQueries.push(RATING_CONFIG_QUERY);
    // With `fresh`: the roster's save queue reads rows only once they are replayed after a reconnect (S14.5b3 fix S4).
    const accountSub = useFreshRouteSubscriptions(accountQueries);

    const seasons = useRows<Season>((c) => c.db.season, season.ready);
    const elo = useRows<EloConfig>((c) => c.db.eloConfigTable, mmrSub.ready);
    const mmrRows = useRows<MyMmrRatingRow>((c) => c.db.viewMyMmrRatings, mmrSub.ready);
    const rosterRows = useRows<MyRosterAccountRow>((c) => c.db.viewMyRoster, accountSub.ready);
    const ratingConfig = useRows<AccountRatingConfig>(
        (c) => c.db.accountRatingConfig,
        accountSub.ready,
    );

    // Known once the profile row is in and the season group has answered (no active season is an answer too).
    const seasonReady = profile !== undefined && season.ready;
    const seasonId = activeSeasonId(seasons);
    const initialRating = elo[0]?.initialRating;
    const mmr = useMemo(
        () => mmrSummary(mmrRows, seasonId, initialRating),
        [mmrRows, seasonId, initialRating],
    );
    const account = useMemo(() => activeAccount(rosterRows), [rosterRows]);

    return {
        avatarCharacter: avatar.character,
        avatarLoading: avatar.loading,
        seasonId,
        seasonReady,
        seasonFailed: season.error !== undefined,
        /** The MMR card's rows: shown once in and the season known; a failure says so instead of starting values. */
        mmrState: loadState(mmrSub, seasonReady, season.error),
        mmr,
        /** The account card's rows (the roster view, the rating weights). */
        accountState: loadState(accountSub, profile !== undefined, undefined),
        /** The account rows have answered since the connection was last open (not stale after a reconnect). */
        accountFresh: profile !== undefined && accountSub.fresh,
        account,
        ratingConfig: ratingConfig[0],
    };
}

export function useProfileHome(profile: MyProfileRow | undefined, frame: ProfileFrame) {
    const conn = useStdbConnection();
    const db = conn?.db;
    const { seasonId } = frame;

    const stats = useRouteSubscriptions(profile && db?.viewMyPlayerStats ? [MY_STATS_QUERY] : NONE);
    const statRows = useRows<MyPlayerStatRow>((c) => c.db.viewMyPlayerStats, stats.ready);
    const totals = useMemo(() => statTotals(statRows, seasonId), [statRows, seasonId]);
    // The totals are the active season's only once the season is known (review S4): before that they would be the
    // pre-season rows (season 0) shown as if they were this season's.
    const statsState: LoadState =
        stats.error !== undefined || frame.seasonFailed
            ? 'failed'
            : stats.ready && frame.seasonReady
              ? 'ready'
              : 'loading';

    // Its own subscription: the live test database lacks the view until the S14.5s publish (fails alone).
    const cards = useRouteSubscriptions(profile && db?.viewMyPlayerCards ? [MY_CARDS_QUERY] : NONE);
    const cardRows = useRows<PlayerCardRow>((c) => c.db.viewMyPlayerCards, cards.ready);

    const titleId = profile?.displayedAchievementId;
    const title = useRouteSubscriptions(
        titleId !== undefined && titleId > 0 && db?.achievement
            ? [achievementQuery(titleId)]
            : NONE,
    );
    const achievements = useRows<Achievement>((c) => c.db.achievement, title.ready);

    return {
        statsState,
        totals,
        cardsState: cards.error
            ? ('unavailable' as const)
            : cards.ready
              ? ('ready' as const)
              : ('loading' as const),
        bestAlly: cardOf(cardRows, 'BestAlly'),
        nemesis: cardOf(cardRows, 'Nemesis'),
        title: titleId ? achievements.find((a) => a.id === titleId) : undefined,
        titleLoading: titleId !== undefined && titleId > 0 && !title.ready,
    };
}
