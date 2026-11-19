import type {
    AccountRatingConfig,
    MyMmrRatingRow,
    MyPlayerStatRow,
    MyRosterAccountRow,
    Season,
} from '@bindings/types';
import { describe, expect, it } from 'vitest';
import {
    achievementQuery,
    activeAccount,
    activeSeasonId,
    avatarQuery,
    displayNameRuleError,
    formatCount,
    mmrSummary,
    ratingWeights,
    regionLabel,
    statTotals,
} from './profileModel';
import { PROFILE_TEXT } from './profileText';

/* T-S14.5a: the profile page's pure parts. */

const mmr = (tag: string, seasonId: number, rating: number) =>
    ({
        gameMode: { tag },
        seasonId,
        rating,
        matchesPlayed: 1,
        wins: 0,
    }) as unknown as MyMmrRatingRow;

describe('queries', () => {
    it('reads one character row by its key, a quote doubled', () => {
        expect(avatarQuery('kafka')).toBe(
            `SELECT * FROM "hsr_character" WHERE "hsr_character"."name" = 'kafka'`,
        );
        expect(avatarQuery("o'neil")).toContain(`= 'o''neil'`);
    });

    it('reads one achievement by id (a whole number)', () => {
        expect(achievementQuery(3)).toBe(
            `SELECT * FROM "achievement" WHERE "achievement"."id" = 3`,
        );
        expect(achievementQuery(3.7)).toContain('= 3');
    });
});

describe('display name rule (the module’s checkDisplayName)', () => {
    it.each([
        ['', PROFILE_TEXT.displayNameEmpty],
        ['   ', PROFILE_TEXT.displayNameEmpty],
        ['x'.repeat(33), PROFILE_TEXT.displayNameTooLong],
        [`  ${'x'.repeat(32)}  `, null],
        ['Kafka', null],
    ])('%j gives %j', (raw, expected) => {
        expect(displayNameRuleError(raw)).toBe(expected);
    });
});

describe('season and MMR', () => {
    it('the active season, else 0 (pre-season)', () => {
        expect(activeSeasonId([{ id: 4, isActive: true } as Season])).toBe(4);
        expect(activeSeasonId([{ id: 4, isActive: false } as Season])).toBe(0);
        expect(activeSeasonId([])).toBe(0);
    });

    it('takes the season rows, the starting rating for a mode not played, Global as the rounded mean', () => {
        const rows = [
            mmr('MemoryOfChaos', 1, 1100),
            mmr('ApocalypticShadow', 1, 1001),
            mmr('MemoryOfChaos', 2, 9999),
        ];
        expect(mmrSummary(rows, 1, 1000)).toEqual({ moc: 1100, as: 1001, aa: 1000, global: 1034 });
    });

    it('leaves a mode and Global unknown while the starting rating is unknown', () => {
        expect(mmrSummary([mmr('MemoryOfChaos', 0, 1200)], 0, undefined)).toEqual({
            moc: 1200,
            as: undefined,
            aa: undefined,
            global: undefined,
        });
    });

    it('sums the season’s matches, wins and spectated matches over every format', () => {
        const row = (seasonId: number, played: number, wins: number, spectated: number) =>
            ({
                seasonId,
                matchesPlayed: played,
                wins,
                losses: played - wins,
                matchesSpectated: spectated,
            }) as MyPlayerStatRow;
        expect(statTotals([row(1, 5, 3, 1), row(1, 2, 1, 4), row(2, 9, 9, 9)], 1)).toEqual({
            played: 7,
            wins: 4,
            spectated: 5,
        });
    });
});

describe('game accounts and rating', () => {
    const base: Omit<MyRosterAccountRow, 'isActive'> = {
        accountId: 9,
        uid: '612345678',
        region: 'TW_HK_MO',
        displayLabel: 'Main',
        isRosterPublic: false,
        isRatingPublic: false,
        isDuplicateUid: false,
        accountRating: 412,
        characterName: 'kafka',
        eidolonLevel: 0,
    };

    it('finds the active account among the flat rows', () => {
        expect(activeAccount([{ ...base, isActive: false }])).toBeUndefined();
        expect(
            activeAccount([
                { ...base, accountId: 1, isActive: false },
                { ...base, isActive: true },
            ]),
        ).toEqual({ id: 9, label: 'Main', uid: '612345678', region: 'TW_HK_MO', rating: 412 });
    });

    it('labels the stored regions', () => {
        expect(regionLabel('TW_HK_MO')).toBe('TW / HK / MO');
        expect(regionLabel('America')).toBe('America');
        expect(regionLabel('Mars')).toBe('Mars');
    });

    it('shows the weights only when they are known and add up to one', () => {
        const config = { verticalWeight: 0.4, horizontalWeight: 0.6 } as AccountRatingConfig;
        expect(ratingWeights(config)).toEqual({ depth: ' (40%)', breadth: ' (60%)' });
        expect(ratingWeights(undefined)).toEqual({ depth: '', breadth: '' });
        expect(ratingWeights({ ...config, horizontalWeight: 0.9 })).toEqual({
            depth: '',
            breadth: '',
        });
    });

    it('formats counts with separators, unknown as a dash', () => {
        expect(formatCount(1204)).toBe('1,204');
        expect(formatCount(undefined)).toBe('—');
    });
});
