import type { MmrHistory, MyCharacterStatRow, MyPlayerStatRow } from '@bindings/types';
import { describe, expect, it } from 'vitest';
import {
    bestAndWorst,
    characterTotals,
    countItems,
    FORM_COLUMNS,
    matchupItems,
    mmrHistoryQueries,
    mmrHistoryQuery,
    NO_FILTERS,
    ofSeason,
    passesFilters,
    RATED_WINDOW,
    rateText,
    ratingModel,
    type StatsFilters,
    topCharacterItems,
    topN,
    winRates,
} from './statsModel';

/* T-S14.5d2: the stats view's pure model (tmp/profile/research-charts.md section 7, model tests). */

const TAG = { moc: 'MemoryOfChaos', as: 'ApocalypticShadow', aa: 'AnomalyArbitration' } as const;
type Mode = keyof typeof TAG;

const key = (
    mode: Mode = 'moc',
    o: { draft?: string; type?: string; size?: number; season?: number } = {},
) => ({
    gameMode: { tag: TAG[mode] },
    draftMode: { tag: o.draft ?? 'Classic' },
    matchType: { tag: o.type ?? 'Ranked' },
    teamSize: o.size ?? 1,
    seasonId: o.season ?? 2,
});

const player = (
    mode: Mode,
    played: number,
    wins: number,
    o: Parameters<typeof key>[1] = {},
): MyPlayerStatRow =>
    ({
        ...key(mode, o),
        matchesPlayed: played,
        wins,
        losses: played - wins,
        matchesSpectated: 0,
    }) as MyPlayerStatRow;

const character = (
    name: string,
    v: Partial<{
        played: number;
        wins: number;
        banned: number;
        faced: number;
        wa: number;
        la: number;
    }>,
    mode: Mode = 'moc',
    o: Parameters<typeof key>[1] = {},
): MyCharacterStatRow =>
    ({
        characterName: name,
        ...key(mode, o),
        matchesPlayed: v.played ?? 0,
        wins: v.wins ?? 0,
        losses: (v.played ?? 0) - (v.wins ?? 0),
        timesBannedInMatch: v.banned ?? 0,
        timesFaced: v.faced ?? 0,
        winsAgainst: v.wa ?? 0,
        lossesAgainst: v.la ?? 0,
    }) as MyCharacterStatRow;

let nextId = 1;
const rated = (
    mode: Mode,
    previous: number,
    next: number,
    t: number,
    o: { season?: number | undefined; id?: number } = {},
): MmrHistory =>
    ({
        id: o.id ?? nextId++,
        userId: 7,
        gameMode: { tag: TAG[mode] },
        matchHistoryId: 1,
        previousRating: previous,
        newRating: next,
        delta: next - previous,
        seasonId: 'season' in o ? o.season : 2,
        createdById: 0,
        createdDate: { microsSinceUnixEpoch: BigInt(t) * 1_000_000n },
        lastModifiedById: 0,
        lastModifiedDate: { microsSinceUnixEpoch: 0n },
    }) as unknown as MmrHistory;

const names: Record<string, string> = { firefly: 'Firefly', kafka: 'Kafka', acheron: 'Acheron' };
const nameOf = (k: string) => names[k];
const current = { global: 1000, moc: 1000, as: 1000, aa: 1000 };
const day = () => 'Nov 1';
const f = (over: Partial<StatsFilters>): StatsFilters => ({ ...NO_FILTERS, ...over });

describe('queries', () => {
    it('subscribes three pages of the history, every mode or the picked one', () => {
        expect(mmrHistoryQueries('all')).toEqual([
            "SELECT * FROM view_my_mmr_history(0, '')",
            "SELECT * FROM view_my_mmr_history(1, '')",
            "SELECT * FROM view_my_mmr_history(2, '')",
        ]);
        expect(mmrHistoryQueries('as')[2]).toBe(
            "SELECT * FROM view_my_mmr_history(2, 'ApocalypticShadow')",
        );
        expect(mmrHistoryQuery(0, "a'b")).toBe("SELECT * FROM view_my_mmr_history(0, 'a''b')");
    });
});

