// Roster: view_my_locked_accounts tells the page exactly which game account the module refuses to change, and why.
// Decisions: A233 item 6 (user ruling 2026-11-26), D-24 / D-25 (the deletion locks), D-G-01 (the lobby guards), A142,
//   A228 item 5, A68 (away and abandoned memberships)
// Contracts: docs/roster/contract.md
// From S14.5v.
//
// T-S14.5v (A233 item 6): the view is built from the helpers the reducers call (accountLobbyLocks,
// activeTournamentLocks), and these tests pin the agreement from the outside: in each scenario the view is read, then
// every roster and account reducer is run (each in a fresh copy of the same world) against every one of the player's
// accounts. A reducer the view's rows say is refused must be refused with a lock text; one they do not cover must be
// accepted. Which kind refuses what: a Lobby row refuses the character edits, copying from or into the account,
// deleting it, making it active, and, on the active account, making any other account active; a Tournament row refuses
// deleting it and the staff UID correction. Everything runs in the in-memory datastore; nothing reaches maincloud.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { MyLockedAccountRow } from '@bindings/types';
import { DEFAULT_LOBBY_ARGS, M, ONE_V_ONE, guest, newHarness, rejection, setupLobby, tx, type Actor, type Harness } from '../fixtures/harness';
import { admin, host, moderator, verified } from '../fixtures/identity';
import { account, createAccount, roster, seedCharacters } from '../fixtures/roster';
import { openTournament, register } from '../fixtures/tournaments';
import { keysOf, profileGhost, view } from '../fixtures/views';

// ─── The world ───────────────────────────────────────────────────────────────

type Scenario = 'waiting' | 'left the waiting lobby' | 'tournament cancelled' | 'away mid-match' | 'abandoned the match';
const SCENARIOS: Scenario[] = ['waiting', 'left the waiting lobby', 'tournament cancelled', 'away mid-match', 'abandoned the match'];

interface World {
    test: Harness;
    p: Actor;
    mod: Actor;
    boss: Actor;
    ids: { A: number; B: number; C: number };
    lobbyId: number;
    tournamentId: number;
}

/**
 * The player `lockp` with three game accounts, each owning acheron at E0: B (created first, registered for an open
 * tournament with B only), A (made active, then auto-selected by joining a lobby as a Blue player) and C (free). Then
 * the scenario's steps. Deterministic: every build of a scenario gives the same ids and the same state.
 */
function build(scenario: Scenario): World {
    const test = newHarness();
    seedCharacters(test, ['acheron', 'kafka']);
    const p = verified(test, 'lockp');
    const B = createAccount(test, p, '800000001', 'Bee');
    const A = createAccount(test, p, '800000002', 'Ay');
    const C = createAccount(test, p, '800000003', 'Cee');
    for (const id of [A, B, C]) {
        tx(test, p, (ctx) => M.batch_upsert_characters(ctx, { hsrAccountId: id, charactersJson: roster(['acheron']) }));
    }
    const org = host(test, 'lockorg');
    const tournamentId = openTournament(test, org);
    register(test, p, tournamentId, { hsrAccountIds: [B] });
    tx(test, p, (ctx) => M.set_active_hsr_account(ctx, { hsrAccountId: A }));
    const midMatch = scenario === 'away mid-match' || scenario === 'abandoned the match';
    const s = midMatch
        ? setupLobby(test, { actors: { b1: p }, seats: ONE_V_ONE })
        : setupLobby(test, { actors: { b1: p }, seats: [['b1', 'BluePlayer']], noStart: true });
    if (scenario === 'left the waiting lobby' || midMatch) tx(test, p, (ctx) => M.leave_lobby(ctx, { lobbyId: s.lobbyId }));
    if (scenario === 'abandoned the match') {
        tx(test, p, (ctx) => M.create_lobby(ctx, { ...DEFAULT_LOBBY_ARGS, abandonCurrentMatch: true } as any));
    }
    if (scenario === 'tournament cancelled') tx(test, org, (ctx) => M.cancel_tournament(ctx, { tournamentId }));
    return { test, p, mod: moderator(test, 'lockmod'), boss: admin(test, 'lockboss'), ids: { A, B, C }, lobbyId: s.lobbyId, tournamentId };
}

/** The documented columns of a row (the egress list). */
const COLS = ['hsrAccountId', 'kind', 'lobbyId', 'joinCode', 'tournamentId', 'tournamentName'] as const;

const lockedRows = (w: World, who: Actor = w.p) => view<MyLockedAccountRow>(w.test, 'view_my_locked_accounts', who);

/** The lock kinds the view reports, per account id. */
function locksOf(rows: MyLockedAccountRow[]) {
    const has = (id: number, kind: 'Lobby' | 'Tournament') => rows.some((r) => r.hsrAccountId === id && r.kind.tag === kind);
    return { lobby: (id: number) => has(id, 'Lobby'), tournament: (id: number) => has(id, 'Tournament') };
}

/** The refusal texts of the locks (the owner's lobby guard and deletion texts, the staff lobby text, the tournament texts). */
const LOCK_TEXT = /Leave the lobby first\.$|until the player's membership in that lobby ends or the lobby closes\.$|locked in an active tournament\./;

