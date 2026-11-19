import type { MyMmrRatingRow, MyPlayerStatRow, PlayerCardRow, Season } from '@bindings/types';
import { USERNAME_MAX_LENGTH } from '@shared/identity/username';
import { LOBBY_LIVE_STAGES, lobbyHoldOf } from '@shared/lobby-rules/lobbySettings';
import { PROFILE_TEXT as TEXT } from './profileText';

/*
 * The profile page's pure parts (S14.5a): the subscription SQL (plain text, so the page chunk carries no SDK code),
 * and the numbers the header, rail and home read from the rows.
 */

// --- queries -----------------------------------------------------------------------------------------------------

/**
 * The one character row of the avatar (A226 R1: the profile's home never starts the reference set). Subscribed by the
 * shell for the bar and the profile alike (S14.5a2, `@/stdb/avatarCharacter`).
 */
export { avatarCharacterQuery as avatarQuery } from '@/stdb/avatarCharacter';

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

/** One achievement row (the equipped title's name): the player card's builder, so the two cannot drift (review L1). */
export { achievementByIdQuery as achievementQuery } from '@/stdb/usePlayerCardDetails';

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
/** A mode key's `GameMode` tag (the stats view filters rows by it too, S14.5d2). */
export const MODE_TAG: Record<ModeKey, MyMmrRatingRow['gameMode']['tag']> = {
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

/** S14.5b1: the game account helpers live in `lib/gameAccounts.ts` (shared with the roster view). */
/** S14.5b2: `regionLabel` too (the roster view and the shared account pieces show regions). */
export {
    type ActiveAccount,
    activeAccount,
    ratingWeights,
    regionLabel,
} from '@/lib/gameAccounts';

/**
 * The lobby the roster view's notice names (S14.5b2 fix S2), from `view_my_lobbies`: the membership that holds the
 * person (`lobbyHoldOf` is `held`: not AwaitingResult, the match being over) and that they have not left (`isAway`: a
 * left player's leftover row, whose "while you are in it" would read wrong). The one-lobby rule (D-22) allows one such
 * row; should the cache ever hold two, a live match wins over a waiting room, so the link leads to the game in
 * progress. Never the first row blindly: a finished or left lobby may come first.
 */
export function noticeLobbyOf<R extends { stage: { tag: string }; isAway: boolean }>(
    rows: readonly R[],
): R | undefined {
    const current = rows.filter((r) => !r.isAway && lobbyHoldOf(r) === 'held');
    return (
        current.find((r) => (LOBBY_LIVE_STAGES as readonly string[]).includes(r.stage.tag)) ??
        current[0]
    );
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