describe('season filter (A231 item 19)', () => {
    it('keeps the active season only; a row without a season belongs to none', () => {
        const rows = [{ seasonId: 2 }, { seasonId: 1 }, { seasonId: undefined }, { seasonId: 2 }];
        expect(ofSeason(rows, 2)).toHaveLength(2);
        expect(ofSeason(rows, 0)).toHaveLength(0);
    });
});

describe('filters', () => {
    it('match type, draft, team size and mode each narrow the rows', () => {
        const row = key('as', { draft: 'Auction', type: 'Casual', size: 2 });
        expect(passesFilters(row, NO_FILTERS)).toBe(true);
        expect(passesFilters(row, f({ match: 'casual' }))).toBe(true);
        expect(passesFilters(row, f({ match: 'ranked' }))).toBe(false);
        expect(passesFilters(row, f({ draft: 'classic' }))).toBe(false);
        expect(passesFilters(row, f({ draft: 'auction' }))).toBe(true);
        expect(passesFilters(row, f({ team: '1v1' }))).toBe(false);
        expect(passesFilters(row, f({ team: 'xvx' }))).toBe(true);
        expect(passesFilters(row, f({ mode: 'moc' }))).toBe(false);
        expect(passesFilters(row, f({ mode: 'moc' }), true)).toBe(true);
    });
});

describe('win rates (A231 item 22)', () => {
    it('Global is all wins over all matches, not the mean of the mode rates', () => {
        const rows = [player('moc', 10, 9), player('as', 90, 45)];
        const r = winRates(rows, NO_FILTERS);
        expect(r.global).toEqual({ played: 100, wins: 54 });
        expect(rateText(r.global)).toBe('54%');
        expect(rateText(r.moc)).toBe('90%');
        expect(rateText(r.as)).toBe('50%');
    });

    it('no matches: every rate is "—"; one mode only: the others are "—"', () => {
        expect(rateText(winRates([], NO_FILTERS).global)).toBe('—');
        const one = winRates([player('aa', 4, 1)], NO_FILTERS);
        expect(rateText(one.aa)).toBe('25%');
        expect(rateText(one.global)).toBe('25%');
        expect(rateText(one.moc)).toBe('—');
        expect(rateText(one.as)).toBe('—');
    });

    it('a mode tile ignores the Mode filter; Global follows it', () => {
        const rows = [player('moc', 10, 5), player('as', 10, 10)];
        const r = winRates(rows, f({ mode: 'moc' }));
        expect(r.global).toEqual({ played: 10, wins: 5 });
        expect(r.as).toEqual({ played: 10, wins: 10 });
    });

    it('the other filters apply to every tile', () => {
        const rows = [player('moc', 10, 5, { type: 'Casual' }), player('moc', 4, 4)];
        const r = winRates(rows, f({ match: 'ranked' }));
        expect(r.global).toEqual({ played: 4, wins: 4 });
        expect(r.moc).toEqual({ played: 4, wins: 4 });
    });
});

