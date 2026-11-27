// Admin: another Admin's role is changed only by the server, never from the app.
// Decisions: A216 (user ruling 2026-11-17), A215 (the server acts as SYSTEM)
// Contracts: docs/admin/contract.md
// From suspension-s1 (fix pass, item 10).
//
// T-suspension-s1: admin_update_user refuses a role change whose target is another Admin; an Admin's own role change
// and every non-role edit of an Admin stay as before; server_set_role still changes an Admin's role (not SYSTEM's).
// mod_promote_to_host / mod_demote_from_host already refuse any target that is not User / TournamentHost. T-S14.5w
// fix pass (review-v L1): server_set_role refuses an account pending deletion. Everything runs in the in-memory
// datastore; nothing reaches maincloud.
import { describe, expect, it } from 'vitest';
import { ROLE_PENDING_DELETION_TEXT } from '@module/helpers/identity/adminProtection';
import { ADMIN_PROMOTION_SERVER_ONLY_TEXT, ADMIN_ROLE_SERVER_ONLY_TEXT } from '@module/reducers/admin/admin';
import { M, guest, newHarness, rejection, snap, tx, type Actor, type Harness } from '../fixtures/harness';
import { admin, fireDeletionJob, host, jobsFor, moderator, providerOf, verified } from '../fixtures/identity';

const userOf = (test: Harness, a: Actor) => test.db.User.id.find(a.userId)!;
const update = (userId: number, displayName: string, username: string, roleTag: string) =>
    (ctx: any) => M.admin_update_user(ctx, { userId, displayName, username, roleTag });

describe('A216: an Admin cannot change another Admin\'s role from the app', () => {
    it('demoting another Admin (to each lower role) is refused; the row is unchanged', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const other = admin(test, 'other');
        const before = userOf(test, other);
        for (const role of ['Moderator', 'TournamentHost', 'User']) {
            expect(rejection(test, boss, update(other.userId, before.displayName, before.username, role)), role)
                .toBe(ADMIN_ROLE_SERVER_ONLY_TEXT);
        }
        expect(userOf(test, other).role.tag).toBe('Admin');
        expect(userOf(test, other).lastModifiedDate).toEqual(before.lastModifiedDate);
    });

    it('a non-role edit of another Admin still works (role sent unchanged)', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const other = admin(test, 'other');
        const u = userOf(test, other);
        tx(test, boss, update(other.userId, 'Renamed Admin', u.username, 'Admin'));
        expect(userOf(test, other).displayName).toBe('Renamed Admin');
        expect(userOf(test, other).role.tag).toBe('Admin');
    });

    it('an Admin may still change their own role', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const u = userOf(test, boss);
        tx(test, boss, update(boss.userId, u.displayName, u.username, 'Moderator'));
        expect(userOf(test, boss).role.tag).toBe('Moderator');
    });

    // T-S14.5v (A233 item 25): promoting to Admin is server only, so this case no longer promotes to Admin from the app
    // (it did before); the promotion goes through server_set_role, and the promoted Admin is protected as before.
    it('an Admin still promotes and demotes non-Admins below Admin; a server-promoted Admin is protected', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const mod = moderator(test, 'mod');
        const user = verified(test, 'usr');
        const m = userOf(test, mod);
        const v = userOf(test, user);
        tx(test, boss, update(mod.userId, m.displayName, m.username, 'User'));
        tx(test, boss, update(user.userId, v.displayName, v.username, 'Moderator'));
        expect(userOf(test, mod).role.tag).toBe('User');
        expect(userOf(test, user).role.tag).toBe('Moderator');
        tx(test, 'internal', (ctx) => M.server_set_role(ctx, { username: v.username, roleTag: 'Admin' }));
        expect(userOf(test, user).role.tag).toBe('Admin');
        // the freshly promoted Admin is now protected as well
        expect(rejection(test, boss, update(user.userId, v.displayName, v.username, 'User'))).toBe(ADMIN_ROLE_SERVER_ONLY_TEXT);
    });

    it('server_set_role demotes an Admin other than SYSTEM; SYSTEM stays refused', () => {
        const test = newHarness();
        const other = admin(test, 'other');
        const username = userOf(test, other).username;
        tx(test, 'internal', (ctx) => M.server_set_role(ctx, { username, roleTag: 'User' }));
        expect(userOf(test, other).role.tag).toBe('User');
        expect(rejection(test, 'internal', (ctx) => M.server_set_role(ctx, { username: 'SYSTEM', roleTag: 'User' })))
            .toBe('The SYSTEM user cannot be changed.');
    });
});

