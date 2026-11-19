import type {
    AccountRatingConfig,
    Achievement,
    EloConfig,
    HsrCharacter,
    MyMmrRatingRow,
    MyPlayerStatRow,
    MyProfileRow,
    MyRosterAccountRow,
    PlayerCardRow,
    Season,
} from '@bindings/types';
import { useMemo } from 'react';
import { useStdbConnection } from '@/stdb/connectionContext';
import { useRouteSubscriptions } from '@/stdb/useRouteSubscriptions';
import { useRows } from '@/stdb/useRows';
import {
    ACTIVE_SEASON_QUERY,
    achievementQuery,
    activeAccount,
    activeSeasonId,
    avatarQuery,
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
 * - The frame (every `/profile` route: header and rail): the avatar's one character row; the active season, the Elo
 *   settings and `view_my_mmr_ratings`; for a verified user `view_my_roster` (the active account) and the account
 *   rating weights. The profile row itself is Layer 0's (`view_my_profile`), read from the cache.
 * - The home: `view_my_player_stats`, `view_my_player_cards`, and the equipped title's achievement row.
 */

const NONE: readonly string[] = [];

/** The viewer's `view_my_profile` row (Layer 0 keeps it subscribed for the whole session). */
export function useMyProfile(): MyProfileRow | undefined {
    return useRows<MyProfileRow>((c) => c.db.viewMyProfile)[0];
}

export function useProfileFrame(profile: MyProfileRow | undefined) {
    const conn = useStdbConnection();
    const db = conn?.db;
    const verified = profile !== undefined && !profile.isGuest;
    const avatarName = profile?.avatarCharacterName ?? '';

    const avatar = useRouteSubscriptions(avatarName ? [avatarQuery(avatarName)] : NONE);
    const characters = useRows<HsrCharacter>((c) => c.db.hsrCharacter, avatar.ready);
    const avatarCharacter = characters.find((c) => c.name === avatarName);

    const base: string[] = [];
    if (profile && db?.season) base.push(ACTIVE_SEASON_QUERY);
    if (profile && db?.eloConfigTable) base.push(ELO_CONFIG_QUERY);
    if (profile && db?.viewMyMmrRatings) base.push(MY_MMR_QUERY);
    if (verified && db?.viewMyRoster) base.push(MY_ROSTER_QUERY);
    if (verified && db?.accountRatingConfig) base.push(RATING_CONFIG_QUERY);
    const frame = useRouteSubscriptions(base);

    const seasons = useRows<Season>((c) => c.db.season, frame.ready);
    const elo = useRows<EloConfig>((c) => c.db.eloConfigTable, frame.ready);
    const mmrRows = useRows<MyMmrRatingRow>((c) => c.db.viewMyMmrRatings, frame.ready);
    const rosterRows = useRows<MyRosterAccountRow>((c) => c.db.viewMyRoster, frame.ready);
    const ratingConfig = useRows<AccountRatingConfig>((c) => c.db.accountRatingConfig, frame.ready);

    const seasonId = activeSeasonId(seasons);
    const initialRating = elo[0]?.initialRating;
    const mmr = useMemo(
        () => mmrSummary(mmrRows, seasonId, initialRating),
        [mmrRows, seasonId, initialRating],
    );
    const account = useMemo(() => activeAccount(rosterRows), [rosterRows]);

    return {
        avatarCharacter,
        avatarLoading: avatarName !== '' && !avatar.ready && !avatarCharacter,
        frameReady: frame.ready,
        seasonId,
        mmr,
        account,
        ratingConfig: ratingConfig[0],
    };
}

export function useProfileHome(profile: MyProfileRow | undefined, seasonId: number) {
    const conn = useStdbConnection();
    const db = conn?.db;

    const stats = useRouteSubscriptions(profile && db?.viewMyPlayerStats ? [MY_STATS_QUERY] : NONE);
    const statRows = useRows<MyPlayerStatRow>((c) => c.db.viewMyPlayerStats, stats.ready);
    const totals = useMemo(() => statTotals(statRows, seasonId), [statRows, seasonId]);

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
        statsReady: stats.ready,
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
