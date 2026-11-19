import type { MmrHistory, MyCharacterStatRow, MyPlayerStatRow } from '@bindings/types';
import type { BarItem } from '@/components/BarList/BarList';
import type { ColumnItem } from '@/components/ColumnChart/ColumnChart';
import type { LinePoint } from '@/components/LineChart/LineChart';
import { formatNumber, percent, signed } from '@/lib/chartTicks';
import { type MmrSummary, MODE_KEYS, MODE_TAG, type ModeKey } from './profileModel';
import { STATS_TEXT as TEXT } from './statsText';

/*
 * The profile's stats view, pure (S14.5d2): the view rows in, the chart models out. No React, no SDK. The sources
 * (tmp/profile/research-charts.md section 1):
 *
 * - the summary tiles: `view_my_player_stats` (wins / matchesPlayed; Global is all wins over all matches, A231
 *   item 22, never the mean of the mode rates);
 * - top characters, matchups, most banned, most faced: `view_my_character_stats`, summed per character over the rows
 *   that pass the filters;
 * - rating history and recent form: `view_my_mmr_history`, pages 0 to 2 (the newest 30 rated matches, A231 item 21).
 *   The history stores per-mode rows only (`previousRating`, `newRating`, `delta`); no Global value is stored per
 *   match (`MmrRating.globalCompositeRating` is the current value only). The Global line is the rail's rule (A226 R7,
 *   `mmrSummary`): the rounded mean of the three modes' ratings at each point, each mode carried forward, a mode with
 *   no row in the window at its current rating (unchanged through the window), the starting rating for a mode never
 *   played. So the line's last point is the rail's Global.
 */

// --- queries -------------------------------------------------------------------------------------------------------

/** The character rows (top characters, matchups, bans, faced). `view_my_player_stats` is `MY_STATS_QUERY`. */
export const MY_CHARACTER_STATS_QUERY = 'SELECT * FROM "view_my_character_stats"';

/** History pages subscribed: 0 to 2, ten rows each (the module's page size), the newest first. */
export const HISTORY_PAGES = 3;

/** One page of `view_my_mmr_history(page, gameMode)`; '' is any mode, otherwise a `GameMode` tag. */
export function mmrHistoryQuery(page: number, gameModeTag: string): string {
    return `SELECT * FROM view_my_mmr_history(${Math.trunc(page)}, '${gameModeTag.replaceAll("'", "''")}')`;
}

/** The three pages for the Mode filter: every mode, or the picked one (one argument set at a time). */
export function mmrHistoryQueries(mode: ModeFilter): string[] {
    const tag = mode === 'all' ? '' : MODE_TAG[mode];
    return Array.from({ length: HISTORY_PAGES }, (_, page) => mmrHistoryQuery(page, tag));
}

// --- filters -------------------------------------------------------------------------------------------------------

export type MatchFilter = 'all' | 'ranked' | 'casual';
export type DraftFilter = 'all' | 'classic' | 'auction';
export type TeamFilter = 'all' | '1v1' | 'xvx';
export type ModeFilter = 'all' | ModeKey;
export type StatsFilters = {
    match: MatchFilter;
    draft: DraftFilter;
    team: TeamFilter;
    mode: ModeFilter;
};

export const NO_FILTERS: StatsFilters = { match: 'all', draft: 'all', team: 'all', mode: 'all' };

const MATCH_TAG = { ranked: 'Ranked', casual: 'Casual' } as const;
const DRAFT_TAG = { classic: 'Classic', auction: 'Auction' } as const;

/** The columns the stats views share: what the filters read. */
type Keyed = {
    gameMode: { tag: string };
    draftMode: { tag: string };
    matchType: { tag: string };
    teamSize: number;
};

/** A row passes the filters (the mode filter skipped with `ignoreMode`: a mode's own tile). */
export function passesFilters(row: Keyed, f: StatsFilters, ignoreMode = false): boolean {
    if (f.match !== 'all' && row.matchType.tag !== MATCH_TAG[f.match]) return false;
    if (f.draft !== 'all' && row.draftMode.tag !== DRAFT_TAG[f.draft]) return false;
    if (f.team === '1v1' && row.teamSize !== 1) return false;
    if (f.team === 'xvx' && row.teamSize <= 1) return false;
    if (!ignoreMode && f.mode !== 'all' && row.gameMode.tag !== MODE_TAG[f.mode]) return false;
    return true;
}

/** The mode key of a `GameMode` tag. */
export function modeOf(tag: string): ModeKey | undefined {
    return MODE_KEYS.find((k) => MODE_TAG[k] === tag);
}

// --- season --------------------------------------------------------------------------------------------------------