// ─── The reducers, and which locks refuse them ───────────────────────────────

type Locks = ReturnType<typeof locksOf>;
interface Check {
    name: string;
    /** Refused, by the view's rows? `activeId`: the player's active account in this world. */
    refused: (l: Locks, id: number, activeId: number) => boolean;
    run: (w: World, id: number) => [Actor, (ctx: any) => unknown];
}

const CHECKS: Check[] = [
    {
        name: 'batch_upsert_characters',
        refused: (l, id) => l.lobby(id),
        run: (w, id) => [w.p, (ctx) => M.batch_upsert_characters(ctx, { hsrAccountId: id, charactersJson: roster([['kafka', 2]]) })],
    },
    {
        name: 'batch_remove_characters',
        refused: (l, id) => l.lobby(id),
        run: (w, id) => [w.p, (ctx) => M.batch_remove_characters(ctx, { hsrAccountId: id, characterNamesJson: '["acheron"]' })],
    },
    {
        name: 'delete_hsr_account',
        refused: (l, id) => l.lobby(id) || l.tournament(id),
        run: (w, id) => [w.p, (ctx) => M.delete_hsr_account(ctx, { hsrAccountId: id })],
    },
    {
        name: 'set_active_hsr_account',
        refused: (l, id, activeId) => id !== activeId && (l.lobby(id) || l.lobby(activeId)),
        run: (w, id) => [w.p, (ctx) => M.set_active_hsr_account(ctx, { hsrAccountId: id })],
    },
    {
        name: 'update_hsr_account (the name: never locked)',
        refused: () => false,
        run: (w, id) => [w.p, (ctx) => M.update_hsr_account(ctx, { hsrAccountId: id, displayLabel: 'Renamed', isRosterPublic: false, isRatingPublic: false })],
    },
    {
        name: 'admin_batch_upsert_characters (Admin)',
        refused: (l, id) => l.lobby(id),
        run: (w, id) => [w.boss, (ctx) => M.admin_batch_upsert_characters(ctx, { hsrAccountId: id, charactersJson: roster([['kafka', 1]]) })],
    },
    {
        name: 'admin_batch_remove_characters (Admin)',
        refused: (l, id) => l.lobby(id),
        run: (w, id) => [w.boss, (ctx) => M.admin_batch_remove_characters(ctx, { hsrAccountId: id, characterNamesJson: '["acheron"]' })],
    },
    {
        name: 'admin_delete_hsr_account (Admin)',
        refused: (l, id) => l.lobby(id) || l.tournament(id),
        run: (w, id) => [w.boss, (ctx) => M.admin_delete_hsr_account(ctx, { hsrAccountId: id })],
    },
    {
        name: 'mod_update_hsr_account_uid (Moderator)',
        refused: (l, id) => l.lobby(id) || l.tournament(id),
        run: (w, id) => [w.mod, (ctx) => M.mod_update_hsr_account_uid(ctx, { hsrAccountId: id, uid: '600000099' })],
    },
];

/**
 * Runs one reducer call and checks it against the prediction. A predicted refusal runs in `probe` (a refused call rolls
 * back, so the world stays as built; a call accepted by mistake fails the test anyway); a predicted acceptance runs in a
 * fresh build of the scenario, since it writes.
 */
function expectOutcome(probe: World, scenario: Scenario, label: string, predicted: boolean, call: (w: World) => [Actor, (ctx: any) => unknown]) {
    if (predicted) {
        const [who, body] = call(probe);
        expect(rejection(probe.test, who, body), `${scenario}: ${label} should be refused by a lock`).toMatch(LOCK_TEXT);
    } else {
        const w = build(scenario);
        const [who, body] = call(w);
        expect(() => tx(w.test, who, body), `${scenario}: ${label} should be accepted`).not.toThrow();
    }
}

const activeOf = (w: World) => [...w.test.db.HsrAccount.user_id.filter(w.p.userId)].find((a) => a.isActive)!.id;
const accountName = (w: World, id: number) => (Object.entries(w.ids).find(([, v]) => v === id) ?? ['?'])[0];

// ════════════════════════════════════════════════════════════════════════════
// What the view says in each scenario
// ════════════════════════════════════════════════════════════════════════════

