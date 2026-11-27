import type { AccountRatingConfig, MyRosterAccountRow } from '@bindings/types';
import { compareText } from './rosterModel';

/*
 * Game accounts read from `view_my_roster` (S14.5b1; pure). The view is flat: one row per owned character, or one row
 * with no character for an account that owns none; every row repeats the account's fields. Used by the profile's rail
 * (`activeAccount`) and the roster view (S14.5b2, b3); the lobby room's account selection reads the same view.
 *
 * The rules mirrored from the module (`spacetimedb/src/helpers/roster/rosterHelpers.ts`, `reducers/roster/roster.ts`)
 * cannot be imported: the module's helpers throw `SenderError` from `spacetimedb/server`. The texts below are the
 * module's own, so a check made here before sending reads the same as the refusal it prevents.
 */

/** The most game accounts one user may hold (`create_hsr_account`). */
export const GAME_ACCOUNT_MAX = 5;
/** A game account's name, trimmed (`MAX_DISPLAY_LABEL_LENGTH`; A231 item 17). */
export const GAME_ACCOUNT_NAME_MAX = 32;
/** Eidolon levels the module accepts. */
export const EIDOLON_MIN = 0;
export const EIDOLON_MAX = 6;

/** The module's refusal texts for the checks mirrored here. */
export const GAME_ACCOUNT_TEXT = {
    nameEmpty: 'Display label cannot be empty',
    nameTooLong: `Display label cannot exceed ${GAME_ACCOUNT_NAME_MAX} characters`,
    uidFormat: 'UID must be exactly 9 digits',
    uidRegion: 'Invalid UID: first digit must be 6, 7, 8, or 9',
    tooMany: `Maximum ${GAME_ACCOUNT_MAX} HSR accounts per user`,
    /** S14.5w (A233 item 12): `create_hsr_account`'s refusal of a UID one of the caller's own accounts holds. */
    ownDuplicate: 'You already have a game account with this UID.',
} as const;

/** The region stored for a UID's first digit (`REGION_MAP`). */
const REGION_BY_DIGIT: Record<string, string> = {
    '6': 'America',
    '7': 'Europe',
    '8': 'Asia',
    '9': 'TW_HK_MO',
};

export type GameAccount = {
    id: number;
    label: string;
    uid: string;
    /** As stored: America, Europe, Asia, TW_HK_MO. */
    region: string;
    isActive: boolean;
    /** Kept but not offered (A226 R5): a rename sends them back unchanged. */
    isRosterPublic: boolean;
    isRatingPublic: boolean;
    /** Another account (possibly another player's) holds the same UID (A231 item 14). */
    isDuplicateUid: boolean;
    rating: number;
    /** Owned characters: name to eidolon level. */
    characters: ReadonlyMap<string, number>;
};

/**
 * Every account in the rows, each once with its characters, ordered by name and then id (ids are not an order, so
 * the id only breaks a tie; CLAUDE.md §3.4).
 */
export function gameAccountsFromRows(rows: readonly MyRosterAccountRow[]): GameAccount[] {
    const byId = new Map<number, GameAccount & { characters: Map<string, number> }>();
    for (const row of rows) {
        let account = byId.get(row.accountId);
        if (!account) {
            account = {
                id: row.accountId,
                label: row.displayLabel,
                uid: row.uid,
                region: row.region,
                isActive: row.isActive,
                isRosterPublic: row.isRosterPublic,
                isRatingPublic: row.isRatingPublic,
                isDuplicateUid: row.isDuplicateUid,
                rating: row.accountRating,
                characters: new Map(),
            };
            byId.set(row.accountId, account);
        }
        if (row.characterName !== undefined && row.characterName !== null) {
            account.characters.set(row.characterName, row.eidolonLevel ?? 0);
        }
    }
    return [...byId.values()].sort((a, b) => compareText(a.label, b.label) || a.id - b.id);
}

export type ActiveAccount = {
    id: number;
    label: string;
    uid: string;
    region: string;
    rating: number;
};

/** The active game account from `view_my_roster`'s flat rows (one per owned character, or one with none). */
export function activeAccount(rows: readonly MyRosterAccountRow[]): ActiveAccount | undefined {
    const row = rows.find((r) => r.isActive);
    if (!row) return undefined;
    return {
        id: row.accountId,
        label: row.displayLabel,
        uid: row.uid,
        region: row.region,
        rating: row.accountRating,
    };
}

