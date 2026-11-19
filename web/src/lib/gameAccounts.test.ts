import type { AccountRatingConfig, MyRosterAccountRow } from '@bindings/types';
import { describe, expect, it } from 'vitest';
import {
    activeAccount,
    copyOutcome,
    defaultAccountName,
    GAME_ACCOUNT_TEXT,
    type GameAccount,
    gameAccountNameError,
    gameAccountsFromRows,
    ownedCount,
    ownsUid,
    ratingWeights,
    regionLabel,
    regionOfUid,
    uidError,
} from './gameAccounts';

/* T-S14.5b1: the game account helpers the roster view reads (pure). */

const row = (over: Partial<MyRosterAccountRow>): MyRosterAccountRow => ({
    accountId: 1,
    uid: '612345678',
    region: 'America',
    displayLabel: 'Main',
    isActive: false,
    isRosterPublic: false,
    isRatingPublic: true,
    isDuplicateUid: false,
    accountRating: 300,
    characterName: undefined,
    eidolonLevel: undefined,
    ...over,
});

const account = (id: number, characters: Record<string, number>): GameAccount => ({
    id,
    label: `A${id}`,
    uid: '612345678',
    region: 'America',
    isActive: false,
    isRosterPublic: false,
    isRatingPublic: false,
    isDuplicateUid: false,
    rating: 0,
    characters: new Map(Object.entries(characters)),
});

describe('gameAccountsFromRows', () => {
    it('groups the flat rows into accounts with their characters; an account with none has an empty map', () => {
        const accounts = gameAccountsFromRows([
            row({ accountId: 2, displayLabel: 'Alt', characterName: 'kafka', eidolonLevel: 2 }),
            row({ accountId: 2, displayLabel: 'Alt', characterName: 'seele', eidolonLevel: 0 }),
            row({
                accountId: 7,
                displayLabel: 'Main',
                isActive: true,
                isDuplicateUid: true,
                accountRating: 512,
            }),
        ]);
        expect(accounts.map((a) => a.id)).toEqual([2, 7]);
        const [alt, main] = accounts as [GameAccount, GameAccount];
        expect([...alt.characters]).toEqual([
            ['kafka', 2],
            ['seele', 0],
        ]);
        expect(ownedCount(alt)).toBe(2);
        expect(main).toMatchObject({
            label: 'Main',
            isActive: true,
            isDuplicateUid: true,
            rating: 512,
            isRatingPublic: true,
        });
        expect(ownedCount(main)).toBe(0);
    });

    it('orders by name, then id (never by id alone)', () => {
        const accounts = gameAccountsFromRows([
            row({ accountId: 1, displayLabel: 'zeta' }),
            row({ accountId: 9, displayLabel: 'Alpha' }),
            row({ accountId: 3, displayLabel: 'alpha' }),
        ]);
        expect(accounts.map((a) => a.id)).toEqual([3, 9, 1]);
    });

    it('no rows, no accounts', () => {
        expect(gameAccountsFromRows([])).toEqual([]);
    });
});

describe('activeAccount', () => {
    it('the active one, or none', () => {
        expect(activeAccount([row({})])).toBeUndefined();
        expect(
            activeAccount([row({}), row({ accountId: 4, isActive: true, accountRating: 9 })]),
        ).toEqual({
            id: 4,
            label: 'Main',
            uid: '612345678',
            region: 'America',
            rating: 9,
        });
    });
});

describe('copyOutcome', () => {
    it('counts adds, changes and keeps for a copy onto the target', () => {
        const source = account(1, { kafka: 2, seele: 0, bronya: 6 });
        const target = account(2, { kafka: 0, bronya: 6, himeko: 1, welt: 0 });
        // kafka changes; seele is added; bronya is the same; himeko and welt are not on the source.
        expect(copyOutcome(source, target)).toEqual({ adds: 1, changes: 1, keeps: 3 });
    });

    it('an empty source changes nothing', () => {
        expect(copyOutcome(account(1, {}), account(2, { kafka: 1 }))).toEqual({
            adds: 0,
            changes: 0,
            keeps: 1,
        });
    });
});

describe('the module rules mirrored', () => {
    it('a name is trimmed and at most 32 characters; blank only on creation', () => {
        expect(gameAccountNameError('  Main  ')).toBeNull();
        expect(gameAccountNameError('x'.repeat(32))).toBeNull();
        expect(gameAccountNameError(` ${'x'.repeat(32)} `)).toBeNull();
        expect(gameAccountNameError('x'.repeat(33))).toBe(
            'Display label cannot exceed 32 characters',
        );
        expect(gameAccountNameError('   ')).toBe('Display label cannot be empty');
        expect(gameAccountNameError('   ', { allowBlank: true })).toBeNull();
    });

    it('a UID is nine digits starting 6 to 9, with the module texts', () => {
        expect(uidError('612345678')).toBeNull();
        expect(uidError('912345678')).toBeNull();
        expect(uidError('61234567')).toBe('UID must be exactly 9 digits');
        expect(uidError(' 612345678')).toBe('UID must be exactly 9 digits');
        expect(uidError('61234567a')).toBe('UID must be exactly 9 digits');
        expect(uidError('512345678')).toBe('Invalid UID: first digit must be 6, 7, 8, or 9');
        expect(GAME_ACCOUNT_TEXT.tooMany).toBe('Maximum 5 HSR accounts per user');
    });

    it('the region follows the first digit', () => {
        expect(regionOfUid('612345678')).toBe('America');
        expect(regionOfUid('712345678')).toBe('Europe');
        expect(regionOfUid('812345678')).toBe('Asia');
        expect(regionOfUid('912345678')).toBe('TW_HK_MO');
        expect(regionOfUid('512345678')).toBeUndefined();
    });
});

describe('ratingWeights', () => {
    it('the weights only when known and adding up to one', () => {
        const config = { verticalWeight: 0.4, horizontalWeight: 0.6 } as AccountRatingConfig;
        expect(ratingWeights(config)).toEqual({ depth: ' (40%)', breadth: ' (60%)' });
        expect(ratingWeights(undefined)).toEqual({ depth: '', breadth: '' });
        expect(ratingWeights({ ...config, horizontalWeight: 0.9 })).toEqual({
            depth: '',
            breadth: '',
        });
    });
});

/* T-S14.5b2: the helpers the accounts panel added. */
describe('regionLabel, ownsUid, defaultAccountName', () => {
    it('a stored region as shown; an unknown one as stored', () => {
        expect(regionLabel('TW_HK_MO')).toBe('TW / HK / MO');
        expect(regionLabel('Asia')).toBe('Asia');
        expect(regionLabel('Mars')).toBe('Mars');
    });

    it('whether one of the person’s accounts holds a UID', () => {
        const accounts = gameAccountsFromRows([row({ accountId: 1, uid: '712345678' })]);
        expect(ownsUid(accounts, '712345678')).toBe(true);
        expect(ownsUid(accounts, '812345678')).toBe(false);
        expect(ownsUid([], '712345678')).toBe(false);
    });

    it('the module’s name for a blank one: "Account N" with N one past the count', () => {
        expect(defaultAccountName(0)).toBe('Account 1');
        expect(defaultAccountName(3)).toBe('Account 4');
    });
});