/**
 * The active season's rows only (A226 R7, A231 item 19).
 *
 * Why here: `view_my_player_stats`, `view_my_character_stats` and `view_my_mmr_history` send every season's rows (they
 * filter by user only), so a long-time player also downloads past seasons. With one season so far that costs nothing,
 * and the page shows the active season by filtering here. Two ways forward once there are several seasons:
 * (a) a season picker on this page: the rows are already here, so it passes the picked id instead of the active one;
 * (b) a filter in the backend: the views return the active season only (as `view_my_player_cards` does with
 * `Season.is_active`), which also stops the egress of past seasons.
 *
 * A history row without a season id (`seasonId` is optional on `mmr_history`) belongs to no season and is left out.
 */
export function ofSeason<R extends { seasonId?: number | undefined }>(
    rows: readonly R[],
    seasonId: number,
): R[] {
    return rows.filter((r) => r.seasonId === seasonId);
}

// --- summary tiles -------------------------------------------------------------------------------------------------

export type Tally = { played: number; wins: number };
export type WinRates = Record<'global' | ModeKey, Tally>;

/**
 * The tiles' tallies. Global: every row that passes all filters (all wins over all matches, A231 item 22). A mode's
 * tile: that mode's rows that pass the other filters (the tile is the mode, so the Mode filter does not hide it).
 */
export function winRates(rows: readonly MyPlayerStatRow[], f: StatsFilters): WinRates {
    const out = {
        global: { played: 0, wins: 0 },
        moc: { played: 0, wins: 0 },
        as: { played: 0, wins: 0 },
        aa: { played: 0, wins: 0 },
    };
    for (const r of rows) {
        if (passesFilters(r, f)) {
            out.global.played += r.matchesPlayed;
            out.global.wins += r.wins;
        }
        const mode = modeOf(r.gameMode.tag);
        if (mode && passesFilters(r, f, true)) {
            out[mode].played += r.matchesPlayed;
            out[mode].wins += r.wins;
        }
    }
    return out;
}

/** "64%", or "—" with no match. */
export function rateText(t: Tally): string {
    return percent(t.wins, t.played);
}

// --- characters ----------------------------------------------------------------------------------------------------

export type CharacterTotals = {
    key: string;
    name: string;
    played: number;
    wins: number;
    banned: number;
    faced: number;
    winsAgainst: number;
    lossesAgainst: number;
};

/**
 * The character rows summed per character over the rows that pass the filters. `nameOf` gives the display name (the
 * reference set's); a character the reference set lacks keeps its stored name.
 */
export function characterTotals(
    rows: readonly MyCharacterStatRow[],
    f: StatsFilters,
    nameOf: (key: string) => string | undefined,
): CharacterTotals[] {
    const map = new Map<string, CharacterTotals>();
    for (const r of rows) {
        if (!passesFilters(r, f)) continue;
        let t = map.get(r.characterName);
        if (!t) {
            t = {
                key: r.characterName,
                name: nameOf(r.characterName) ?? r.characterName,
                played: 0,
                wins: 0,
                banned: 0,
                faced: 0,
                winsAgainst: 0,
                lossesAgainst: 0,
            };
            map.set(r.characterName, t);
        }
        t.played += r.matchesPlayed;
        t.wins += r.wins;
        t.banned += r.timesBannedInMatch;
        t.faced += r.timesFaced;
        t.winsAgainst += r.winsAgainst;
        t.lossesAgainst += r.lossesAgainst;
    }
    return [...map.values()];
}

const byName = (a: { name: string; key: string }, b: { name: string; key: string }) =>
    a.name.localeCompare(b.name, 'en') || a.key.localeCompare(b.key, 'en');

/** Most played first, ties by name; characters with no match played left out. */
export function topCharacterItems(totals: readonly CharacterTotals[]): BarItem[] {
    return totals
        .filter((t) => t.played > 0)
        .sort((a, b) => b.played - a.played || byName(a, b))
        .map((t) => {
            const rate = percent(t.wins, t.played);
            return {
                key: t.key,
                name: t.name,
                value: t.played,
                valueText: rate,
                description: TEXT.topRow(t.name, t.played, rate),
                tip: { title: t.name, footer: TEXT.topTip(t.played, rate) },
            };
        });
}

/**
 * Every character faced in a decided game (A231 item 20: no minimum). Drawn as `rate - 50` around the centre line, the
 * rate and the game count written beside the bar. A character met only in games with no winner has no rate and is
 * left out (no decided game: wins and losses are 0).
 *
 * The order, from the top of the list to the bottom (`bestAndWorst` keeps the head as the best half and the tail as
 * the worst half, so the most telling entries sit at both ends):
 * 1. win rate, highest first;
 * 2. equal rates at or above 50%: more games first (a 100% of 5 games above a 100% of 1);
 *    equal rates below 50%: fewer games first, so the largest sample sits at the very end (a 0% of 5 games below a
 *    0% of 1, and a Top N cut of the tail keeps it);
 * 3. then by name, then by key (a stable order).
 */
