import type { Achievement, UserAchievementViewRow } from '@bindings/types';
import { describe, expect, it } from 'vitest';
import {
    achievementItems,
    countEarned,
    filterItems,
    formatEarnedDate,
    groupByRarity,
    MY_ACHIEVEMENTS_QUERY,
} from './achievementsModel';

/* T-S14.5e: the achievements view's model: the join, the mockup's order, the filter, the groups, the query text. */

function achievement(
    id: number,
    name: string,
    rarity: 'Rare' | 'Epic' | 'Legendary',
    over: Partial<Achievement> = {},
): Achievement {
    return {
        id,
        name,
        description: `${name} description`,
        rarity: { tag: rarity },
        isManualOnly: false,
        maxAwards: undefined,
        createdById: 0,
        createdDate: { microsSinceUnixEpoch: 0n },
        lastModifiedById: 0,
        lastModifiedDate: { microsSinceUnixEpoch: 0n },
        ...over,
    } as unknown as Achievement;
}

const award = (achievementId: number, ms: number): UserAchievementViewRow =>
    ({
        achievementId,
        awardedAt: { microsSinceUnixEpoch: BigInt(ms) * 1000n },
    }) as unknown as UserAchievementViewRow;

const DEFS = [
    achievement(1, 'Veteran', 'Rare'),
    achievement(2, 'MMR Elite', 'Epic'),
    achievement(3, 'Solar First', 'Legendary', { maxAwards: 1, isManualOnly: true }),
    achievement(4, 'Bracket Breaker', 'Epic'),
    achievement(5, 'Astral Regular', 'Rare'),
];

describe('achievementItems', () => {
    it('earned first (rarest, then the newest award), then locked (rarest, then by name)', () => {
        const items = achievementItems(DEFS, [award(1, 3000), award(2, 1000), award(4, 2000)]);
        expect(items.map((i) => i.id)).toEqual([4, 2, 1, 3, 5]);
        expect(items.map((i) => i.earnedAt)).toEqual([2000, 1000, 3000, undefined, undefined]);
    });

    it('reads Unique from maxAwards = 1 and keeps the manual flag', () => {
        const solar = achievementItems(DEFS, []).find((i) => i.id === 3);
        expect(solar).toMatchObject({ unique: true, manualOnly: true, rarity: 'Legendary' });
        expect(achievementItems(DEFS, []).find((i) => i.id === 1)?.unique).toBe(false);
    });

    it('an award of an achievement that no longer exists is ignored; a duplicate keeps the first date', () => {
        const items = achievementItems(DEFS, [award(99, 5), award(1, 900), award(1, 100)]);
        expect(items).toHaveLength(5);
        expect(items.find((i) => i.id === 1)?.earnedAt).toBe(100);
    });
});

describe('filter and groups', () => {
    const items = achievementItems(DEFS, [award(1, 1), award(3, 2)]);

    it('All, Earned and Locked', () => {
        expect(filterItems(items, 'all')).toHaveLength(5);
        expect(filterItems(items, 'earned').map((i) => i.id)).toEqual([3, 1]);
        expect(filterItems(items, 'locked').map((i) => i.id)).toEqual([4, 2, 5]);
        expect(countEarned(items)).toBe(2);
    });

    it('groups by rarity, rarest first, leaving out empty groups', () => {
        const groups = groupByRarity(filterItems(items, 'earned'));
        expect(groups.map((g) => g.rarity)).toEqual(['Legendary', 'Rare']);
    });
});

describe('text', () => {
    // T-S14.5v (A233 item 21): the caller's own view, no argument (was view_user_achievements(<id>)).
    it('the own-titles view query and the mockup date', () => {
        expect(MY_ACHIEVEMENTS_QUERY).toBe('SELECT * FROM view_my_achievements');
        expect(formatEarnedDate(new Date(2026, 2, 14, 12).getTime())).toBe('Mar 14, 2026');
    });
});
