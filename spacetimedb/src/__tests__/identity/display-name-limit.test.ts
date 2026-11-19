// Identity: a player's own display name change is limited to once per hour (UserDisplayNameRate).
// Decisions: A231 (item 2), A228 (item 8, the username's limit it mirrors), A122(1)
// Contracts: docs/auth/contract.md
// From S14.5u (T-task of the step). In-memory datastore only; nothing reaches maincloud.
import { describe, expect, it } from 'vitest';
import { DISPLAY_NAME_TOO_OFTEN_TEXT, USERNAME_TOO_OFTEN_TEXT } from '@shared/identity';
import {
    M, advance, discordId, guest, linkDiscord, newHarness, rejection, tx, type Actor, type Ctx, type Harness,
} from '../fixtures/harness';
import { admin, displayName, freshAuth, linked, verified } from '../fixtures/identity';
import { SUSPENDED_TEXT } from '@module/helpers/identity/suspension';
import { MAINTENANCE_TEXT } from '@module/helpers/identity/ensurePermissions';

const HOUR_MS = 60 * 60 * 1000;

const rename = (newDisplayName: string) => (ctx: any) => M.update_display_name(ctx, { newDisplayName });
const renameUsername = (newUsername: string) => (ctx: any) => M.update_username(ctx, { newUsername });
const rateRow = (test: Harness, who: Actor) => test.db.UserDisplayNameRate.userId.find(who.userId) ?? undefined;
const usernameRateRow = (test: Harness, who: Actor) => test.db.UserUsernameRate.userId.find(who.userId) ?? undefined;
const adminRename = (target: Actor, newDisplayName: string) => (ctx: any) => {
    const row = ctx.db.User.id.find(target.userId);
    return M.admin_update_user(ctx, { userId: target.userId, displayName: newDisplayName, username: row.username, roleTag: row.role.tag });
};

