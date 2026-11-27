import type { MyLockedAccountRow } from '@bindings/types';

/*
 * Which of the viewer's game accounts are locked, and what the module refuses for each (S14.5w, A233 item 6; pure).
 * Read from `view_my_locked_accounts` (one row per lock: a lobby the account is selected in, or a tournament that is
 * neither Completed nor Cancelled). The view is built from the reducers' own lock helpers, so the page's marks and the
 * module's refusals cannot disagree (docs/roster/contract.md "Locked Accounts"). For the roster view now, the lobby
 * room's account selection later.
 *
 * What each lock refuses (the module's guards, `spacetimedb/src/reducers/roster/roster.ts`):
 * - a lobby lock: the character edits, copying from or into the account, deleting it, making it active, and, when it
 *   is the active account, making any other account active (switching away);
 * - a tournament lock: deleting it. The characters stay editable.
 * - Renaming is never refused by a lock.
 */

export type LobbyLock = {
    kind: 'lobby';
    lobbyId: number | undefined;
    joinCode: string | undefined;
};
export type TournamentLock = {
    kind: 'tournament';
    tournamentId: number | undefined;
    name: string | undefined;
};
export type AccountLock = LobbyLock | TournamentLock;

/** The locks of each locked account, by account id; an account with none is not in the map. */
export type AccountLocks = ReadonlyMap<number, readonly AccountLock[]>;

export const NO_LOCKS: AccountLocks = new Map();

const NONE: readonly AccountLock[] = [];

/** The rows grouped by account: lobby locks first, then tournaments by name; a repeated lock once. */
export function accountLocksFromRows(rows: readonly MyLockedAccountRow[]): AccountLocks {
    const byId = new Map<number, AccountLock[]>();
    const seen = new Set<string>();
    for (const row of rows) {
        const lobby = row.kind.tag === 'Lobby';
        const key = `${row.hsrAccountId}|${row.kind.tag}|${lobby ? row.lobbyId : row.tournamentId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const lock: AccountLock = lobby
            ? {
                  kind: 'lobby',
                  lobbyId: row.lobbyId ?? undefined,
                  joinCode: row.joinCode ?? undefined,
              }
            : {
                  kind: 'tournament',
                  tournamentId: row.tournamentId ?? undefined,
                  name: row.tournamentName ?? undefined,
              };
        const list = byId.get(row.hsrAccountId);
        if (list) list.push(lock);
        else byId.set(row.hsrAccountId, [lock]);
    }
    for (const list of byId.values()) list.sort(compareLocks);
    return byId;
}

function compareLocks(a: AccountLock, b: AccountLock): number {
    if (a.kind !== b.kind) return a.kind === 'lobby' ? -1 : 1;
    if (a.kind === 'tournament' && b.kind === 'tournament')
        return (
            (a.name ?? '').localeCompare(b.name ?? '') ||
            (a.tournamentId ?? 0) - (b.tournamentId ?? 0)
        );
    return 0;
}

/** Every lock of one account (none: an empty list). */
export function locksOf(locks: AccountLocks, accountId: number): readonly AccountLock[] {
    return locks.get(accountId) ?? NONE;
}

/** The lobby lock of one account, if any (the one-lobby rule allows one). */
export function lobbyLockOf(locks: AccountLocks, accountId: number): LobbyLock | undefined {
    return locksOf(locks, accountId).find((l): l is LobbyLock => l.kind === 'lobby');
}

/** What the module would refuse for one account, each with the lock that causes it; undefined: allowed. */
export type AccountRefusals = {
    /**
     * `set_active_hsr_account` on this account: its own lobby lock, or the active account's (switching away from it,
     * `accountId` then names the active one). Undefined for the active account itself (nothing to set).
     */
    setActive: { accountId: number; lock: LobbyLock } | undefined;
    /** `delete_hsr_account`: a lobby lock first, else a tournament lock. */
    remove: AccountLock | undefined;
    /** `migrate_roster` from or into this account. */
    copy: LobbyLock | undefined;
    /** `batch_upsert_characters` and `batch_remove_characters`. */
    edit: LobbyLock | undefined;
};

export function refusalsOf(
    locks: AccountLocks,
    account: { id: number; isActive: boolean },
    activeId: number | undefined,
): AccountRefusals {
    const own = lobbyLockOf(locks, account.id);
    const activeLock =
        activeId !== undefined && activeId !== account.id
            ? lobbyLockOf(locks, activeId)
            : undefined;
    return {
        setActive: account.isActive
            ? undefined
            : own
              ? { accountId: account.id, lock: own }
              : activeLock && activeId !== undefined
                ? { accountId: activeId, lock: activeLock }
                : undefined,
        remove: own ?? locksOf(locks, account.id).find((l) => l.kind === 'tournament'),
        copy: own,
        edit: own,
    };
}
