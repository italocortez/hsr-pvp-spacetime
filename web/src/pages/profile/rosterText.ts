import { GAME_ACCOUNT_MAX } from '@/lib/gameAccounts';

/*
 * Every user-facing text of the profile's roster view (S14.5b2: the game accounts panel), in one place; the wording
 * table in docs/frontend/pages.md ("Profile: roster, game accounts (S14.5b2)") says where each comes from. The
 * module's refusals are shown as the module sends them (`lib/reducerError.ts`); the ones the page checks before sending
 * are the module's own sentences, in `lib/gameAccounts.ts` (`GAME_ACCOUNT_TEXT`).
 */

const plural = (n: number, one: string, many: string) =>
    `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const ROSTER_TEXT = {
    // States
    loading: 'Loading your game accounts…',
    loadFailed: 'Your game accounts could not be loaded. Reload the page to try again.',
    guestTitle: 'Game accounts need a linked Discord',
    guestText:
        'Guests cannot add game accounts. Link Discord to add yours, track your characters and get an account rating.',
    linkDiscord: 'Link Discord',
    emptyTitle: 'Add your first game account',
    emptyText:
        'Add the Honkai: Star Rail account you play on with its UID. Your characters and your account rating live there, and your first account becomes your active one.',
    emptyAction: 'Add game account',

    // Chips
    accountsLegend: 'Your game accounts',
    newAccount: 'New account',
    limitReached: `You have ${GAME_ACCOUNT_MAX} game accounts, the most allowed. Delete one to add another.`,
    owned: (n: number) => plural(n, 'character', 'characters'),

    // Lobby notice (A231 item 13; interim wording of the S14.5b2 fix pass, S2: true whether or not an account is
    // selected there, until the view can say which account is locked)
    lobbyNotice: (code: string) =>
        `You are in lobby ${code}. While you are in it, a game account selected in that lobby can’t be made active or switched away from, deleted, or copied to or from.`,
    goToLobby: 'Go to lobby',

    // The shown account
    accountSection: (name: string) => `Game account ${name}`,
    nameLabel: 'Account name',
    editName: 'Edit account name',
    uidLabel: 'HSR UID',
    uidFixed: 'Fixed once added. A moderator can correct a UID.',
    regionLabel: 'Region',
    regionHint: 'from UID',
    ratingLabel: 'Account rating',
    ownedCount: (n: number) => `${plural(n, 'character', 'characters')} owned`,
    activeMark: 'Active account',
    setActive: 'Set as active',
    settingActive: 'Setting…',
    activeSet: (name: string) => `${name} is now your active account.`,
    // A231 item 14
    duplicateUid:
        'Another account uses this UID too. If this UID is yours, a moderator can sort it out.',
    copyFrom: 'Copy roster from…',
    deleteAccount: 'Delete account',
    confirmDelete: 'Confirm delete?',
    deleted: (name: string) => `${name} was deleted.`,
    // An open delete or copy dialog whose account left the list meanwhile (S14.5b2 fix S4): it closes, nothing sent.
    dialogGone: (name: string) =>
        `${name} is no longer among your game accounts, so the dialog was closed. Nothing was changed.`,
    gridTitle: 'Characters',
    gridPlaceholder: 'The character list for this account comes in the next step.',

    // Create dialog (A226 R4)
    createTitle: 'New game account',
    createNameLabel: 'Account name',
    createNameHint: (fallback: string) => `Optional. Left empty, it is called “${fallback}”.`,
    createUidLabel: 'HSR UID',
    createUidHint: 'Nine digits, from your in-game profile.',
    createRegion: (region: string) => `Region: ${region}`,
    createFixed:
        'The UID cannot be changed after you add the account. A moderator can correct a UID.',
    ownDuplicate: 'You already have a game account with this UID. Pick it from the list above.',
    create: 'Add account',
    creating: 'Adding…',
    created: (name: string) => `${name} was added.`,
    cancel: 'Cancel',
    close: 'Close',

    // Copy dialog (A231 item 15: copy only)
    copyTitle: 'Copy a roster',
    copySourceLabel: 'Copy from',
    copyInto: (name: string) => `Into ${name}`,
    copyRule:
        'Every character on the account you copy from is added here at its eidolon. Characters this account has that the other does not stay as they are.',
    copyOutcome: (adds: number, changes: number, keeps: number) =>
        `Adds ${adds}, changes ${changes}, keeps ${keeps}.`,
    copyEmpty: (name: string) => `${name} has no characters: there is nothing to copy.`,
    copyConfirm: 'Copy roster',
    copying: 'Copying…',
    copied: (source: string, target: string) => `Copied ${source}’s roster into ${target}.`,

    // Delete dialog
    deleteTitle: 'Delete this game account?',
    deleteBody: (name: string, uid: string, n: number) =>
        `${name} (UID ${uid}) and its ${plural(n, 'character', 'characters')} are deleted, with its account rating.`,
    deleteActive: 'It is your active account: your oldest remaining account becomes active.',
    deleteFinal: 'This cannot be undone.',
    deleteConfirm: 'Delete account',
    deleting: 'Deleting…',
    keep: 'Keep account',

    // Reducer failures (the profile's sentences)
    callTexts: {
        notConnected: 'Not connected to the server. Nothing was changed.',
        failed: 'The connection dropped. The result is unknown: reload and check.',
    },
} as const;