describe('view_my_locked_accounts: the rows (S14.5v, A233 item 6)', () => {
    it('waiting: one Lobby row for A (lobby id and join code) and one Tournament row for B (id and name); none for C', () => {
        const w = build('waiting');
        const lobby = w.test.db.Lobby.id.find(w.lobbyId)!;
        const tournament = w.test.db.Tournament.id.find(w.tournamentId)!;
        const rows = lockedRows(w);
        expect(rows).toHaveLength(2);
        expect(rows).toContainEqual({
            hsrAccountId: w.ids.A, kind: { tag: 'Lobby' }, lobbyId: w.lobbyId, joinCode: lobby.joinCode,
            tournamentId: undefined, tournamentName: undefined,
        });
        expect(rows).toContainEqual({
            hsrAccountId: w.ids.B, kind: { tag: 'Tournament' }, lobbyId: undefined, joinCode: undefined,
            tournamentId: w.tournamentId, tournamentName: tournament.name,
        });
        expect(lobby.joinCode.length).toBeGreaterThan(0);
        for (const r of rows) expect(keysOf(r)).toEqual([...COLS].sort());
    });

    it('left the waiting lobby: the Lobby row goes with the selection; the Tournament row stays', () => {
        const rows = lockedRows(build('left the waiting lobby'));
        expect(rows.map((r) => r.kind.tag)).toEqual(['Tournament']);
    });

    it('tournament cancelled: the Tournament row goes; the Lobby row stays', () => {
        const w = build('tournament cancelled');
        expect(lockedRows(w).map((r) => [r.hsrAccountId, r.kind.tag])).toEqual([[w.ids.A, 'Lobby']]);
    });

    it('away mid-match (A68(2)): the Lobby row stays; abandoned (A68(4)): no row names that lobby any more', () => {
        const away = build('away mid-match');
        expect(lockedRows(away).filter((r) => r.kind.tag === 'Lobby').map((r) => [r.hsrAccountId, r.lobbyId])).toEqual([[away.ids.A, away.lobbyId]]);
        const gone = build('abandoned the match');
        expect(lockedRows(gone).some((r) => r.lobbyId === gone.lobbyId)).toBe(false);
    });

    it('only the caller\'s own accounts: another player, a guest, an unmapped identity and Staff read none of p\'s rows; a suspended p reads none', () => {
        const w = build('waiting');
        const q = verified(w.test, 'lockq');
        const qId = createAccount(w.test, q, '900000001');
        const org2 = host(w.test, 'lockorg2');
        const t2 = openTournament(w.test, org2);
        register(w.test, q, t2, { hsrAccountIds: [qId] });
        expect(lockedRows(w, q).map((r) => [r.hsrAccountId, r.kind.tag])).toEqual([[qId, 'Tournament']]);
        const pIds = Object.values(w.ids);
        for (const who of [q, guest(w.test, 'lockguest'), w.mod, w.boss]) {
            expect(lockedRows(w, who).some((r) => pIds.includes(r.hsrAccountId)), who.sub).toBe(false);
        }
        expect(view(w.test, 'view_my_locked_accounts', profileGhost())).toEqual([]);
        tx(w.test, 'internal', (ctx) => M.server_suspend_user(ctx, { username: `id:${w.p.userId}`, reason: '' }));
        expect(lockedRows(w)).toEqual([]);
    });

    it('egress: the row type carries exactly the documented columns (no userId, no audit columns)', () => {
        expectTypeOf<keyof MyLockedAccountRow>().toEqualTypeOf<(typeof COLS)[number]>();
    });
});

// ════════════════════════════════════════════════════════════════════════════
// The view and the reducers agree
// ════════════════════════════════════════════════════════════════════════════

describe('view_my_locked_accounts agrees with every roster and account reducer (S14.5v, A233 item 6)', () => {
    for (const scenario of SCENARIOS) {
        for (const check of CHECKS) {
            it(`${scenario}: ${check.name} is refused exactly for the accounts the view's rows cover`, () => {
                const probe = build(scenario);
                const locks = locksOf(lockedRows(probe));
                const activeId = activeOf(probe);
                const ids = Object.values(probe.ids);
                for (const id of ids) {
                    const predicted = check.refused(locks, id, activeId);
                    expectOutcome(probe, scenario, `${check.name} on ${accountName(probe, id)}`, predicted, (w) => check.run(w, id));
                }
            });
        }

        it(`${scenario}: migrate_roster is refused exactly when the view has a Lobby row for its source or its target`, () => {
            const probe = build(scenario);
            const locks = locksOf(lockedRows(probe));
            const ids = Object.values(probe.ids);
            for (const source of ids) {
                for (const target of ids) {
                    if (source === target) continue;
                    const predicted = locks.lobby(source) || locks.lobby(target);
                    const label = `migrate_roster ${accountName(probe, source)} into ${accountName(probe, target)}`;
                    expectOutcome(probe, scenario, label, predicted, (w) => [w.p, (ctx) =>
                        M.migrate_roster(ctx, { sourceAccountId: source, targetAccountId: target, mode: 'copy' })]);
                }
            }
        });
    }

    it('non-vacuous: in the waiting scenario some checks are refused and some accepted, for each kind of lock', () => {
        const w = build('waiting');
        const locks = locksOf(lockedRows(w));
        expect([locks.lobby(w.ids.A), locks.tournament(w.ids.B), locks.lobby(w.ids.C), locks.tournament(w.ids.C)]).toEqual([true, true, false, false]);
        // a Lobby row on the active account refuses switching to a free account; B's Tournament row does not refuse edits
        expect(rejection(w.test, w.p, (ctx) => M.set_active_hsr_account(ctx, { hsrAccountId: w.ids.C }))).toMatch(LOCK_TEXT);
        tx(w.test, w.p, (ctx) => M.batch_upsert_characters(ctx, { hsrAccountId: w.ids.B, charactersJson: roster([['kafka', 3]]) }));
        expect(account(w.test, w.ids.B)).toBeDefined();
    });
});
