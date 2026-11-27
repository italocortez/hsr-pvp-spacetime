// Admin: banning or deleting an Admin is server only; the app paths refuse an Admin (and SYSTEM).
// Decisions: A233 item 26 (user ruling 2026-11-26), A215 and A216 (the same line for suspension and roles)
// Contracts: docs/admin/contract.md
// From S14.5v.
//
// T-S14.5v (A233 item 26): admin_ban_user refuses a provider id linked to an Admin, admin_delete_row('User') refuses an
// Admin, admin_delete_row('UserIdentity') refuses the deletion of a guest Admin's last identity (which deletes the user),
// and delete_my_account refuses an Admin, the caller's own account and SYSTEM through a server identity included. A
// non-Admin target is treated as before; server_delete_user still deletes an Admin. Everything runs in the in-memory
// datastore; nothing reaches maincloud.
import { describe, expect, it } from 'vitest';
import { ADMIN_BAN_FROM_APP_TEXT, ADMIN_DELETE_FROM_APP_TEXT } from '@module/helpers/identity/adminProtection';
import { M, guest, newHarness, rejection, snap, tx, type Actor, type Harness } from '../fixtures/harness';
import { addSecondIdentity, admin, jobsFor, moderator, providerOf, setUserRole, verified } from '../fixtures/identity';

const userOf = (test: Harness, a: Actor | number) => test.db.User.id.find(typeof a === 'number' ? a : a.userId) ?? undefined;
const ban = (providerId: string) => (ctx: any) => M.admin_ban_user(ctx, { banTypeTag: 'DiscordId', providerId, reason: 'abuse' });
const deleteUserRow = (userId: number) => (ctx: any) => M.admin_delete_row(ctx, { tableName: 'User', primaryKeyJson: String(userId) });
const bans = (test: Harness) => [...test.db.BanRecord.iter()];

describe('A233 item 26: an Admin cannot be banned from the app', () => {
    it('admin_ban_user refuses the provider id of another Admin: no ban record, the Admin is not soft-deleted', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const other = admin(test, 'other');
        const before = snap(userOf(test, other), bans(test));
        expect(rejection(test, boss, ban(providerOf(test, other)!))).toBe(ADMIN_BAN_FROM_APP_TEXT);
        expect(snap(userOf(test, other), bans(test))).toBe(before);
        expect(jobsFor(test, other.userId)).toEqual([]);
    });

    it('admin_ban_user refuses the Admin\'s own provider id too', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        expect(rejection(test, boss, ban(providerOf(test, boss)!))).toBe(ADMIN_BAN_FROM_APP_TEXT);
        expect(bans(test)).toEqual([]);
    });

    it('a Moderator, a User and an unlinked provider id are banned as before', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const mod = moderator(test, 'bmod');
        const user = verified(test, 'buser');
        tx(test, boss, ban(providerOf(test, mod)!));
        tx(test, boss, ban(providerOf(test, user)!));
        tx(test, boss, ban('123456789012345678'));
        expect(bans(test)).toHaveLength(3);
        for (const a of [mod, user]) {
            expect(userOf(test, a)!.deletedAt, a.sub).toBeDefined();
            expect(jobsFor(test, a.userId), a.sub).toHaveLength(1);
        }
    });
});

describe('A233 item 26: an Admin cannot be deleted from the app', () => {
    it('admin_delete_row(\'User\') refuses another Admin; SYSTEM keeps its own refusal; nothing is written', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const other = admin(test, 'other');
        const before = snap(userOf(test, other));
        expect(rejection(test, boss, deleteUserRow(other.userId))).toBe(ADMIN_DELETE_FROM_APP_TEXT);
        expect(snap(userOf(test, other))).toBe(before);
        expect(jobsFor(test, other.userId)).toEqual([]);
        const systemId = test.db.User.username.find('SYSTEM')!.id;
        expect(rejection(test, boss, deleteUserRow(systemId))).toBe('The SYSTEM user cannot be deleted.');
    });

    it('admin_delete_row(\'User\') still deletes a Moderator (soft-delete, the job scheduled)', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const mod = moderator(test, 'dmod');
        tx(test, boss, deleteUserRow(mod.userId));
        expect(userOf(test, mod)!.deletedAt).toBeDefined();
        expect(jobsFor(test, mod.userId)).toHaveLength(1);
    });

    it('delete_my_account refuses an Admin\'s own account; a Moderator still deletes theirs', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const mod = moderator(test, 'selfmod');
        expect(rejection(test, boss, (ctx) => M.delete_my_account(ctx, {}))).toBe(ADMIN_DELETE_FROM_APP_TEXT);
        expect(userOf(test, boss)).toBeDefined();
        tx(test, mod, (ctx) => M.delete_my_account(ctx, {}));
        expect(userOf(test, mod)).toBeUndefined();
    });

    it('delete_my_account through a server identity (mapped to SYSTEM) is refused: SYSTEM is not deleted', () => {
        const test = newHarness();
        expect(rejection(test, 'internal', (ctx) => M.delete_my_account(ctx, {}))).toBe(ADMIN_DELETE_FROM_APP_TEXT);
        expect(test.db.User.username.find('SYSTEM')).toBeTruthy();
    });

    it('admin_delete_row(\'UserIdentity\') refuses the last identity of a guest Admin (it would delete the user); a second identity goes', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const g = guest(test, 'gadmin');
        setUserRole(test, g.userId, 'Admin'); // only the server can do this (server_set_role)
        const extra = addSecondIdentity(test, g.userId, 'gadmin-2');
        const removeIdentity = (identity: any) => (ctx: any) =>
            M.admin_delete_row(ctx, { tableName: 'UserIdentity', primaryKeyJson: identity.toHexString() });
        tx(test, boss, removeIdentity(extra.identity)); // the user keeps one identity: not a deletion
        expect(rejection(test, boss, removeIdentity(g.identity))).toBe(ADMIN_DELETE_FROM_APP_TEXT);
        expect(userOf(test, g)).toBeDefined();
        expect(test.db.UserIdentity.identity.find(g.identity)).toBeTruthy();
    });

    it('the server keeps the power: server_delete_user deletes an Admin', () => {
        const test = newHarness();
        const other = admin(test, 'other');
        const username = userOf(test, other)!.username;
        tx(test, 'internal', (ctx) => M.server_delete_user(ctx, { username }));
        expect(userOf(test, other)).toBeUndefined();
    });
});
