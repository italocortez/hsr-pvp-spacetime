import type { MyLockedAccountRow } from '@bindings/types';
import { describe, expect, it } from 'vitest';
import { accountLocksFromRows, lobbyLockOf, locksOf, NO_LOCKS, refusalsOf } from './accountLocks';

/*
 * T-S14.5w (A233 item 6): the locked accounts model. `view_my_locked_accounts` rows grouped per account, and what the
 * module's guards refuse for each (docs/roster/contract.md "What Each Lock Refuses").
 */

const lobby = (hsrAccountId: number, lobbyId = 9, joinCode = 'K7QX2') =>
    ({
        hsrAccountId,
        kind: { tag: 'Lobby' },
        lobbyId,
        joinCode,
        tournamentId: undefined,
        tournamentName: undefined,
    }) as MyLockedAccountRow;
const tournament = (hsrAccountId: number, tournamentId: number, name: string) =>
    ({
        hsrAccountId,
        kind: { tag: 'Tournament' },
        lobbyId: undefined,
        joinCode: undefined,
        tournamentId,
        tournamentName: name,
    }) as MyLockedAccountRow;

describe('accountLocksFromRows', () => {
    it('groups per account, lobby first then tournaments by name; a repeated lock once', () => {
        const locks = accountLocksFromRows([
            tournament(1, 5, 'Winter Open'),
            lobby(1),
            tournament(1, 4, 'Spring Cup'),
            lobby(1),
            tournament(2, 4, 'Spring Cup'),
        ]);
        expect(locksOf(locks, 1)).toEqual([
            { kind: 'lobby', lobbyId: 9, joinCode: 'K7QX2' },
            { kind: 'tournament', tournamentId: 4, name: 'Spring Cup' },
            { kind: 'tournament', tournamentId: 5, name: 'Winter Open' },
        ]);
        expect(locksOf(locks, 2)).toHaveLength(1);
        expect(locksOf(locks, 3)).toEqual([]);
        expect(lobbyLockOf(locks, 1)?.joinCode).toBe('K7QX2');
        expect(lobbyLockOf(locks, 2)).toBeUndefined();
        expect(accountLocksFromRows([]).size).toBe(0);
    });

    it('a lobby row whose lobby is gone keeps the lock with no code', () => {
        const row = { ...lobby(1), joinCode: undefined } as MyLockedAccountRow;
        expect(lobbyLockOf(accountLocksFromRows([row]), 1)).toEqual({
            kind: 'lobby',
            lobbyId: 9,
            joinCode: undefined,
        });
    });
});

describe('refusalsOf (the module’s guards)', () => {
    const locks = accountLocksFromRows([lobby(1), tournament(2, 4, 'Spring Cup')]);

    it('the lobby-locked active account: delete, copy and edits refused; nothing to set active', () => {
        const r = refusalsOf(locks, { id: 1, isActive: true }, 1);
        expect(r.setActive).toBeUndefined();
        expect(r.remove?.kind).toBe('lobby');
        expect(r.copy?.joinCode).toBe('K7QX2');
        expect(r.edit?.joinCode).toBe('K7QX2');
    });

    it('another account while the active one is in a lobby: only switching to it is refused', () => {
        const r = refusalsOf(locks, { id: 3, isActive: false }, 1);
        expect(r.setActive).toEqual({ accountId: 1, lock: lobbyLockOf(locks, 1) });
        expect(r.remove).toBeUndefined();
        expect(r.copy).toBeUndefined();
        expect(r.edit).toBeUndefined();
    });

    it('a tournament lock refuses the deletion only (and the active account’s lobby still holds the switch)', () => {
        const r = refusalsOf(locks, { id: 2, isActive: false }, 1);
        expect(r.remove).toEqual({ kind: 'tournament', tournamentId: 4, name: 'Spring Cup' });
        expect(r.copy).toBeUndefined();
        expect(r.edit).toBeUndefined();
        expect(r.setActive?.accountId).toBe(1);
        const free = refusalsOf(locks, { id: 2, isActive: false }, 3);
        expect(free.setActive).toBeUndefined();
    });

    it('an account selected in a lobby that is not the active one: making it active is refused for its own lock', () => {
        const own = accountLocksFromRows([lobby(4)]);
        expect(refusalsOf(own, { id: 4, isActive: false }, 1).setActive?.accountId).toBe(4);
    });

    it('no locks: nothing refused', () => {
        expect(refusalsOf(NO_LOCKS, { id: 1, isActive: false }, 2)).toEqual({
            setActive: undefined,
            remove: undefined,
            copy: undefined,
            edit: undefined,
        });
    });
});