export function matchupItems(totals: readonly CharacterTotals[]): BarItem[] {
    return totals
        .map((t) => ({ t, games: t.winsAgainst + t.lossesAgainst }))
        .filter(({ games }) => games > 0)
        .map(({ t, games }) => ({ t, games, rate: t.winsAgainst / games }))
        .sort(
            (a, b) =>
                b.rate - a.rate ||
                (a.rate >= 0.5 ? b.games - a.games : a.games - b.games) ||
                byName(a.t, b.t),
        )
        .map(({ t, games, rate }) => {
            const text = percent(t.winsAgainst, games);
            return {
                key: t.key,
                name: t.name,
                value: rate * 100 - 50,
                valueText: text,
                // The game count beside the rate; on a narrow chart it stays in the tooltip and the row's name.
                valueDetail: TEXT.matchupGames(games),
                description: TEXT.matchupRow(t.name, text, t.winsAgainst, games),
                tip: {
                    title: TEXT.matchupTipTitle(t.name),
                    footer: TEXT.matchupTip(text, t.winsAgainst, games),
                },
            };
        });
}

/** A ranked count (bans or times faced), highest first, ties by name; zeros left out. */
export function countItems(
    totals: readonly CharacterTotals[],
    field: 'banned' | 'faced',
): BarItem[] {
    const tipOf = field === 'banned' ? TEXT.bannedTip : TEXT.facedTip;
    return totals
        .filter((t) => t[field] > 0)
        .sort((a, b) => b[field] - a[field] || byName(a, b))
        .map((t) => ({
            key: t.key,
            name: t.name,
            value: t[field],
            valueText: formatNumber(t[field]),
            description: `${t.name}: ${tipOf(t[field])}`,
            tip: { title: t.name, footer: tipOf(t[field]) },
        }));
}

// --- Top N ---------------------------------------------------------------------------------------------------------

export type TopN = number | 'all';

/** The first `n` items, or all. */
export function topN<T>(items: readonly T[], n: TopN): T[] {
    return n === 'all' ? [...items] : items.slice(0, Math.max(0, n));
}

/** The best half and the worst half of a sorted matchup list (the mockup's "Top 6": three of each; odd n: one more best). */
export function bestAndWorst<T>(sorted: readonly T[], n: TopN): T[] {
    if (n === 'all' || n >= sorted.length) return [...sorted];
    const best = Math.ceil(n / 2);
    const worst = Math.floor(n / 2);
    return [...sorted.slice(0, best), ...(worst > 0 ? sorted.slice(sorted.length - worst) : [])];
}

// --- rating history and recent form --------------------------------------------------------------------------------

/** The rating window: the newest 30 rated matches (three pages of `view_my_mmr_history`, A231 item 21). */
export const RATED_WINDOW = 30;
/** Recent form: the newest 18 of them (the mockup). */
export const FORM_COLUMNS = 18;

export type RatingSeriesKey = 'global' | ModeKey;

export type RatingModel = {
    /** The start (before the first match of the window), then one point per match, oldest first. */
    points: LinePoint[];
    /** The tooltip and table title of each point. */
    titles: string[];
    /** The series drawn: Global and the three modes, or the one mode the Mode filter picked. */
    series: RatingSeriesKey[];
    /** The rated matches in the window. */
    matches: number;
    /** Recent form: the newest `FORM_COLUMNS` changes, oldest first. */
    columns: ColumnItem[];
};

const micros = (r: MmrHistory) => r.createdDate.microsSinceUnixEpoch;

/** "Nov 18" in the viewer's time zone. */
export function shortDate(us: bigint): string {
    return new Date(Number(us / 1000n)).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
    });
}

/**
 * Rows sorted oldest first, with each run of equal `createdDate` put in rating order (exported for the tests).
 *
 * Rows written in one transaction share a time (a tournament's finalize tick rates a batch of matches), and an id is
 * not an order (CLAUDE.md §3.4). Within such a run each mode's rows are chained: the next row is the one whose
 * `previousRating` is the mode's last `newRating` (from before the run, or the row just placed). With no such row, the
 * run's start is taken: a row whose `previousRating` no other row of the run ends at. Ambiguous cases (equal ratings,
 * a 0 change) fall back to the lowest id. Each mode keeps the places its rows held in the run, so only the order of a
 * mode's own rows changes. The view orders such rows by id too; a backend fix belongs there (noted in pages.md).
 */
