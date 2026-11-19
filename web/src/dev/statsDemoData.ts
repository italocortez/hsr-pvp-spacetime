import type { MmrHistory, MyCharacterStatRow, MyPlayerStatRow } from '@bindings/types';
import type { MmrSummary, ModeKey } from '@/pages/profile/profileModel';
import { MODE_TAG } from '@/pages/profile/profileModel';
import { DEMO_CHARACTERS } from './rosterDemoData';

/*
 * Dev only (S14.5d2): made-up view rows for the stats view's fixture (`StatsDemo.tsx`), shaped exactly as the three
 * views send them (`view_my_player_stats`, `view_my_character_stats`, `view_my_mmr_history`), so the real model and
 * dashboard read them. Seeded: every load draws the same charts. Season 2 is the active one; season 1 rows are mixed
 * in to show they are left out (A231 item 19). The light user also has one character the reference set lacks
 * (`mystery_unit`: its stored name is shown).
 */

export type StatsFixture = 'light' | 'heavy' | 'empty' | 'ties';

/** A timestamp as the SDK's rows carry it (the model reads `microsSinceUnixEpoch` only). */
const at = (us: bigint) => ({ microsSinceUnixEpoch: us }) as unknown as MmrHistory['createdDate'];

export const DEMO_SEASON = 2;
const INITIAL = 1000;