describe('character charts', () => {
    const rows = [
        character('firefly', { played: 5, wins: 4, banned: 2, faced: 1, wa: 1, la: 0 }),
        character('firefly', { played: 3, wins: 0, banned: 1 }, 'as'),
        character('kafka', { played: 8, wins: 2, faced: 6, wa: 2, la: 4 }),
        character('acheron', { played: 8, wins: 8, faced: 4, wa: 1, la: 1 }),
        character('mystery_unit', { faced: 3, wa: 3, la: 0 }),
    ];

    it('sums per character over the filtered rows; a name the reference set lacks stays as stored', () => {
        const totals = characterTotals(rows, NO_FILTERS, nameOf);
        const firefly = totals.find((t) => t.key === 'firefly');
        expect(firefly).toMatchObject({ name: 'Firefly', played: 8, wins: 4, banned: 3 });
        expect(totals.find((t) => t.key === 'mystery_unit')?.name).toBe('mystery_unit');
        expect(characterTotals(rows, f({ mode: 'as' }), nameOf)).toHaveLength(1);
    });

    it('top characters: most played first, ties by name, the win rate beside the bar', () => {
        const items = topCharacterItems(characterTotals(rows, NO_FILTERS, nameOf));
        expect(items.map((i) => i.name)).toEqual(['Acheron', 'Firefly', 'Kafka']);
        expect(items[0]).toMatchObject({ value: 8, valueText: '100%' });
        expect(items[1]?.description).toBe('Firefly: 8 matches, 50% win rate');
        expect(items[2]?.tip?.footer).toBe('8 matches · 25% win');
    });

    it('matchups: every character faced in a decided game, best first, with the game count (A231 item 20)', () => {
        const items = matchupItems(characterTotals(rows, NO_FILTERS, nameOf));
        // mystery 3/3, firefly 1/1 (same rate: more games first), acheron 1/2, kafka 2/6.
        expect(items.map((i) => i.key)).toEqual(['mystery_unit', 'firefly', 'acheron', 'kafka']);
        expect(items[0]).toMatchObject({ value: 50, valueText: '100% · 3' });
        expect(items[2]?.value).toBe(0);
        expect(items[3]?.value).toBeCloseTo(100 / 3 - 50);
        expect(items[3]?.description).toBe('Against Kafka: 33% win rate, 2 of 6 games won');
        expect(items[1]?.tip).toEqual({
            title: 'vs Firefly',
            footer: '100% win rate (1 of 1 game)',
        });
    });

    it('matchups leave out a character faced only in games with no winner', () => {
        const items = matchupItems(
            characterTotals([character('kafka', { faced: 2 })], NO_FILTERS, nameOf),
        );
        expect(items).toEqual([]);
    });

    it('bans and faced: highest first, ties by name, zeros left out', () => {
        const totals = characterTotals(rows, NO_FILTERS, nameOf);
        expect(countItems(totals, 'banned').map((i) => [i.name, i.value])).toEqual([
            ['Firefly', 3],
        ]);
        const faced = countItems(totals, 'faced');
        expect(faced.map((i) => i.name)).toEqual(['Kafka', 'Acheron', 'mystery_unit', 'Firefly']);
        expect(faced[3]?.description).toBe('Firefly: faced 1 time');
        expect(countItems(totals, 'banned')[0]?.tip?.footer).toBe('banned in 3 matches');
    });
});

describe('Top N', () => {
    const list = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    it('cuts to n, or keeps all', () => {
        expect(topN(list, 5)).toEqual([1, 2, 3, 4, 5]);
        expect(topN(list, 'all')).toHaveLength(10);
        expect(topN([1, 2], 8)).toEqual([1, 2]);
    });
    it('matchups: the best half and the worst half; odd n gives one more best', () => {
        expect(bestAndWorst(list, 6)).toEqual([1, 2, 3, 8, 9, 10]);
        expect(bestAndWorst(list, 5)).toEqual([1, 2, 3, 9, 10]);
        expect(bestAndWorst(list, 1)).toEqual([1]);
        expect(bestAndWorst(list, 'all')).toEqual(list);
        expect(bestAndWorst([1, 2, 3], 8)).toEqual([1, 2, 3]);
    });
});

