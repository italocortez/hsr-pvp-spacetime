import type {
    AccountRatingConfig,
    MyMmrRatingRow,
    MyPlayerStatRow,
    MyRosterAccountRow,
    PlayerCardRow,
    Season,
} from '@bindings/types';
import { USERNAME_MAX_LENGTH } from '@shared/identity/username';
import { PROFILE_TEXT as TEXT } from './profileText';

/*
 * The profile page's pure parts (S14.5a): the subscription SQL (plain text, so the page chunk carries no SDK code),
 * and the numbers the header, rail and home read from the rows.
 */

// --- queries -----------------------------------------------------------------------------------------------------

/** SQL text with a quoted string (a quote doubled). */
function quoted(value: string): string {
    return `'${value.replaceAll("'", "''")}'`;
}

/** The one character row of the avatar (A226 R1: the profile's home never starts the reference set). */
export function avatarQuery(characterName: string): string {
    return `SELECT * FROM "hsr_character" WHERE "hsr_character"."name" = ${quoted(characterName)}`;
}

/** The active season (at most one row; none means pre-season, id 0, as the module reads it). */
export const ACTIVE_SEASON_QUERY = 'SELECT * FROM "season" WHERE "season"."is_active" = true';
/** The Elo settings: the starting rating of a mode never played. */
export const ELO_CONFIG_QUERY = 'SELECT * FROM "elo_config"';
/** The account rating weights, for the rating explanation. */
export const RATING_CONFIG_QUERY = 'SELECT * FROM "account_rating_config"';
export const MY_MMR_QUERY = 'SELECT * FROM "view_my_mmr_ratings"';
export const MY_ROSTER_QUERY = 'SELECT * FROM "view_my_roster"';
export const MY_STATS_QUERY = 'SELECT * FROM "view_my_player_stats"';
/** Best Ally and Nemesis (S14.5s; not on the live test database until the module is published). */
export const MY_CARDS_QUERY = 'SELECT * FROM "view_my_player_cards"';

/** One achievement row (the equipped title's name). */
export function achievementQuery(id: number): string {
    return `SELECT * FROM "achievement" WHERE "achievement"."id" = ${Math.trunc(id)}`;
}

// --- display name rule ---------------------------------------------------------------------------------------------

/** The module's display name rule (`checkDisplayName`): trimmed, 1 to 32 characters. */
export function displayNameRuleError(raw: string): string | null {
    const name = raw.trim();
    if (name.length === 0) return TEXT.displayNameEmpty;
    if (name.length > USERNAME_MAX_LENGTH) return TEXT.displayNameTooLong;
    return null;
}

// --- season, rating ------------------------------------------------------------------------------------------------

/** The active season's id; 0 (pre-season) when none is active. */
export function activeSeasonId(seasons: readonly Season[]): number {
    return seasons.find((s) => s.isActive)?.id ?? 0;
}

export type ModeKey = 'moc' | 'as' | 'aa';
export const MODE_KEYS: readonly ModeKey[] = ['moc', 'as', 'aa'];
const MODE_TAG: Record<ModeKey, MyMmrRatingRow['gameMode']['tag']> = {
    moc: 'MemoryOfChaos',
    as: 'ApocalypticShadow',
    aa: 'AnomalyArbitration',
};

export type MmrSummary = Record<ModeKey | 'global', number | undefined>;

/**
 * The rail's MMR (A226 R7): each mode's rating in the season, the starting rating for a mode never played (when the
 * Elo settings are known), and Global as the rounded mean of the three. A value that cannot be known is undefined.
 */
export function mmrSummary(
    rows: readonly MyMmrRatingRow[],
    seasonId: number,
    initialRating: number | undefined,
): MmrSummary {
    const out = { global: undefined } as MmrSummary;
    let sum = 0;
    let known = 0;
    for (const key of MODE_KEYS) {
        const row = rows.find((r) => r.seasonId === seasonId && r.gameMode.tag === MODE_TAG[key]);
        const value = row ? row.rating : initialRating;
        out[key] = value;
        if (value !== undefined) {
            sum += value;
            known += 1;
        }
    }
    out.global = known === MODE_KEYS.length ? Math.round(sum / known) : undefined;
    return out;
}

export type StatTotals = { played: number; wins: number; spectated: number };

/** The home's stats bar: the season's matches played, wins and matches spectated over every mode and format. */
export function statTotals(rows: readonly MyPlayerStatRow[], seasonId: number): StatTotals {
    const totals = { played: 0, wins: 0, spectated: 0 };
    for (const r of rows) {
        if (r.seasonId !== seasonId) continue;
        totals.played += r.matchesPlayed;
        totals.wins += r.wins;
        totals.spectated += r.matchesSpectated;
    }
    return totals;
}

// --- game accounts -------------------------------------------------------------------------------------------------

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

/** A stored region as shown (`TW_HK_MO` as "TW / HK / MO"); an unknown value as stored. */
export function regionLabel(region: string): string {
    return TEXT.region[region] ?? region;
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

// --- cards ---------------------------------------------------------------------------------------------------------

export type Relation = 'BestAlly' | 'Nemesis';

/** The card of one relation, if the view sent one. */
export function cardOf(
    rows: readonly PlayerCardRow[],
    relation: Relation,
): PlayerCardRow | undefined {
    return rows.find((r) => r.relation === relation);
}

/** A whole number with thousands separators ("1,204"); "—" when unknown. */
export function formatCount(value: number | undefined): string {
    return value === undefined ? '—' : value.toLocaleString('en-US');
}