function mulberry(seed: number) {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const MODES: ModeKey[] = ['moc', 'as', 'aa'];
const DRAFTS = ['Classic', 'Auction'] as const;
const TYPES = ['Ranked', 'Casual'] as const;
const SIZES = [1, 2] as const;

type Key = {
    gameMode: MyPlayerStatRow['gameMode'];
    draftMode: MyPlayerStatRow['draftMode'];
    matchType: MyPlayerStatRow['matchType'];
    teamSize: number;
};

function keysOf(modes: readonly ModeKey[], drafts: readonly string[], sizes: readonly number[]) {
    const keys: Key[] = [];
    for (const m of modes)
        for (const d of drafts)
            for (const t of TYPES)
                for (const s of sizes)
                    keys.push({
                        gameMode: { tag: MODE_TAG[m] } as Key['gameMode'],
                        draftMode: { tag: d } as Key['draftMode'],
                        matchType: { tag: t } as Key['matchType'],
                        teamSize: s,
                    });
    return keys;
}

/** The display names the fixture's "reference set" knows. */
export const DEMO_NAMES: ReadonlyMap<string, string> = new Map(
    DEMO_CHARACTERS.map((c) => [c.name, c.displayName]),
);

export type StatsRows = {
    players: MyPlayerStatRow[];
    characters: MyCharacterStatRow[];
    history: MmrHistory[];
    current: MmrSummary;
};

/**
 * The matchup tie case (review S1 of S14.5d2): the light user, with the character rows replaced by matchups whose
 * rates tie with different game counts. Top 6 must keep the 100% of 5 games and the 0% of 5 games at the two ends.
 */
const TIES: readonly (readonly [number, number])[] = [
    [1, 1],
    [5, 5],
    [2, 2],
    [3, 4],
    [1, 2],
    [0, 1],
    [0, 1],
    [0, 2],
    [0, 5],
];

function tieRows(): MyCharacterStatRow[] {
    const k = keysOf(['moc'], ['Classic'], [1])[0] as Key;
    return TIES.map(([won, games], i) => ({
        characterName: (DEMO_CHARACTERS[i] as { name: string }).name,
        ...k,
        seasonId: DEMO_SEASON,
        matchesPlayed: 0,
        wins: 0,
        losses: 0,
        timesBannedInMatch: 0,
        timesFaced: games,
        winsAgainst: won,
        lossesAgainst: games - won,
    })) as MyCharacterStatRow[];
}

export function statsRows(kind: StatsFixture, guest = false): StatsRows {
    if (kind === 'ties') return { ...statsRows('light', guest), characters: tieRows() };
    const empty: StatsRows = {
        players: [],
        characters: [],
        history: [],
        current: { global: INITIAL, moc: INITIAL, as: INITIAL, aa: INITIAL },
    };
    if (kind === 'empty') return empty;
    const heavy = kind === 'heavy';
    const rnd = mulberry(heavy ? 7 : 3);
    // A guest plays casual only: no ranked rows, no rating history.
    const keys = keysOf(
        heavy ? MODES : ['moc', 'as'],
        heavy ? DRAFTS : ['Classic'],
        heavy ? SIZES : [1],
    ).filter((k) => !guest || k.matchType.tag === 'Casual');

    const players: MyPlayerStatRow[] = keys.map((k) => {
        const played = heavy ? 6 + Math.round(rnd() * 40) : 1 + Math.round(rnd() * 3);
        const wins = Math.round(played * (0.35 + rnd() * 0.4));
        return {
            ...k,
            seasonId: DEMO_SEASON,
            matchesPlayed: played,
            wins,
            losses: played - wins,
            matchesSpectated: Math.round(rnd() * 3),
        } as MyPlayerStatRow;
    });
    // A past season's row: never counted.
    players.push({
        ...(keys[0] as Key),
        seasonId: 1,
        matchesPlayed: 500,
        wins: 500,
        losses: 0,
        matchesSpectated: 0,
    } as MyPlayerStatRow);

    const pool = (heavy ? DEMO_CHARACTERS : DEMO_CHARACTERS.slice(0, 6)).map((c) => c.name);
    const names = heavy ? pool : [...pool, 'mystery_unit'];
    const characters: MyCharacterStatRow[] = [];
    names.forEach((name, i) => {
        const weight = heavy ? 0.94 ** i : 1;
        for (const k of heavy ? keys.filter((_, j) => (i + j) % 3 === 0) : keys) {
            const played = Math.round(rnd() * (heavy ? 12 : 2) * weight);
            const wins = Math.round(played * (0.3 + rnd() * 0.45));
            const faced = Math.round(rnd() * (heavy ? 10 : 2));
            const winsAgainst = Math.round(faced * (0.25 + rnd() * 0.5));
            characters.push({
                characterName: name,
                ...k,
                seasonId: DEMO_SEASON,
                matchesPlayed: played,
                wins,
                losses: played - wins,
                timesBannedInMatch: Math.round(rnd() ** 2 * (heavy ? 9 : 2)),
                timesFaced: faced,
                winsAgainst,
                lossesAgainst: faced - winsAgainst,
            } as MyCharacterStatRow);
        }
    });
    characters.push({
        characterName: pool[0] as string,
        ...(keys[0] as Key),
        seasonId: 1,
        matchesPlayed: 999,
        wins: 0,
        losses: 999,
        timesBannedInMatch: 999,
        timesFaced: 999,
        winsAgainst: 0,
        lossesAgainst: 999,
    } as MyCharacterStatRow);

    if (guest) return { ...empty, players, characters };

    // The rating history: rated matches, each a row of its mode, chained per mode; one more ranked match a day.
    const count = heavy ? 30 : 5;
    const modes: ModeKey[] = heavy ? MODES : ['moc', 'as'];
    const rating: Record<ModeKey, number> = heavy
        ? { moc: 1562, as: 1497, aa: 1610 }
        : { moc: INITIAL, as: INITIAL, aa: INITIAL };
    const day = 86_400_000_000n;
    const start = 1_793_000_000_000_000n;
    const history: MmrHistory[] = [];
    for (let i = 0; i < count; i++) {
        const mode = modes[Math.floor(rnd() * modes.length)] as ModeKey;
        const win = rnd() < (heavy ? 0.64 : 0.5);
        const size = 10 + Math.round(rnd() * 28);
        const delta = !heavy && i === 2 ? 0 : win ? size : -size;
        const previous = rating[mode];
        rating[mode] = Math.max(0, previous + delta);
        history.push({
            id: 100 + i * 3,
            userId: 7,
            gameMode: { tag: MODE_TAG[mode] } as MmrHistory['gameMode'],
            matchHistoryId: 500 + i,
            previousRating: previous,
            newRating: rating[mode],
            delta,
            seasonId: DEMO_SEASON,
            createdById: 0,
            createdDate: at(start + BigInt(i) * day),
            lastModifiedById: 0,
            lastModifiedDate: at(start + BigInt(i) * day),
        });
    }
    // A past season's row (the pages are not scoped to a season): left out.
    history.push({
        ...(history[0] as MmrHistory),
        id: 7,
        seasonId: 1,
        previousRating: 900,
        newRating: 2400,
        delta: 1500,
        createdDate: at(start - 40n * day),
    });

    const current = {
        moc: rating.moc,
        as: rating.as,
        aa: rating.aa,
        global: Math.round((rating.moc + rating.as + rating.aa) / 3),
    };
    return { players, characters, history, current };
}