export function chainEqualTimes(sorted: readonly MmrHistory[]): MmrHistory[] {
    const out: MmrHistory[] = [];
    const lastNew = new Map<string, number>();
    let i = 0;
    while (i < sorted.length) {
        let j = i + 1;
        while (
            j < sorted.length &&
            micros(sorted[j] as MmrHistory) === micros(sorted[i] as MmrHistory)
        )
            j += 1;
        const run = sorted.slice(i, j);
        const byMode = new Map<string, MmrHistory[]>();
        for (const r of run) {
            const list = byMode.get(r.gameMode.tag) ?? [];
            list.push(r);
            byMode.set(r.gameMode.tag, list);
        }
        const ordered = new Map<string, MmrHistory[]>();
        for (const [tag, rows] of byMode) {
            const left = [...rows];
            const chain: MmrHistory[] = [];
            let last = lastNew.get(tag);
            while (left.length > 0) {
                const next =
                    left.find((r) => last !== undefined && r.previousRating === last) ??
                    left.find(
                        (r) => !left.some((o) => o !== r && o.newRating === r.previousRating),
                    ) ??
                    (left[0] as MmrHistory);
                left.splice(left.indexOf(next), 1);
                chain.push(next);
                last = next.newRating;
            }
            if (last !== undefined) lastNew.set(tag, last);
            ordered.set(tag, chain);
        }
        for (const r of run)
            out.push((ordered.get(r.gameMode.tag) as MmrHistory[]).shift() as MmrHistory);
        i = j;
    }
    return out;
}

/**
 * The rating chart and the recent form from the history rows (any order, any season; duplicates across pages are
 * dropped by id). `current` is the rail's per-mode rating (the current one, or the starting rating for a mode never
 * played); it starts the line of a mode with no row in the window. With a mode picked, only that mode's line.
 */
export function ratingModel(
    rows: readonly MmrHistory[],
    o: {
        seasonId: number;
        current: MmrSummary;
        mode: ModeFilter;
        dateText?: (us: bigint) => string;
    },
): RatingModel {
    const dateText = o.dateText ?? shortDate;
    const unique = new Map<number, MmrHistory>();
    for (const r of rows) unique.set(r.id, r);
    const window = chainEqualTimes(
        ofSeason([...unique.values()], o.seasonId)
            .filter((r) => o.mode === 'all' || r.gameMode.tag === MODE_TAG[o.mode])
            .filter((r) => modeOf(r.gameMode.tag) !== undefined)
            // Oldest first by the time the row was written; equal times are put in order below.
            .sort((a, b) =>
                micros(a) === micros(b) ? a.id - b.id : micros(a) < micros(b) ? -1 : 1,
            ),
    ).slice(-RATED_WINDOW);

    const series: RatingSeriesKey[] = o.mode === 'all' ? ['global', ...MODE_KEYS] : [o.mode];
    if (window.length === 0) return { points: [], titles: [], series, matches: 0, columns: [] };

    const now = {} as Record<ModeKey, number | undefined>;
    for (const m of MODE_KEYS) {
        const first = window.find((r) => modeOf(r.gameMode.tag) === m);
        now[m] = first ? first.previousRating : o.current[m];
    }
    const valuesNow = (): LinePoint['values'] => {
        const values: Record<string, number | undefined> = {};
        if (o.mode !== 'all') {
            values[o.mode] = now[o.mode];
            return values;
        }
        let sum = 0;
        let known = 0;
        for (const m of MODE_KEYS) {
            values[m] = now[m];
            if (now[m] !== undefined) {
                sum += now[m] as number;
                known += 1;
            }
        }
        values.global = known === MODE_KEYS.length ? Math.round(sum / known) : undefined;
        return values;
    };

    const points: LinePoint[] = [{ key: 'start', label: TEXT.start, values: valuesNow() }];
    const titles: string[] = [TEXT.startTitle];
    window.forEach((r, i) => {
        const m = modeOf(r.gameMode.tag) as ModeKey;
        now[m] = r.newRating;
        points.push({ key: `m${r.id}`, label: String(i + 1), values: valuesNow() });
        titles.push(TEXT.matchTitle(i + 1, TEXT.modeShort[m], dateText(micros(r))));
    });

    const offset = Math.max(0, window.length - FORM_COLUMNS);
    const columns: ColumnItem[] = window.slice(offset).map((r, k) => {
        const n = offset + k + 1;
        const mode = TEXT.modeShort[modeOf(r.gameMode.tag) as ModeKey];
        const delta = signed(r.delta);
        return {
            key: `f${r.id}`,
            value: r.delta,
            description: TEXT.formColumn(n, mode, delta),
            tip: { title: TEXT.formTipTitle(n, mode), footer: TEXT.formTip(delta) },
        };
    });

    return { points, titles, series, matches: window.length, columns };
}
