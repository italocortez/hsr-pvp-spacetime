/*
 * Every user-facing text of the profile page (S14.5a), in one place; the wording table in docs/frontend/pages.md
 * ("Profile (S14.5a)") says where each comes from. Display name rule sentences mirror the module's `checkDisplayName`
 * (spacetimedb/src/helpers/identity/usernames.ts) word for word.
 */

import { USERNAME_MAX_LENGTH } from '@shared/identity/username';

export const PROFILE_TEXT = {
    title: 'Profile — IPC Battlegrounds',
    subTitle: (name: string) => `${name} — Profile — IPC Battlegrounds`,
    nameFallback: 'Your profile',

    // Header
    avatarButton: 'Change your avatar character',
    avatarAlt: (character: string) => `Avatar: ${character}`,
    displayName: 'Display name',
    editDisplayName: 'Edit display name',
    // Under the display name's field while it is open (A231 item 2; S14.5a2-fix, review M4). Wording for the user.
    displayNameHint: 'One change per hour.',
    username: 'Username',
    editUsername: 'Edit username',
    uidLabel: 'Username',
    verified: 'Verified account (Discord linked)',
    guestBadge: 'Guest',
    roleBadge: {
        Admin: 'Admin',
        Moderator: 'Moderator',
        TournamentHost: 'Tournament host',
        User: '',
    },
    copy: 'Copy',
    copyUsername: 'Copy username',
    copied: (name: string) => `Copied ${name} to clipboard`,
    copyFailed: (name: string) => `Could not copy ${name}`,
    usernameChecking: 'Checking…',
    usernameFree: 'Available',
    usernameTaken: 'Taken',
    usernameUnknown: 'Availability is checked when you save.',
    // The username's rule, in the info popover beside the label (A231 item 4).
    usernameInfo: 'About usernames',
    guestUsernameInfo: 'About your username',
    usernameHint: 'Lowercase letters, digits, _ and . (2 to 32). One change per hour.',
    guestUsernameHint: 'Link Discord to choose a username.',

    // Display name rule (the module's sentences)
    displayNameEmpty: 'Display name cannot be empty',
    displayNameTooLong: `Display name must be ${USERNAME_MAX_LENGTH} characters or fewer`,

    // Reducer failures
    notConnected: 'Not connected to the server. Nothing was changed.',
    failed: 'The connection dropped. The result is unknown: reload and check.',

    // Avatar picker
    pickerTitleLead: 'Choose your',
    pickerTitleWord: 'Avatar',
    pickerClose: 'Close avatar picker',
    pickerSearch: 'Search characters by name or alias',
    pickerPlaceholder: 'Search by name or alias…',
    pickerLoading: 'Loading characters…',
    pickerFailed: 'The characters could not be loaded.',
    pickerRetry: 'Try again',
    pickerEmpty: (q: string) => `No characters match “${q}”.`,
    pickerCurrent: 'Current avatar',
    avatarSaved: (name: string) => `Avatar changed to ${name}.`,

    // Rail
    railLabel: 'Profile summary',
    equipped: 'Equipped',
    noAvatar: 'No avatar',
    globalMmr: 'Global MMR',
    modeTitle: { moc: 'Memory of Chaos', as: 'Apocalyptic Shadow', aa: 'Anomaly Arbitration' },
    mmrNote: 'A mode you have not played counts at the starting rating.',
    loadFailed: 'Could not be loaded. Reload the page to try again.',
    activeAccount: 'Active Account',
    noAccountGuest: 'Guests cannot add game accounts. Link Discord to add yours.',
    noAccount: 'No game account yet.',
    addAccount: 'Add one in Roster',
    rating: 'Rating',
    ratingInfo: 'How is Account Rating calculated?',
    ratingHeading: 'Account Rating',
    ratingText:
        'A 0–1000 score for the strength and completeness of your character collection. It combines two factors:',
    ratingDepth: (pct: string) =>
        `Investment depth${pct} — how many eidolons you have unlocked across the characters you own.`,
    ratingBreadth: (pct: string) =>
        `Roster breadth${pct} — how well your collection covers the game's archetypes.`,
    ratingWeights:
        'Each character is weighted by its release version (newer counts more) and its role: DPS most, then supports, then sustains.',
    ratingFoot:
        'The number is scaled against a “perfect” account that owns every character at maximum eidolon, so 1000 is the practical ceiling.',
    region: {
        America: 'America',
        Europe: 'Europe',
        Asia: 'Asia',
        TW_HK_MO: 'TW / HK / MO',
    } as Record<string, string>,
    accountMeta: (region: string, uid: string) => `${region} · ${uid}`,

    // Home
    statsSection: 'Stats and Features',
    statsLabel: 'This season',
    statsFailed: 'This season’s stats could not be loaded. Reload the page to try again.',
    matchesPlayed: 'Matches Played',
    wins: 'Wins',
    spectated: 'Matches Spectated',
    bestAlly: 'Best Ally',
    nemesis: 'Nemesis',
    noCard: 'Not enough shared matches yet',
    cardsUnavailable: 'Not available yet',
    cardMatches: (n: number, rel: 'BestAlly' | 'Nemesis') =>
        rel === 'BestAlly'
            ? `${n} ${n === 1 ? 'match' : 'matches'} together`
            : `${n} ${n === 1 ? 'match' : 'matches'} against`,
    achievementTitle: 'Achievement Title',
    noTitle: 'None equipped',
    titlesHint: 'Choose a title',
    roster: 'Roster Management',
    rosterValue: 'View your Characters',
    history: 'Match History',
    historyValue: 'Search and Replay',
    moreStats: 'More Stats',
    moreStatsValue: 'Dashboard',

    settingsSection: 'Account Settings',
    discordLink: 'Discord Link',
    linked: 'Linked',
    linkedAs: (name: string) => `Linked · ${name}`,
    notLinked: 'Link Discord',
    notLinkedValue: 'Not linked',
    deleteAccount: 'Delete Account',
    danger: 'Danger',

    // Delete dialog (A226 R3: what goes and what stays)
    deleteTitle: 'Delete this account?',
    // Checked against `performUserDeletion` (S14.5a-fix, review M10): presets and unpublished cost sets go unless a
    // tournament or a lobby still uses them; the `User` row goes, so the username is free at once; `DeletedUser` keeps
    // the display name.
    deleteGoes:
        'Your game accounts and rosters, saved loadouts, calendars, lobby presets and unpublished custom cost sets are deleted. You leave any tournament you are in.',
    deleteStays:
        'Your rating, stats and match history stay, and your display name is kept in an archive, so past matches still show it. Your username becomes free for someone else to take.',
    deleteGuest: 'This guest account is deleted from this browser too: you are signed out.',
    deleteFinal: 'This cannot be undone.',
    deletePhrase: 'delete',
    deleteField: 'Type delete to confirm',
    deleteConfirm: 'Delete permanently',
    deleteBusy: 'Deleting…',
    deleteKeep: 'Keep account',
    deleteClose: 'Close',

    // Sub-views
    back: 'Back to profile',
    sub: {
        achievements: {
            title: 'Titles',
            kicker: 'Profile · Titles',
            lead: 'Achievement',
            word: 'titles',
            stub: 'Your earned titles, and the one you show, come in the next profile step.',
        },
        roster: {
            title: 'Roster',
            kicker: 'Profile · HSR Accounts',
            lead: 'Roster',
            word: 'management',
            stub: 'Your game accounts and their characters come in the next profile step.',
        },
        stats: {
            title: 'Stats',
            kicker: 'Profile · Analytics',
            lead: 'Stats',
            word: 'dashboard',
            stub: 'Win rates, rating history and character charts come in a later profile step.',
        },
        history: {
            title: 'History',
            kicker: 'Profile · History',
            lead: 'Search &',
            word: 'replay',
            stub: 'Search past matches by opponent, mode, or character, then re-watch the draft and turns. Coming to this same view.',
        },
    },
    stubTitle: 'In the workshop',
    historyStubTitle: 'Match history & replays are in the workshop',
} as const;

export type SubviewKind = keyof typeof PROFILE_TEXT.sub;