/** How many characters an account owns. */
export function ownedCount(account: GameAccount): number {
    return account.characters.size;
}

export type CopyOutcome = {
    /** Characters the target gains. */
    adds: number;
    /** Characters both own at different eidolons: the target takes the source's level. */
    changes: number;
    /** The target's characters the copy leaves as they are (not on the source, or at the same level). */
    keeps: number;
};

/**
 * What copying `source` onto `target` does (`migrate_roster` in copy mode, A226 R4 and A231 item 15): every source
 * character is upserted on the target at its level; the target's other characters stay.
 */
export function copyOutcome(source: GameAccount, target: GameAccount): CopyOutcome {
    let adds = 0;
    let changes = 0;
    for (const [name, level] of source.characters) {
        const current = target.characters.get(name);
        if (current === undefined) adds += 1;
        else if (current !== level) changes += 1;
    }
    return { adds, changes, keeps: target.characters.size - changes };
}

/**
 * A game account name's problem as the module words it, or null. Trimmed first, as the module does. A blank name is
 * refused on a rename (`update_hsr_account`); on creation (`allowBlank`) the module names it "Account N" instead.
 */
export function gameAccountNameError(
    raw: string,
    options?: { allowBlank?: boolean },
): string | null {
    const name = raw.trim();
    if (name.length === 0) return options?.allowBlank ? null : GAME_ACCOUNT_TEXT.nameEmpty;
    if (name.length > GAME_ACCOUNT_NAME_MAX) return GAME_ACCOUNT_TEXT.nameTooLong;
    return null;
}

/** A UID's problem as the module words it (`validateUid`: nine digits, the first 6 to 9), or null. Not trimmed. */
export function uidError(uid: string): string | null {
    if (!/^\d{9}$/.test(uid)) return GAME_ACCOUNT_TEXT.uidFormat;
    if (!REGION_BY_DIGIT[uid.charAt(0)]) return GAME_ACCOUNT_TEXT.uidRegion;
    return null;
}

/** The region the module stores for a valid UID (`deriveRegion`), or undefined. */
export function regionOfUid(uid: string): string | undefined {
    return uidError(uid) === null ? REGION_BY_DIGIT[uid.charAt(0)] : undefined;
}

/** A stored region as shown (S14.5b2: moved here from the profile's texts, for every page that shows a game account). */
export const GAME_REGION_LABEL: Readonly<Record<string, string>> = {
    America: 'America',
    Europe: 'Europe',
    Asia: 'Asia',
    TW_HK_MO: 'TW / HK / MO',
};

/** A stored region as shown (`TW_HK_MO` as "TW / HK / MO"); an unknown value as stored. */
export function regionLabel(region: string): string {
    return GAME_REGION_LABEL[region] ?? region;
}

/**
 * Whether one of the user's own accounts already holds `uid` (S14.5b2). The create dialog checks it before sending;
 * since S14.5v the module refuses it too (A233 item 12, `GAME_ACCOUNT_TEXT.ownDuplicate`), and its sentence shows when
 * it comes from the server (another tab added the UID meanwhile). The same UID on another player's account stays
 * allowed and is marked `isDuplicateUid`.
 */
export function ownsUid(accounts: readonly GameAccount[], uid: string): boolean {
    return accounts.some((a) => a.uid === uid);
}

/** The name the module gives an account created with a blank name (`'Account ' + (count + 1)`). */
export function defaultAccountName(existingCount: number): string {
    return `Account ${existingCount + 1}`;
}

/** The rating explanation's two weights as " (40%)", or '' when the settings are not known or do not add up. */
export function ratingWeights(config: AccountRatingConfig | undefined): {
    depth: string;
    breadth: string;
} {
    if (!config) return { depth: '', breadth: '' };
    const v = config.verticalWeight;
    const h = config.horizontalWeight;
    if (!(v >= 0 && h >= 0 && Math.abs(v + h - 1) < 0.001)) return { depth: '', breadth: '' };
    return { depth: ` (${Math.round(v * 100)}%)`, breadth: ` (${Math.round(h * 100)}%)` };
}