// T-S14.5v (A233 item 25): promotion to Admin is server only.
describe('A233 item 25: nobody is made an Admin from the app; the server does it', () => {
    it('admin_update_user refuses the Admin role for a User, a TournamentHost, a Moderator and a guest; the row is unchanged', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const targets = [verified(test, 'plain'), host(test, 'thost'), moderator(test, 'amod'), guest(test, 'aguest')];
        for (const target of targets) {
            const before = userOf(test, target);
            expect(rejection(test, boss, update(target.userId, before.displayName, before.username, 'Admin')), target.sub)
                .toBe(ADMIN_PROMOTION_SERVER_ONLY_TEXT);
            expect(userOf(test, target), target.sub).toEqual(before);
        }
    });

    it('an Admin who stepped down cannot take the Admin role back from the app; the server can give it', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const u = userOf(test, boss);
        tx(test, boss, update(boss.userId, u.displayName, u.username, 'Moderator'));
        expect(rejection(test, boss, update(boss.userId, u.displayName, u.username, 'Admin'))).toMatch(/Requires Admin privileges/);
        tx(test, 'internal', (ctx) => M.server_set_role(ctx, { username: u.username, roleTag: 'Admin' }));
        expect(userOf(test, boss).role.tag).toBe('Admin');
    });

    it('an Admin keeps setting Moderator, TournamentHost and User on a non-Admin, and keeps editing an Admin\'s other fields', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const other = admin(test, 'other');
        const target = verified(test, 'climber');
        for (const role of ['Moderator', 'TournamentHost', 'User', 'Moderator']) {
            const t = userOf(test, target);
            tx(test, boss, update(target.userId, t.displayName, t.username, role));
            expect(userOf(test, target).role.tag).toBe(role);
        }
        const o = userOf(test, other);
        tx(test, boss, update(other.userId, 'Still An Admin', o.username, 'Admin'));
        expect(userOf(test, other)).toMatchObject({ displayName: 'Still An Admin', role: { tag: 'Admin' } });
    });

    // T-S14.5w fix pass (review-v L1): the server's one path to the Admin role refuses an account pending deletion, so
    // the deletion job that follows never removes a freshly promoted Admin.
    it.each([
        ['an admin deletion', (test: Harness, boss: Actor, target: Actor) =>
            tx(test, boss, (ctx) => M.admin_delete_row(ctx, { tableName: 'User', primaryKeyJson: String(target.userId) }))],
        ['a ban', (test: Harness, boss: Actor, target: Actor) => {
            // Read before the transaction: the test's own table reads do not run inside a reducer's.
            const providerId = providerOf(test, target)!;
            tx(test, boss, (ctx) => M.admin_ban_user(ctx, { banTypeTag: 'DiscordId', providerId, reason: 'abuse' }));
        }],
    ] as const)('server_set_role refuses an account pending deletion after %s, by name and by id; nothing is written and the job still deletes it', (_case, pend) => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const target = moderator(test, 'doomed');
        pend(test, boss, target);
        const before = snap(userOf(test, target));
        expect(userOf(test, target).deletedAt).toBeDefined();
        for (const ref of [userOf(test, target).username, `id:${target.userId}`]) {
            for (const roleTag of ['Admin', 'Moderator', 'User']) {
                expect(rejection(test, 'internal', (ctx) => M.server_set_role(ctx, { username: ref, roleTag })), `${ref} ${roleTag}`)
                    .toBe(ROLE_PENDING_DELETION_TEXT);
            }
        }
        expect(snap(userOf(test, target))).toBe(before);
        expect(jobsFor(test, target.userId)).toHaveLength(1);
        fireDeletionJob(test, target.userId);
        expect(test.db.User.id.find(target.userId)).toBeFalsy();
    });

    it('an account not pending deletion is still promoted by the server; SYSTEM keeps its own refusal first', () => {
        const test = newHarness();
        const target = verified(test, 'fine');
        tx(test, 'internal', (ctx) => M.server_set_role(ctx, { username: `id:${target.userId}`, roleTag: 'Admin' }));
        expect(userOf(test, target).role.tag).toBe('Admin');
        expect(rejection(test, 'internal', (ctx) => M.server_set_role(ctx, { username: 'SYSTEM', roleTag: 'Admin' })))
            .toBe('The SYSTEM user cannot be changed.');
    });

    it('the tournament host path is no side door: mod_promote_to_host sets TournamentHost only, and only from User', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const mod = moderator(test, 'hmod');
        const target = verified(test, 'hopeful');
        tx(test, mod, (ctx) => M.mod_promote_to_host(ctx, { userId: target.userId }));
        expect(userOf(test, target).role.tag).toBe('TournamentHost');
        expect(rejection(test, mod, (ctx) => M.mod_promote_to_host(ctx, { userId: target.userId }))).toMatch(/Can only promote users with the "User" role/);
        expect(rejection(test, boss, (ctx) => M.mod_promote_to_host(ctx, { userId: mod.userId }))).toMatch(/Can only promote users with the "User" role/);
        expect(userOf(test, mod).role.tag).toBe('Moderator');
    });
});
