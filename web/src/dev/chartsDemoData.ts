import type { BarItem } from '@/components/BarList/BarList';
import type { ColumnItem } from '@/components/ColumnChart/ColumnChart';
import type { LinePoint } from '@/components/LineChart/LineChart';
import { formatNumber, signed } from '@/lib/chartTicks';

/*
 * Dev only (S14.5d1): made-up sample data for the chart demo (`ChartsDemo.tsx`), shaped like the profile's stats
 * (tmp/profile/research-charts.md section 1): a light user, a heavy user, edge cases and nothing at all. Seeded, so
 * every load draws the same charts and screenshots compare.
 */

export type DemoData = 'light' | 'heavy' | 'edge' | 'empty';

export type Mode = 'moc' | 'as' | 'aa';
export const MODE_LABEL: Record<Mode, string> = { moc: 'MoC', as: 'AS', aa: 'AA' };

function mulberry(seed: number) {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

type Match = { mode: Mode; delta: number };

/** Rated matches, oldest first, and the starting rating per mode. */
function history(data: DemoData): { start: Record<Mode, number>; matches: Match[] } {
    if (data === 'empty') return { start: { moc: 1000, as: 1000, aa: 1000 }, matches: [] };
    if (data === 'edge') {
        // One rated match: the chart gets two points (before and after).
        return { start: { moc: 1000, as: 1000, aa: 1000 }, matches: [{ mode: 'moc', delta: 0 }] };
    }
    const rnd = mulberry(data === 'heavy' ? 7 : 3);
    const count = data === 'heavy' ? 30 : 5;
    const modes: Mode[] = data === 'heavy' ? ['moc', 'as', 'aa'] : ['moc', 'as'];
    const start: Record<Mode, number> =
        data === 'heavy' ? { moc: 1562, as: 1497, aa: 1610 } : { moc: 1000, as: 1000, aa: 1000 };
    const matches = Array.from({ length: count }, () => {
        const mode = modes[Math.floor(rnd() * modes.length)] as Mode;
        const win = rnd() < (data === 'heavy' ? 0.64 : 0.5);
        const size = 10 + Math.round(rnd() * 28);
        return { mode, delta: win ? size : -size };
    });
    if (data === 'light') (matches[2] as Match).delta = 0; // a match with no recorded winner
    return { start, matches };
}

/** The rating history: per mode the rating after each match (carried forward), Global the rounded mean. */
export function ratingPoints(data: DemoData): LinePoint[] {
    const { start, matches } = history(data);
    if (matches.length === 0) return [];
    const now = { ...start };
    const point = (key: string, label: string): LinePoint => ({
        key,
        label,
        values: {
            global: Math.round((now.moc + now.as + now.aa) / 3),
            moc: now.moc,
            as: now.as,
            aa: now.aa,
        },
    });
    const points = [point('start', 'Start')];
    matches.forEach((m, i) => {
        now[m.mode] += m.delta;
        points.push(point(`m${i + 1}`, String(i + 1)));
    });
    return points;
}

/** The newest 18 changes, oldest first. */
export function formColumns(data: DemoData): ColumnItem[] {
    const { matches } = history(data);
    const offset = Math.max(0, matches.length - 18);
    return matches.slice(offset).map((m, k) => {
        const n = offset + k + 1;
        const text = `${signed(m.delta)} MMR`;
        return {
            key: `m${n}`,
            value: m.delta,
            description: `Match ${n}, ${MODE_LABEL[m.mode]}: ${text}`,
            tip: { title: `Match ${n} · ${MODE_LABEL[m.mode]}`, footer: text },
        };
    });
}

const NAMES = [
    'Firefly,Kafka,Acheron,Ruan Mei,Robin,Aventurine,Bronya,Jingliu,Feixiao,Huohuo,Sparkle',
    'Black Swan,Boothill,Lingsha,Fu Xuan,Jiaoqiu,Gallagher,Pela,Silver Wolf,Tingyun,Herta',
    'The Herta,Rappa,Sunday,Fugue,Mydei,Tribbie,Castorice,Anaxa,Hyacine,Cipher,Phainon,Saber',
    'Archer,Hysilens,Cerydra,Evernight,Dan Heng,Imbibitor Lunae,March 7th,Welt,Himeko,Yanqing',
    'Clara,Seele,Blade,Jing Yuan,Luocha,Bailu,Gepard,Topaz & Numby,Argenti,Dr. Ratio,Xueyi',
    'Misha,Hanya,Guinaifen,Luka,Lynx,Asta',
]
    .join(',')
    .split(',');

const LONG = 'Trailblazer (Remembrance), the Galaxy Ranger';

/** Matches played per character with the win rate written beside the bar. */
export function topCharacters(data: DemoData): BarItem[] {
    if (data === 'empty') return [];
    const rnd = mulberry(11);
    const list =
        data === 'edge'
            ? [
                  { name: LONG, played: 4, rate: 50 },
                  { name: 'Firefly', played: 4, rate: 75 },
                  { name: 'Kafka', played: 1, rate: 0 },
              ]
            : (data === 'heavy' ? NAMES : NAMES.slice(0, 6)).map((name, i) => ({
                  name,
                  played:
                      data === 'heavy'
                          ? Math.max(1, Math.round(88 * 0.94 ** i))
                          : Math.max(1, 6 - i),
                  rate: 35 + Math.round(rnd() * 45),
              }));
    return list.map((c, i) => ({
        key: `c${i}`,
        name: c.name,
        value: c.played,
        valueText: `${c.rate}%`,
        description: `${c.name}: ${c.played} ${c.played === 1 ? 'match' : 'matches'}, ${c.rate}% win rate`,
        tip: {
            title: c.name,
            footer: `${c.played} ${c.played === 1 ? 'match' : 'matches'} · ${c.rate}% win`,
        },
    }));
}

/** Win rate against faced characters, best first; drawn as rate - 50. */
export function matchups(data: DemoData): BarItem[] {
    if (data === 'empty') return [];
    const rnd = mulberry(23);
    const list =
        data === 'edge'
            ? [
                  { name: 'Acheron', won: 3, of: 6 },
                  { name: LONG, won: 3, of: 3 },
                  { name: 'Kafka', won: 0, of: 3 },
              ]
            : (data === 'heavy' ? NAMES.slice(0, 44) : NAMES.slice(2, 6)).map((name) => {
                  const of =
                      data === 'heavy' ? 4 + Math.round(rnd() * 40) : 3 + Math.round(rnd() * 3);
                  return { name, won: Math.round(of * (0.25 + rnd() * 0.55)), of };
              });
    return list
        .map((m) => ({ ...m, rate: Math.round((m.won / m.of) * 100) }))
        .sort((a, b) => b.rate - a.rate || a.name.localeCompare(b.name))
        .map((m, i) => ({
            key: `v${i}`,
            name: m.name,
            value: m.rate - 50,
            valueText: `${m.rate}%`,
            description: `Against ${m.name}: ${m.rate}% win rate, ${m.won} of ${m.of} matches won`,
            tip: { title: `vs ${m.name}`, footer: `${m.rate}% win rate (${m.won} of ${m.of})` },
        }));
}

/** A ranked count (banned, faced). */
function counts(data: DemoData, seed: number, verb: (n: number) => string): BarItem[] {
    if (data === 'empty') return [];
    const rnd = mulberry(seed);
    const list =
        data === 'edge'
            ? [
                  { name: 'Aventurine', n: 2 },
                  { name: 'Ruan Mei', n: 2 },
                  { name: LONG, n: 2 },
              ]
            : (data === 'heavy' ? NAMES : NAMES.slice(4, 8))
                  .map((name) => ({
                      name,
                      n:
                          data === 'heavy'
                              ? Math.max(1, Math.round(rnd() ** 2 * 92))
                              : 1 + Math.round(rnd() * 3),
                  }))
                  .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    return list.map((c, i) => ({
        key: `b${i}`,
        name: c.name,
        value: c.n,
        valueText: formatNumber(c.n),
        description: `${c.name}: ${verb(c.n)}`,
        tip: { title: c.name, footer: verb(c.n) },
    }));
}

export const banned = (data: DemoData) =>
    counts(data, 31, (n) => `banned in ${n} ${n === 1 ? 'match' : 'matches'}`);

export const faced = (data: DemoData) =>
    counts(data, 41, (n) => `faced ${n} ${n === 1 ? 'time' : 'times'}`);

/** The best half and the worst half of a sorted matchup list (the mockup's "Top 6": three of each). */
export function bestAndWorst<T>(sorted: readonly T[], n: number): T[] {
    if (n >= sorted.length) return [...sorted];
    return [
        ...sorted.slice(0, Math.ceil(n / 2)),
        ...sorted.slice(sorted.length - Math.floor(n / 2)),
    ];
}
