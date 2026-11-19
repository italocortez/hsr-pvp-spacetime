import type { Achievement, UserAchievementViewRow } from '@bindings/types';

/*
 * The achievements view's model (S14.5e): every achievement (the public `achievement` table) joined to the viewer's
 * earned ones (`view_user_achievements(<my id>)`), in the mockup's order. Pure; the view and the dev fixture share it.
 *
 * What the data has, and nothing more: name, description, rarity (Rare, Epic, Legendary), "Unique" for a title that
 * can be awarded once (`maxAwards === 1`, research 1.5), "awarded by organizers" for a manual-only one, the award
 * date. No progress: no view carries a player's progress toward a criterion (the criteria table holds thresholds,
 * the stats views the counts, but the module's resolver is not exposed and its rules are not the page's to copy).
 */

export type Rarity = 'Rare' | 'Epic' | 'Legendary';

export type AchievementItem = {
    id: number;
    name: string;
    description: string;
    rarity: Rarity;
    /** At most one award ever (`maxAwards === 1`). */
    unique: boolean;
    /** Never awarded automatically: staff or organizers award it. */
    manualOnly: boolean;
    /** When the viewer earned it (ms since the epoch); undefined while locked. */
    earnedAt: number | undefined;
};

export type AchievementFilter = 'all' | 'earned' | 'locked';

export const ALL_ACHIEVEMENTS_QUERY = 'SELECT * FROM "achievement"';

/** One user's titles (the argument view; one argument set at a time). */
export function userAchievementsQuery(userId: number): string {
    return `SELECT * FROM view_user_achievements(${Math.trunc(userId)})`;
}

const RARITY_RANK: Record<Rarity, number> = { Legendary: 0, Epic: 1, Rare: 2 };

function rarityOf(tag: string): Rarity {
    return tag === 'Legendary' || tag === 'Epic' ? tag : 'Rare';
}

function millis(t: { microsSinceUnixEpoch: bigint }): number {
    return Number(t.microsSinceUnixEpoch / 1000n);
}

/**
 * Every achievement with its earned date, in the mockup's order: earned first (rarest first, then the newest
 * award), then locked (rarest first, then by name).
 */
export function achievementItems(
    achievements: readonly Achievement[],
    earned: readonly UserAchievementViewRow[],
): AchievementItem[] {
    const earnedAt = new Map<number, number>();
    for (const row of earned) {
        const at = millis(row.awardedAt);
        const before = earnedAt.get(row.achievementId);
        if (before === undefined || at < before) earnedAt.set(row.achievementId, at);
    }
    const items = achievements.map(
        (a): AchievementItem => ({
            id: a.id,
            name: a.name,
            description: a.description,
            rarity: rarityOf(a.rarity.tag),
            unique: a.maxAwards === 1,
            manualOnly: a.isManualOnly,
            earnedAt: earnedAt.get(a.id),
        }),
    );
    return sortAchievementItems(items);
}

/** The mockup's order (above), on a copy. */
export function sortAchievementItems(items: readonly AchievementItem[]): AchievementItem[] {
    return [...items].sort(compareItems);
}

function compareItems(a: AchievementItem, b: AchievementItem): number {
    const aEarned = a.earnedAt !== undefined;
    const bEarned = b.earnedAt !== undefined;
    if (aEarned !== bEarned) return aEarned ? -1 : 1;
    const rank = RARITY_RANK[a.rarity] - RARITY_RANK[b.rarity];
    if (rank !== 0) return rank;
    if (aEarned && bEarned && a.earnedAt !== b.earnedAt) {
        return (b.earnedAt as number) - (a.earnedAt as number);
    }
    return a.name.localeCompare(b.name, 'en') || a.id - b.id;
}

export function filterItems(
    items: readonly AchievementItem[],
    filter: AchievementFilter,
): AchievementItem[] {
    if (filter === 'all') return [...items];
    const earned = filter === 'earned';
    return items.filter((i) => (i.earnedAt !== undefined) === earned);
}

export function countEarned(items: readonly AchievementItem[]): number {
    return items.filter((i) => i.earnedAt !== undefined).length;
}

/** The rarity groups (look question L1, variant B), rarest first; empty groups left out. */
export function groupByRarity(
    items: readonly AchievementItem[],
): { rarity: Rarity; items: AchievementItem[] }[] {
    const order: Rarity[] = ['Legendary', 'Epic', 'Rare'];
    return order
        .map((rarity) => ({ rarity, items: items.filter((i) => i.rarity === rarity) }))
        .filter((g) => g.items.length > 0);
}

const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
] as const;

/** The mockup's date ("Mar 14, 2026"), in the viewer's own calendar day. */
export function formatEarnedDate(ms: number): string {
    const d = new Date(ms);
    return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}