describe('rating history and recent form', () => {
    it('no rated match: no points and no columns', () => {
        const m = ratingModel([], { seasonId: 2, current, mode: 'all' });
        expect(m).toMatchObject({ points: [], columns: [], matches: 0 });
        expect(m.series).toEqual(['global', 'moc', 'as', 'aa']);
    });

    it('carries each mode forward; a mode with no row starts at its current rating; Global is the rounded mean', () => {
        // Input newest first, as the view sends it.
        const rows = [
            rated('as', 1000, 1021, 30),
            rated('moc', 1500, 1480, 20),
            rated('moc', 1480, 1500, 10),
        ];
        const m = ratingModel(rows, {
            seasonId: 2,
            current: { global: 0, moc: 1480, as: 1021, aa: 1700 },
            mode: 'all',
            dateText: day,
        });
        expect(m.matches).toBe(3);
        expect(m.points.map((p) => p.label)).toEqual(['Start', '1', '2', '3']);
        expect(m.points[0]?.values).toEqual({ moc: 1480, as: 1000, aa: 1700, global: 1393 });
        expect(m.points[1]?.values).toMatchObject({ moc: 1500, as: 1000, aa: 1700 });
        expect(m.points[3]?.values).toEqual({ moc: 1480, as: 1021, aa: 1700, global: 1400 });
        expect(m.titles).toEqual([
            'Before match 1',
            'Match 1 · MoC · Nov 1',
            'Match 2 · MoC · Nov 1',
            'Match 3 · AS · Nov 1',
        ]);
    });

    it('a mode never played starts at the starting rating; unknown ratings leave Global out', () => {
        const rows = [rated('moc', 1000, 1020, 1)];
        const known = ratingModel(rows, { seasonId: 2, current, mode: 'all' });
        expect(known.points[1]?.values).toMatchObject({ global: 1007, as: 1000, aa: 1000 });
        const unknown = ratingModel(rows, {
            seasonId: 2,
            current: { global: undefined, moc: undefined, as: undefined, aa: undefined },
            mode: 'all',
        });
        expect(unknown.points[1]?.values.global).toBeUndefined();
        expect(unknown.points[1]?.values.moc).toBe(1020);
    });

    it('drops other seasons, duplicates across pages and rows without a season; orders by time, then id', () => {
        const a = rated('moc', 1000, 1010, 5, { id: 9 });
        const b = rated('moc', 1010, 1030, 5, { id: 10 });
        const rows = [
            b,
            a,
            a,
            rated('moc', 1, 2, 1, { season: 1 }),
            rated('aa', 1, 2, 1, { season: undefined }),
        ];
        const m = ratingModel(rows, { seasonId: 2, current, mode: 'all' });
        expect(m.matches).toBe(2);
        expect(m.points.map((p) => p.values.moc)).toEqual([1000, 1010, 1030]);
    });

    it('keeps the newest 30 rated matches and the newest 18 changes, oldest first', () => {
        const rows = Array.from({ length: 35 }, (_, i) => rated('aa', 1000 + i, 1001 + i, i));
        const m = ratingModel(rows, { seasonId: 2, current, mode: 'all' });
        expect(m.matches).toBe(RATED_WINDOW);
        expect(m.points).toHaveLength(RATED_WINDOW + 1);
        expect(m.points[0]?.values.aa).toBe(1005);
        expect(m.columns).toHaveLength(FORM_COLUMNS);
        expect(m.columns[0]?.description).toBe('Match 13, AA: +1 MMR');
        expect(m.columns[FORM_COLUMNS - 1]?.tip).toEqual({
            title: 'Match 30 · AA',
            footer: '+1 MMR',
        });
    });

    it('recent form keeps a 0 change and writes losses with a real minus', () => {
        const rows = [rated('moc', 1000, 1000, 1), rated('moc', 1000, 988, 2)];
        const m = ratingModel(rows, { seasonId: 2, current, mode: 'all' });
        expect(m.columns.map((c) => c.value)).toEqual([0, -12]);
        expect(m.columns[1]?.description).toBe('Match 2, MoC: −12 MMR');
    });

    it('with a mode picked: only that mode’s line, no Global', () => {
        const rows = [rated('moc', 1000, 1020, 1), rated('as', 1000, 990, 2)];
        const m = ratingModel(rows, { seasonId: 2, current, mode: 'as' });
        expect(m.series).toEqual(['as']);
        expect(m.matches).toBe(1);
        expect(m.points.map((p) => p.values)).toEqual([{ as: 1000 }, { as: 990 }]);
    });
});
