// Views: view_username_taken(username), the "is this name taken" check while typing: taken or free only, signed-in
// callers only.
// Decisions: A231 (item 5), A228 (items 2, 3: names are lowercase), A195 / A214 (a suspended caller reads nothing)
// Contracts: docs/auth/contract.md
// From S14.5u (T-task of the step). In-memory datastore only; nothing reaches maincloud.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { UsernameTakenRow } from '@bindings/types';
import type { tables as bindingTables } from '@bindings/index';
import { M, discordId, guest, newHarness, tx, type Actor, type Harness } from '../fixtures/harness';
import { admin, linked, verified } from '../fixtures/identity';
import { keysOf, makeGhost, view } from '../fixtures/views';

const ghost = makeGhost('s14-5u-ghost-', 39_000n);

const taken = (test: Harness, who: Actor | ReturnType<typeof ghost>, username: string) =>
    view<UsernameTakenRow>(test, 'view_username_taken', who as any, { username });

function world() {
    const test = newHarness();
    const erin = linked(test, 'erin-dev', discordId('pid-erin'), 'ErinX'); // stored as 'erinx'
    test.db.User.id.update({ ...test.db.User.id.find(erin.userId)!, avatarCharacterName: 'Kafka', displayedAchievementId: 3 });
    const neo = verified(test, 'neo');
    return { test, erin, neo };
}

describe('view_username_taken(username) (A231 item 5)', () => {
    it('a name another account holds: one row, the normalised name and taken, nothing of the holder', () => {
        const { test, erin, neo } = world();
        const rows = taken(test, neo, 'erinx');
        expect(rows).toEqual([{ username: 'erinx', taken: true }]);
        expect(keysOf(rows[0])).toEqual(['taken', 'username']);
        const wire = JSON.stringify(rows);
        expect(wire).not.toContain('ErinX'); // display name
        expect(wire).not.toContain('Kafka');
        expect(wire).not.toMatch(/userId|displayName|avatar|role|isGuest/);
        expect(erin.userId).toBeGreaterThan(0);
    });

    it('a free name: no row', () => {
        const { test, neo } = world();
        for (const username of ['nobody', 'erin', 'erinx_2', '', '   ']) {
            expect(taken(test, neo, username), JSON.stringify(username)).toEqual([]);
        }
    });

    it('case and padding are normalised the way the rule normalises (trimmed, lowercase)', () => {
        const { test, neo } = world();
        for (const username of ['ErinX', 'ERINX', ' erinx ', '\terinX']) {
            expect(taken(test, neo, username), JSON.stringify(username)).toEqual([{ username: 'erinx', taken: true }]);
        }
    });

    it('the caller\'s own current username is free for them, in any case; taken for anyone else', () => {
        const { test, erin, neo } = world();
        expect(taken(test, erin, 'erinx')).toEqual([]);
        expect(taken(test, erin, 'ERINX')).toEqual([]);
        expect(taken(test, neo, 'erinx')).toHaveLength(1);
        expect(taken(test, erin, 'neo')).toEqual([{ username: 'neo', taken: true }]);
    });

    it('a visitor (no account) gets nothing', () => {
        const { test } = world();
        expect(taken(test, ghost(), 'erinx')).toEqual([]);
    });

    it('a suspended caller gets nothing; after the lift the answer comes back', () => {
        const { test, neo } = world();
        tx(test, 'internal', (ctx) => M.server_suspend_user(ctx, { username: 'neo', reason: '' }));
        expect(taken(test, neo, 'erinx')).toEqual([]);
        tx(test, 'internal', (ctx) => M.server_lift_suspension(ctx, { username: 'neo' }));
        expect(taken(test, neo, 'erinx')).toHaveLength(1);
    });

    it('a guest is signed in and gets the answer', () => {
        const { test } = world();
        const g = guest(test, 'g1');
        expect(taken(test, g, 'erinx')).toEqual([{ username: 'erinx', taken: true }]);
        expect(taken(test, g, 'nobody')).toEqual([]);
    });

    it('a reserved name is the rule\'s business: free here unless an account holds it; the SYSTEM user is not revealed', () => {
        const { test, neo } = world();
        expect(taken(test, neo, 'admin')).toEqual([]);
        expect(taken(test, neo, 'system')).toEqual([]);
        expect(taken(test, neo, 'SYSTEM')).toEqual([]); // the query is lowercased; SYSTEM's name is upper case
        const legacy = verified(test, 'legacy');
        test.db.User.id.update({ ...test.db.User.id.find(legacy.userId)!, username: 'support' }); // a name from before the rule
        expect(taken(test, neo, 'support')).toEqual([{ username: 'support', taken: true }]);
    });

    it('a holder pending deletion still holds the name (the reducer refuses it too)', () => {
        const { test, neo } = world();
        const boss = admin(test, 'boss');
        tx(test, boss, (ctx) => M.admin_ban_user(ctx, { banTypeTag: 'DiscordId', providerId: discordId('pid-erin'), reason: 'abuse' }));
        expect(test.db.User.username.find('erinx')!.deletedAt).toBeDefined();
        expect(taken(test, neo, 'erinx')).toEqual([{ username: 'erinx', taken: true }]);
    });

    it('is registered on the module and in the bindings', () => {
        expect(typeof (M as any).view_username_taken).toBe('function');
        expectTypeOf<typeof bindingTables>().toHaveProperty('viewUsernameTaken');
    });
});
