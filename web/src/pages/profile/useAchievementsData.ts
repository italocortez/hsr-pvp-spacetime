import type { Achievement, UserAchievementViewRow } from '@bindings/types';
import { useMemo } from 'react';
import { useAuth } from '@/auth/authStore';
import { useStdbConnection } from '@/stdb/connectionContext';
import { useRouteSubscriptions } from '@/stdb/useRouteSubscriptions';
import { useRows } from '@/stdb/useRows';
import type { AchievementsState } from './AchievementsPanel';
import {
    type AchievementItem,
    ALL_ACHIEVEMENTS_QUERY,
    achievementItems,
    MY_ACHIEVEMENTS_QUERY,
} from './achievementsModel';
import { useMyProfile } from './useProfileData';

/*
 * The achievements view's data (S14.5e; docs/frontend/subscriptions.md "/profile/achievements"). Two route
 * subscriptions, dropped when the view unmounts:
 *
 * - `SELECT * FROM "achievement"`: every definition (public; three rows in the seed, well under 1 kB). Not part of the
 *   reference set: the set's groups are the roster's data, and this view must not start them (it needs no character).
 * - `SELECT * FROM view_my_achievements`: the viewer's earned titles (`achievementId`, `awardedAt`), a guest's too
 *   (guests earn titles in casual play; they cannot wear one). S14.5v (A233 item 21): a per-caller view with no
 *   argument; `user_achievement` is private and nobody else's titles can be asked for.
 *
 * The worn title is the profile row's `displayedAchievementId` (Layer 0), never a copy. `achievement_criteria` is not
 * read: no progress is shown (no view carries a player's progress).
 */

const NONE: readonly string[] = [];

export function useAchievementsData(): {
    state: AchievementsState;
    items: AchievementItem[];
    equippedId: number | undefined;
    isGuest: boolean;
} {
    const auth = useAuth();
    const profile = useMyProfile();
    const db = useStdbConnection()?.db;
    // Subscribed once the profile row is in (as before S14.5v, when the query carried the viewer's id). The player card
    // shows only the worn title.
    const userId = profile?.id;
    const queries =
        userId !== undefined && db?.achievement && db.viewMyAchievements
            ? [ALL_ACHIEVEMENTS_QUERY, MY_ACHIEVEMENTS_QUERY]
            : NONE;
    const sub = useRouteSubscriptions(queries);
    const achievements = useRows<Achievement>((c) => c.db.achievement, sub.ready);
    const earned = useRows<UserAchievementViewRow>((c) => c.db.viewMyAchievements, sub.ready);
    const items = useMemo(() => achievementItems(achievements, earned), [achievements, earned]);

    // A connection without the two handles (an older bindings copy, a test double) cannot show the list.
    const missing = profile !== undefined && (!db?.achievement || !db.viewMyAchievements);
    const state: AchievementsState =
        sub.error !== undefined || missing ? 'failed' : sub.ready && profile ? 'ready' : 'loading';
    const titleId = profile?.displayedAchievementId;
    return {
        state,
        items,
        equippedId: titleId !== undefined && titleId > 0 ? titleId : undefined,
        // The auth store knows a guest before the row is in (the layout's fallback, review M1 of S14.5a).
        isGuest: profile?.isGuest ?? auth.user?.isGuest ?? false,
    };
}
