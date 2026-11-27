// Roster: one player never gets the same UID on two of their game accounts; across players it stays allowed and flagged.
// Decisions: A233 item 12 (user ruling 2026-11-26), A226 item 4 (the staff UID correction)
// Contracts: docs/roster/contract.md
// From S14.5v.
//
// T-S14.5v (A233 item 12): create_hsr_account refuses a UID another of the caller's accounts holds, with the first
// sentence of the roster page's own text; admin_create_hsr_account and mod_update_hsr_account_uid refuse the same case
// for the target player. A UID held by another player is still accepted and flagged (isDuplicateUid). Rows that already
// break the rule are left alone. Everything runs in the in-memory datastore; nothing reaches maincloud.
import { describe, expect, it } from 'vitest';
import { OWN_DUPLICATE_UID_TEXT, PLAYER_DUPLICATE_UID_TEXT } from '@module/helpers/roster/rosterHelpers';
import { M, newHarness, rejection, snap, tx, type Actor, type Harness } from '../fixtures/harness';
import { admin, moderator, verified } from '../fixtures/identity';
import { account, accountsOf, createAccount, insertHsrAccount } from '../fixtures/roster';

const create = (uid: string) => (ctx: any) => M.create_hsr_account(ctx, { uid, displayLabel: '' });
const editUid = (hsrAccountId: number, uid: string) => (ctx: any) => M.mod_update_hsr_account_uid(ctx, { hsrAccountId, uid });
const uidsOf = (test: Harness, who: Actor) => accountsOf(test, who.userId).map((a) => a.uid).sort();

describe('A233 item 12: create_hsr_account refuses a UID the caller already has', () => {
    it('the second account with the same UID is refused with the page\'s sentence; nothing is written', () => {
        const test = newHarness();
        const p = verified(test, 'dup-p');
        createAccount(test, p, '800000001');
        const before = snap(accountsOf(test, p.userId));
        expect(rejection(test, p, create('800000001'))).toBe(OWN_DUPLICATE_UID_TEXT);
        expect(snap(accountsOf(test, p.userId))).toBe(before);
        expect(OWN_DUPLICATE_UID_TEXT).toBe('You already have a game account with this UID.');
    });

    it('a different UID is accepted; after the holder is deleted the UID is free again for the same player', () => {
        const test = newHarness();
        const p = verified(test, 'dup-p');
        const first = createAccount(test, p, '800000001');
        createAccount(test, p, '800000002');
        tx(test, p, (ctx) => M.delete_hsr_account(ctx, { hsrAccountId: first }));
        createAccount(test, p, '800000001');
        expect(uidsOf(test, p)).toEqual(['800000001', '800000002']);
    });

    it('another player\'s UID stays allowed and both holders are flagged (unchanged)', () => {
        const test = newHarness();
        const p = verified(test, 'dup-p');
        const q = verified(test, 'dup-q');
        const mine = createAccount(test, p, '800000001');
        const theirs = createAccount(test, q, '800000001');
        expect([account(test, mine)!.isDuplicateUid, account(test, theirs)!.isDuplicateUid]).toEqual([true, true]);
    });

    it('existing rows that already break the rule are left alone; a further copy is still refused', () => {
        const test = newHarness();
        const p = verified(test, 'dup-p');
        insertHsrAccount(test, p.userId, '800000001'); // written directly, as before the rule
        insertHsrAccount(test, p.userId, '800000001');
        expect(rejection(test, p, create('800000001'))).toBe(OWN_DUPLICATE_UID_TEXT);
        expect(uidsOf(test, p)).toEqual(['800000001', '800000001']);
    });
});

describe('A233 item 12: the staff tools refuse the same case for the target player', () => {
    it('admin_create_hsr_account refuses a UID the target already has; another player\'s UID is accepted', () => {
        const test = newHarness();
        const boss = admin(test, 'dup-boss');
        const p = verified(test, 'dup-p');
        const q = verified(test, 'dup-q');
        createAccount(test, p, '800000001');
        expect(rejection(test, boss, (ctx) => M.admin_create_hsr_account(ctx, { targetUserId: p.userId, uid: '800000001', displayLabel: '' })))
            .toBe(PLAYER_DUPLICATE_UID_TEXT);
        tx(test, boss, (ctx) => M.admin_create_hsr_account(ctx, { targetUserId: q.userId, uid: '800000001', displayLabel: '' }));
        expect(uidsOf(test, p)).toEqual(['800000001']);
        expect(uidsOf(test, q)).toEqual(['800000001']);
    });

    it('mod_update_hsr_account_uid refuses a UID another account of the same player holds; nothing changes', () => {
        const test = newHarness();
        const mod = moderator(test, 'dup-mod');
        const p = verified(test, 'dup-p');
        createAccount(test, p, '800000001');
        const second = createAccount(test, p, '700000002');
        const before = snap(accountsOf(test, p.userId));
        expect(rejection(test, mod, editUid(second, '800000001'))).toBe(PLAYER_DUPLICATE_UID_TEXT);
        expect(snap(accountsOf(test, p.userId))).toBe(before);
    });

    it('mod_update_hsr_account_uid: the account\'s own UID stays a no-op, another player\'s UID is accepted and flagged', () => {
        const test = newHarness();
        const mod = moderator(test, 'dup-mod');
        const p = verified(test, 'dup-p');
        const q = verified(test, 'dup-q');
        const mine = createAccount(test, p, '800000001');
        const theirs = createAccount(test, q, '700000009');
        tx(test, mod, editUid(mine, '800000001'));
        expect(account(test, mine)!.lastModifiedById).toBe(p.userId);
        tx(test, mod, editUid(mine, '700000009'));
        expect([account(test, mine)!.isDuplicateUid, account(test, theirs)!.isDuplicateUid]).toEqual([true, true]);
    });
});