/** server_nuke_test_data reads ctx.env.STDB_TARGET; the harness has no module env, so the test database is simulated. */
function onTestDatabase(ctx: Ctx): Ctx {
    return new Proxy(ctx as object, {
        get(target, prop) {
            if (prop === 'env') return { STDB_TARGET: 'test' };
            const value = Reflect.get(target, prop, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    }) as Ctx;
}

describe('A231 item 2: one display name change per hour per account', () => {
    it('the first change passes and records the time; a second within the hour is refused; exactly one hour later it passes', () => {
        const test = newHarness();
        const neo = verified(test, 'neo');
        expect(rateRow(test, neo)).toBeUndefined();
        tx(test, neo, rename('Neo One'));
        expect(displayName(test, neo)).toBe('Neo One');
        const first = rateRow(test, neo)!;
        expect(first.lastChangeAt.microsSinceUnixEpoch).toBe(test.clock.now().microsSinceUnixEpoch);
        expect([first.createdById, first.lastModifiedById]).toEqual([neo.userId, neo.userId]);
        advance(test, HOUR_MS - 1);
        expect(rejection(test, neo, rename('Neo Two'))).toBe(DISPLAY_NAME_TOO_OFTEN_TEXT);
        expect(displayName(test, neo)).toBe('Neo One');
        advance(test, 1); // exactly one hour after the last change
        tx(test, neo, rename('Neo Two'));
        expect(displayName(test, neo)).toBe('Neo Two');
        const second = rateRow(test, neo)!;
        expect(second.lastChangeAt.microsSinceUnixEpoch).toBe(test.clock.now().microsSinceUnixEpoch);
        expect(second.createdDate.microsSinceUnixEpoch).toBe(first.createdDate.microsSinceUnixEpoch); // audit kept
    });

    it('the refusal names the wait in plain words', () => {
        expect(DISPLAY_NAME_TOO_OFTEN_TEXT).toBe('You can change your display name once per hour. Try again later.');
    });

    it('the unchanged name (after trimming) is a no-op: nothing written, nothing counted, never refused by the limit', () => {
        const test = newHarness();
        const neo = verified(test, 'neo');
        const before = test.db.User.id.find(neo.userId)!;
        tx(test, neo, rename(`  ${before.displayName} `));
        expect(rateRow(test, neo)).toBeUndefined();
        expect(test.db.User.id.find(neo.userId)!.lastModifiedDate.microsSinceUnixEpoch).toBe(before.lastModifiedDate.microsSinceUnixEpoch);
        tx(test, neo, rename('Neo One'));
        tx(test, neo, rename('Neo One')); // its own name again within the hour: not refused
        expect(rejection(test, neo, rename('Neo Two'))).toBe(DISPLAY_NAME_TOO_OFTEN_TEXT);
    });

    it('a change refused by the rule records nothing', () => {
        const test = newHarness();
        const neo = verified(test, 'neo');
        expect(rejection(test, neo, rename('   '))).toBe('Display name cannot be empty');
        expect(rejection(test, neo, rename('x'.repeat(33)))).toBe('Display name must be 32 characters or fewer');
        expect(rateRow(test, neo)).toBeUndefined();
        tx(test, neo, rename('Neo One'));
        expect(displayName(test, neo)).toBe('Neo One');
    });

    it('a guest may change their display name, under the same limit', () => {
        const test = newHarness();
        const g = guest(test, 'g1');
        tx(test, g, rename('Visitor'));
        expect(displayName(test, g)).toBe('Visitor');
        expect(rateRow(test, g)).toBeDefined();
        expect(rejection(test, g, rename('Visitor 2'))).toBe(DISPLAY_NAME_TOO_OFTEN_TEXT);
        advance(test, HOUR_MS);
        tx(test, g, rename('Visitor 2'));
        expect(displayName(test, g)).toBe('Visitor 2');
    });

    it('the limit is per account', () => {
        const test = newHarness();
        const neo = verified(test, 'neo');
        const trin = verified(test, 'trin');
        tx(test, neo, rename('Neo One'));
        tx(test, trin, rename('Trin One'));
        expect(displayName(test, trin)).toBe('Trin One');
    });

    it('independent of the username\'s limit, both ways', () => {
        const test = newHarness();
        const neo = verified(test, 'neo');
        tx(test, neo, renameUsername('neo_1'));
        tx(test, neo, rename('Neo One')); // a username change does not use the display name's
        expect(displayName(test, neo)).toBe('Neo One');
        expect(rejection(test, neo, renameUsername('neo_2'))).toBe(USERNAME_TOO_OFTEN_TEXT);
        const trin = verified(test, 'trin');
        tx(test, trin, rename('Trin One'));
        expect(usernameRateRow(test, trin)).toBeUndefined();
        tx(test, trin, renameUsername('trin_1')); // a display name change does not use the username's
        expect(rejection(test, trin, rename('Trin Two'))).toBe(DISPLAY_NAME_TOO_OFTEN_TEXT);
    });

    it('an Admin\'s rename neither checks nor uses the player\'s limit', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const neo = verified(test, 'neo');
        tx(test, neo, rename('Neo One'));
        const before = rateRow(test, neo)!;
        tx(test, boss, adminRename(neo, 'Fixed By Staff')); // within the player's hour: not refused
        tx(test, boss, adminRename(neo, 'Fixed Again'));
        expect(displayName(test, neo)).toBe('Fixed Again');
        expect(rateRow(test, neo)!.lastChangeAt.microsSinceUnixEpoch).toBe(before.lastChangeAt.microsSinceUnixEpoch);
        expect(rateRow(test, boss)).toBeUndefined();

        const trin = verified(test, 'trin');
        tx(test, boss, adminRename(trin, 'Staff Named'));
        expect(rateRow(test, trin)).toBeUndefined();
        tx(test, trin, rename('Trin Own')); // the player's own change right after is free
        expect(displayName(test, trin)).toBe('Trin Own');
    });

    it('a Discord sign-in that sets the display name does not count, and is not refused by it', () => {
        const test = newHarness();
        const g = guest(test, 'g1');
        linkDiscord(test, g, discordId('pid-g1'), 'NewHandle');
        expect(rateRow(test, g)).toBeUndefined();
        tx(test, g, rename('Chosen'));
        expect(displayName(test, g)).toBe('Chosen');

    });

    it('S14.5u fix pass: a guest\'s first sign-in that replaces the display name drops the guest\'s window; the new member renames at once', () => {
        const test = newHarness();
        const h = guest(test, 'g2');
        tx(test, h, rename('Guest Chosen'));
        expect(rateRow(test, h)).toBeDefined();
        linkDiscord(test, h, discordId('pid-g2'), 'LinkedHandle'); // within the hour
        expect(displayName(test, h)).toBe('LinkedHandle');
        expect(rateRow(test, h)).toBeUndefined();
        tx(test, h, rename('Own Again'));
        expect(displayName(test, h)).toBe('Own Again');
        expect(rejection(test, h, rename('Own Twice'))).toBe(DISPLAY_NAME_TOO_OFTEN_TEXT);
    });

    it('S14.5u fix pass: a sign-in that leaves the guest\'s chosen display name as it is keeps the window', () => {
        const test = newHarness();
        const h = guest(test, 'g3');
        tx(test, h, rename('SameHandle'));
        const before = rateRow(test, h)!;
        linkDiscord(test, h, discordId('pid-g3'), 'SameHandle');
        expect(displayName(test, h)).toBe('SameHandle');
        expect(rateRow(test, h)!.lastChangeAt.microsSinceUnixEpoch).toBe(before.lastChangeAt.microsSinceUnixEpoch);
        expect(rejection(test, h, rename('Other'))).toBe(DISPLAY_NAME_TOO_OFTEN_TEXT);
    });

    it('S14.5u fix pass: a returning linked user\'s window is untouched when a guest signs in to that account', () => {
        const test = newHarness();
        const providerId = discordId('pid-neo');
        const neo = linked(test, 'neo', providerId, 'Neo');
        tx(test, neo, rename('Neo One'));
        const before = rateRow(test, neo)!;
        const g = guest(test, 'neo-other-device');
        tx(test, g, rename('Visitor'));
        const guestId = g.userId;
        linkDiscord(test, g, providerId, 'Neo'); // re-points the device to neo's account; the guest account goes
        expect(test.db.UserIdentity.identity.find(g.identity)!.userId).toBe(neo.userId);
        expect(test.db.UserDisplayNameRate.userId.find(guestId) ?? undefined).toBeUndefined();
        const after = rateRow(test, neo)!;
        expect(after.lastChangeAt.microsSinceUnixEpoch).toBe(before.lastChangeAt.microsSinceUnixEpoch);
        expect(after.lastModifiedDate.microsSinceUnixEpoch).toBe(before.lastModifiedDate.microsSinceUnixEpoch);
        expect(displayName(test, neo)).toBe('Neo One');
        expect(rejection(test, g, rename('Neo Two'))).toBe(DISPLAY_NAME_TOO_OFTEN_TEXT); // still within neo's hour
    });

    it('the window row goes with the account', () => {
        const test = newHarness();
        const neo = verified(test, 'neo');
        tx(test, neo, rename('Neo One'));
        expect(rateRow(test, neo)).toBeDefined();
        tx(test, neo, (ctx) => M.delete_my_account(ctx, {}));
        expect(rateRow(test, neo)).toBeUndefined();
    });

    it('the window row of a guest goes with the guest account', () => {
        const test = newHarness();
        const g = guest(test, 'g1');
        tx(test, g, rename('Visitor'));
        tx(test, g, (ctx) => M.delete_my_account(ctx, {}));
        expect(rateRow(test, g)).toBeUndefined();
    });

    it('server_nuke_test_data clears every window row', () => {
        const test = newHarness();
        const neo = verified(test, 'neo');
        tx(test, neo, rename('Neo One'));
        tx(test, 'internal', (ctx) => M.server_nuke_test_data(onTestDatabase(ctx), { confirmation: 'NUKE_TEST_DATA' }));
        expect([...test.db.UserDisplayNameRate.iter()]).toEqual([]);
    });
});

describe('S14.5u fix pass: update_display_name resolves the caller before the no-op and the rule', () => {
    const INVALID = '   ';

    it('a suspended caller gets the suspension text for an invalid and for an unchanged name', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const neo = verified(test, 'neo');
        const current = displayName(test, neo);
        tx(test, boss, (ctx) => M.admin_suspend_user(ctx, { userId: neo.userId, reason: '' }));
        expect(rejection(test, neo, rename(INVALID))).toBe(SUSPENDED_TEXT);
        expect(rejection(test, neo, rename(current))).toBe(SUSPENDED_TEXT);
        expect(rateRow(test, neo)).toBeUndefined();
    });

    it('a caller during maintenance gets the maintenance text for an invalid and for an unchanged name', () => {
        const test = newHarness();
        const boss = admin(test, 'boss');
        const neo = verified(test, 'neo');
        const current = displayName(test, neo);
        tx(test, boss, (ctx) => M.admin_update_abuse_config(ctx, { maintenanceMode: true } as any));
        expect(rejection(test, neo, rename(INVALID))).toBe(MAINTENANCE_TEXT);
        expect(rejection(test, neo, rename(current))).toBe(MAINTENANCE_TEXT);
        expect(rateRow(test, neo)).toBeUndefined();
    });

    it('an unmapped caller gets "User not found" for an invalid name and for any other name', () => {
        const test = newHarness();
        const usersBefore = [...test.db.User.iter()].length;
        const fresh = freshAuth(test, 'never-logged-in');
        const stranger: Actor = { sub: 'never-logged-in', auth: fresh.auth, identity: fresh.identity, userId: -1 };
        expect(rejection(test, stranger, rename(INVALID))).toBe('User not found — login first');
        expect(rejection(test, stranger, rename(''))).toBe('User not found — login first');
        expect(rejection(test, stranger, rename('Some Name'))).toBe('User not found — login first');
        expect([...test.db.User.iter()]).toHaveLength(usersBefore);
        expect([...test.db.UserDisplayNameRate.iter()]).toEqual([]);
    });
});
