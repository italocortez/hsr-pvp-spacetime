import { GAME_ACCOUNT_MAX, GAME_ACCOUNT_NAME_MAX, GAME_ACCOUNT_TEXT } from '@/lib/gameAccounts';

/*
 * Every user-facing text of the profile's roster view (S14.5b2: the game accounts panel; S14.5b3: the character grid),
 * in one place; the wording tables in docs/frontend/pages.md ("Profile: roster, game accounts (S14.5b2)", "Profile:
 * roster, character grid (S14.5b3)") say where each comes from. The save line's words are the shared
 * `SaveStateLine`'s; the card's and the stepper's are their components'. The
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
    // selected there). S14.5w: only the fallback, while `view_my_locked_accounts` has not answered (not published yet,
    // or its subscription failed); once it answers, the locked account itself is marked.
    lobbyNotice: (code: string) =>
        `You are in lobby ${code}. While you are in it, a game account selected in that lobby can’t be made active or switched away from, deleted, or copied to or from.`,
    goToLobby: 'Go to lobby',

    // S14.5w (A233 item 6): the locked account's marks (`view_my_locked_accounts`), on the shared `LockNote`
    lockLobby: (code: string | undefined) => (code ? `In lobby ${code}` : 'In a lobby'),
    lockLobbyDetail:
        'While you are in it, this account can’t be made active, deleted or copied to or from, and its characters can’t be changed.',
    // Fix pass (review L3): the same lock on the active account, which is already active: what is held back there is
    // switching to another account.
    lockLobbyDetailActive:
        'While you are in it, you can’t switch your active account away from this one, this account can’t be deleted or copied to or from, and its characters can’t be changed.',
    lockTournament: (name: string | undefined) =>
        name ? `Registered in tournament ${name}` : 'Registered in a tournament',
    lockTournamentDetail:
        'Until the tournament ends or is cancelled, this account can’t be deleted.',
    goToTournaments: 'Tournaments',
    // Another account is the active one and its lobby holds it: this one can't be made active.
    lockActiveElsewhere: (name: string, code: string | undefined) =>
        `Your active account, ${name}, is ${code ? `in lobby ${code}` : 'in a lobby'}: the active account can’t change until you leave it.`,
    // The grid's line while the shown account is in a lobby.
    lockGrid: (code: string | undefined) =>
        `${code ? `In lobby ${code}` : 'In a lobby'}: the characters can’t be changed until you leave it.`,
    // A press on an action the lock holds back (shown under the actions, read out).
    lockedLobbyPress: (code: string | undefined) =>
        `This account is ${code ? `in lobby ${code}` : 'in a lobby'}. Leave the lobby first.`,
    lockedActivePress: (name: string, code: string | undefined) =>
        `${name} is ${code ? `in lobby ${code}` : 'in a lobby'}. Leave the lobby first.`,
    lockedTournamentPress: (name: string | undefined) =>
        `This account is registered in ${name ? `tournament ${name}` : 'a tournament'}. It can be deleted once the tournament ends or is cancelled.`,

    // The shown account
    accountSection: (name: string) => `Game account ${name}`,
    nameLabel: 'Account name',
    // S14.5w (A233 item 9): the always-open field's line
    nameHint: `Up to ${GAME_ACCOUNT_NAME_MAX} characters. Saved when you press Enter or leave the field.`,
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
    // S14.5w (A233 item 13): out of the shown account into one the person picks
    copyTo: 'Copy roster to…',
    deleteAccount: 'Delete account',
    deleted: (name: string) => `${name} was deleted.`,
    // An open delete or copy dialog whose account left the list meanwhile (S14.5b2 fix S4): it closes, nothing sent.
    dialogGone: (name: string) =>
        `${name} is no longer among your game accounts, so the dialog was closed. Nothing was changed.`,
    ratingPending: 'updating after your changes are saved',

    // The character grid (S14.5b3)
    gridTitle: 'Characters',
    filtersLabel: 'Character filters',
    searchLabel: 'Search characters',
    searchPlaceholder: 'Search by name or alias…',
    ownedFilter: 'Ownership',
    ownedAll: 'All',
    ownedOwned: 'Owned',
    ownedNot: 'Not owned',
    gridCount: (owned: number, total: number, shown: number) =>
        `${owned.toLocaleString('en-US')} / ${total.toLocaleString('en-US')} owned · ${shown.toLocaleString('en-US')} shown`,
    gridListLabel: (name: string) => `Characters of ${name}`,
    addAllShown: (n: number) => `Add all shown (${n.toLocaleString('en-US')})`,
    removeAllShown: (n: number) => `Remove all shown (${n.toLocaleString('en-US')})`,
    addAllNone: 'Every character shown is owned already.',
    removeAllNone: 'No character shown is owned.',
    addedMany: (n: number, name: string) =>
        `Added ${plural(n, 'character', 'characters')} to ${name} at E0.`,
    removedMany: (n: number, name: string) =>
        `Removed ${plural(n, 'character', 'characters')} from ${name}.`,
    // S14.5b3 fix S2: a card kept in the list after a click that took it out of the Owned / Not owned view
    keptAdded: 'Added',
    keptRemoved: 'Removed',
    // S14.5b3 fix (review low 8): a stepper press, read out once by the grid
    eidolonSaid: (name: string, level: number) => `${name} E${level}`,
    noMatch: 'No characters match the current filters.',
    clearFilters: 'Clear filters',
    charactersLoading: 'Loading characters…',
    charactersFailed: 'The characters could not be loaded.',
    retry: 'Retry',

    // "Remove all shown" (A231 item 11: removal asks first)
    removeAllTitle: (n: number) => `Remove ${plural(n, 'character', 'characters')}?`,
    removeAllBody: (n: number, name: string) =>
        `The ${plural(n, 'character', 'characters')} shown ${n === 1 ? 'is' : 'are'} removed from ${name}, with ${n === 1 ? 'its eidolon' : 'their eidolons'}.`,
    removeAllSaved: 'The change is saved like any other: within a few seconds.',
    removeAllConfirm: 'Remove',
    removeAllKeep: 'Keep them',

    // Create dialog (A226 R4)
    createTitle: 'New game account',
    createNameLabel: 'Account name',
    createNameHint: (fallback: string) => `Optional. Left empty, it is called “${fallback}”.`,
    createUidLabel: 'HSR UID',
    createUidHint: 'Nine digits, from your in-game profile.',
    createRegion: (region: string) => `Region: ${region}`,
    createFixed:
        'The UID cannot be changed after you add the account. A moderator can correct a UID.',
    // A233 item 12: the page's check before sending starts with the module's own refusal of the same case.
    ownDuplicate: `${GAME_ACCOUNT_TEXT.ownDuplicate} Pick it from the list above.`,
    create: 'Add account',
    creating: 'Adding…',
    created: (name: string) => `${name} was added.`,
    cancel: 'Cancel',
    close: 'Close',

    // Copy dialog (A231 item 15: copy only; S14.5w, A233 item 13: out of the shown account into the one picked, the
    // numbers about the account copied into)
    copyTitle: 'Copy a roster',
    copyFromName: (name: string) => `From ${name}`,
    copyTargetLabel: 'Copy to',
    copyTargetLocked: (code: string | undefined) => (code ? `in lobby ${code}` : 'in a lobby'),
    copyRule: (source: string) =>
        `Every character on ${source} is added to the account you pick, at its eidolon. Characters that account has and ${source} does not stay as they are.`,
    copyOutcome: (adds: number, changes: number, keeps: number, target: string) =>
        `This adds ${plural(adds, 'character', 'characters')} to ${target}, changes ${changes.toLocaleString('en-US')}, and keeps ${keeps.toLocaleString('en-US')}.`,
    copyEmpty: (name: string) => `${name} has no characters: there is nothing to copy.`,
    copyNoTarget:
        'Every other account is in a lobby right now, so there is no account to copy into. Leave the lobby first.',
    // Fix pass (review L5b): the chosen account became locked while the dialog was open.
    copyChosenLocked: (name: string, code: string | undefined) =>
        `${name} is ${code ? `in lobby ${code}` : 'in a lobby'} now, so nothing can be copied into it. Pick another account, or leave the lobby first.`,
    copyConfirm: 'Copy roster',
    copying: 'Copying…',
    copied: (source: string, target: string) => `Copied ${source}’s roster into ${target}.`,
    // S14.5b3 fix S3: the unsent character edits of the two accounts could not be saved first. S14.5w fix pass (review
    // L6): the sentence names the account whose changes wait (the source is the one shown; the target is picked above).
    copyUnsaved: (source: string, target: string, waiting: 'source' | 'target' | 'both') =>
        waiting === 'source'
            ? `Your latest character changes are not saved yet, so nothing was copied. Try again once the line above ${source}’s characters says “Saved”.`
            : waiting === 'target'
              ? `Your latest character changes are not saved yet, so nothing was copied: ${target} has changes waiting. Pick ${target} above and try again once the line above its characters says “Saved”.`
              : `Your latest character changes are not saved yet, so nothing was copied: ${source} and ${target} both have changes waiting. Try again once the line above each one’s characters says “Saved”.`,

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
