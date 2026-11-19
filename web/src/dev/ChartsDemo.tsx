import { useEffect, useState } from 'react';
import { BarList } from '@/components/BarList/BarList';
import { ChartCard } from '@/components/ChartCard/ChartCard';
import { ColumnChart } from '@/components/ColumnChart/ColumnChart';
import { LineChart, type LineSeries } from '@/components/LineChart/LineChart';
import {
    SegmentedControl,
    type SegmentOption,
} from '@/components/SegmentedControl/SegmentedControl';
import { signed } from '@/lib/chartTicks';
import styles from './ChartsDemo.module.css';
import {
    banned,
    bestAndWorst,
    type DemoData,
    faced,
    formColumns,
    matchups,
    ratingPoints,
    topCharacters,
} from './chartsDemoData';

/*
 * Dev only (S14.5d1): the six profile charts on the shared chart parts with made-up data, and the switches for the
 * user's look questions (tmp/profile/research-charts.md section 6): L3 mode colours, L5 bar colours, L6 line shape,
 * L7 motion. The defaults are the user's rulings (A232: L3 A, L5 A, L6 A, L7 A); the other options stay for
 * comparison. "Loading" shows every chart's loading state over the heavy data. Opened at `/dev/charts` on the dev server: main.tsx renders it in place of the app behind
 * `import.meta.env.DEV`, so a production build drops it (its marker `hsr-dev-chart-demo` must not appear in
 * web/dist, check:patterns gate 3). No connection, no subscription. The switches live in the address
 * (`?data=heavy&l3=B&l5=B&l6=A&l7=A`), so a screenshot can be taken of any combination.
 */

const DEMO_MARK = 'hsr-dev-chart-demo';

type Choice = {
    data: DemoData | 'loading';
    l3: 'A' | 'B' | 'C';
    l5: 'A' | 'B';
    l6: 'A' | 'B';
    l7: 'A' | 'B';
};

/** The user's rulings are the defaults (A232: mockup colours for lines and bars, smooth lines, motion on). */
const DEFAULTS: Choice = { data: 'heavy', l3: 'A', l5: 'A', l6: 'A', l7: 'A' };

const OPTIONS = {
    data: ['light', 'heavy', 'edge', 'empty', 'loading'],
    l3: ['A', 'B', 'C'],
    l5: ['A', 'B'],
    l6: ['A', 'B'],
    l7: ['A', 'B'],
} as const;

function readChoice(): Choice {
    const params = new URLSearchParams(window.location.search);
    const pick = <K extends keyof Choice>(key: K): Choice[K] => {
        const value = params.get(key);
        return (OPTIONS[key] as readonly string[]).includes(value ?? '')
            ? (value as Choice[K])
            : DEFAULTS[key];
    };
    return { data: pick('data'), l3: pick('l3'), l5: pick('l5'), l6: pick('l6'), l7: pick('l7') };
}

const opts = <const V extends string>(
    pairs: readonly (readonly [V, string])[],
): SegmentOption<V>[] => pairs.map(([value, label]) => ({ value, label }));

const SERIES: LineSeries[] = [
    {
        key: 'global',
        label: 'Global',
        color: 'var(--demo-line-global)',
        emphasis: true,
        fill: true,
    },
    { key: 'moc', label: 'MoC', color: 'var(--demo-line-moc)' },
    { key: 'as', label: 'AS', color: 'var(--demo-line-as)', dash: true },
    { key: 'aa', label: 'AA', color: 'var(--demo-line-aa)' },
];

type TopN = '5' | '6' | '8' | 'all';

function TopSelect({
    label,
    value,
    first,
    onChange,
}: {
    label: string;
    value: TopN;
    first: '5' | '6';
    onChange: (v: TopN) => void;
}) {
    return (
        <select
            className={styles.topN}
            aria-label={label}
            value={value}
            onChange={(e) => onChange(e.target.value as TopN)}
        >
            <option value={first}>Top {first}</option>
            <option value="8">Top 8</option>
            <option value="all">All</option>
        </select>
    );
}

const cut = <T,>(items: readonly T[], n: TopN) =>
    n === 'all' ? [...items] : items.slice(0, Number(n));

export default function ChartsDemo() {
    const [choice, setChoice] = useState<Choice>(readChoice);
    const [run, setRun] = useState(0);
    const [top, setTop] = useState<Record<'chars' | 'matchups' | 'banned' | 'faced', TopN>>({
        chars: '8',
        matchups: '8',
        banned: '8',
        faced: '8',
    });

    useEffect(() => {
        const params = new URLSearchParams(choice as Record<string, string>);
        window.history.replaceState(null, '', `${window.location.pathname}?${params}`);
        document.title = 'Chart demo (dev)';
    }, [choice]);

    const set =
        <K extends keyof Choice>(key: K) =>
        (value: Choice[K]) => {
            setChoice((c) => ({ ...c, [key]: value }));
            // L7 and L6 show on first draw: draw again.
            if (key === 'l7' || key === 'l6' || key === 'data') setRun((r) => r + 1);
        };

    // "Loading": the heavy data behind each chart's `loading` state (the frame must match the drawn one).
    const loading = choice.data === 'loading';
    const data: DemoData = loading ? 'heavy' : (choice.data as DemoData);
    const motion = choice.l7 === 'A';
    const shape = choice.l6 === 'A' ? 'smooth' : 'straight';
    const points = ratingPoints(data);
    const form = formColumns(data);
    const allMatchups = matchups(data);
    const matchupsShown =
        top.matchups === 'all' ? allMatchups : bestAndWorst(allMatchups, Number(top.matchups));

    return (
        <main className={styles.demo} data-demo={DEMO_MARK} data-l3={choice.l3} data-l5={choice.l5}>
            <header className={styles.head}>
                <h1 className={styles.title}>Chart demo</h1>
                <p className={styles.note}>
                    Dev only. Made-up data; the profile's six charts on the shared chart parts. Each
                    switch is a look question for the user.
                </p>
                <div className={styles.switches}>
                    <SegmentedControl
                        label="Data"
                        value={choice.data}
                        onChange={set('data')}
                        options={opts([
                            ['light', 'Light'],
                            ['heavy', 'Heavy'],
                            ['edge', 'Edge'],
                            ['empty', 'Empty'],
                            ['loading', 'Loading'],
                        ])}
                    />
                    <SegmentedControl
                        label="L3 Colours"
                        value={choice.l3}
                        onChange={set('l3')}
                        options={opts([
                            ['A', 'A Mockup'],
                            ['B', 'B Modes'],
                            ['C', 'C Adjusted'],
                        ])}
                    />
                    <SegmentedControl
                        label="L5 Bars"
                        value={choice.l5}
                        onChange={set('l5')}
                        options={opts([
                            ['A', 'A Mockup'],
                            ['B', 'B Iris + gold'],
                        ])}
                    />
                    <SegmentedControl
                        label="L6 Line"
                        value={choice.l6}
                        onChange={set('l6')}
                        options={opts([
                            ['A', 'A Smooth'],
                            ['B', 'B Straight'],
                        ])}
                    />
                    <SegmentedControl
                        label="L7 Motion"
                        value={choice.l7}
                        onChange={set('l7')}
                        options={opts([
                            ['A', 'A Grow'],
                            ['B', 'B None'],
                        ])}
                    />
                    <button
                        type="button"
                        className={styles.replay}
                        onClick={() => setRun((r) => r + 1)}
                    >
                        Draw again
                    </button>
                </div>
            </header>

            <div className={styles.grid} key={run}>
                <ChartCard
                    wide
                    title="Rating history"
                    subtitle={`Per-match MMR — Global + modes · last ${Math.max(0, points.length - 1)} ranked matches`}
                >
                    <LineChart
                        label="Rating history"
                        xTitle="Match"
                        series={SERIES}
                        points={points}
                        empty="No ranked matches this season yet."
                        tipTitle={(p) => (p.key === 'start' ? 'Start' : `Match ${p.label}`)}
                        shape={shape}
                        motion={motion}
                        loading={loading}
                    />
                </ChartCard>
                {data === 'edge' && (
                    <ChartCard wide title="One point" subtitle="A single x value: dots, no line">
                        <LineChart
                            label="One point"
                            xTitle="Match"
                            series={SERIES}
                            points={points.slice(-1)}
                            empty="No ranked matches this season yet."
                            shape={shape}
                            motion={motion}
                            loading={loading}
                        />
                    </ChartCard>
                )}
                <ChartCard
                    wide
                    title="Recent form"
                    subtitle={`Rating change over the last ${form.length} ranked matches`}
                >
                    <ColumnChart
                        label="Rating change per match, oldest first"
                        columns={form}
                        empty="No ranked matches this season yet."
                        formatTick={signed}
                        motion={motion}
                        loading={loading}
                    />
                </ChartCard>
                <ChartCard
                    title="Top characters"
                    subtitle={'Matches played · win rate labeled'}
                    action={
                        <TopSelect
                            label="Top characters to show"
                            first="5"
                            value={top.chars}
                            onChange={(v) => setTop((t) => ({ ...t, chars: v }))}
                        />
                    }
                >
                    <BarList
                        label="Top characters by matches played"
                        items={cut(topCharacters(data), top.chars)}
                        empty="No matches for these filters."
                        color="var(--demo-bar-top)"
                        maxVisibleRows={8}
                        motion={motion}
                        loading={loading}
                    />
                </ChartCard>
                <ChartCard
                    title="Best & worst matchups"
                    subtitle="Your win rate vs faced characters, centered on 50%"
                    action={
                        <TopSelect
                            label="Matchups to show"
                            first="6"
                            value={top.matchups}
                            onChange={(v) => setTop((t) => ({ ...t, matchups: v }))}
                        />
                    }
                >
                    <BarList
                        label="Win rate against faced characters, best first"
                        items={matchupsShown}
                        empty="Not enough matches against any character yet."
                        diverging
                        formatTick={(v) => `${50 + v}%`}
                        maxVisibleRows={8}
                        motion={motion}
                        loading={loading}
                    />
                </ChartCard>
                <ChartCard
                    title="Most-banned targets"
                    subtitle="Characters banned in your matches"
                    action={
                        <TopSelect
                            label="Banned targets to show"
                            first="5"
                            value={top.banned}
                            onChange={(v) => setTop((t) => ({ ...t, banned: v }))}
                        />
                    }
                >
                    <BarList
                        label="Most-banned characters"
                        items={cut(banned(data), top.banned)}
                        empty="No bans in these matches."
                        color="var(--demo-bar-banned)"
                        maxVisibleRows={8}
                        motion={motion}
                        loading={loading}
                    />
                </ChartCard>
                <ChartCard
                    title="Most-faced characters"
                    subtitle="Characters you meet most on the enemy side"
                    action={
                        <TopSelect
                            label="Faced opponents to show"
                            first="5"
                            value={top.faced}
                            onChange={(v) => setTop((t) => ({ ...t, faced: v }))}
                        />
                    }
                >
                    <BarList
                        label="Most-faced characters"
                        items={cut(faced(data), top.faced)}
                        empty="No opponents in these matches."
                        color="var(--demo-bar-faced)"
                        maxVisibleRows={8}
                        motion={motion}
                        loading={loading}
                    />
                </ChartCard>
            </div>
        </main>
    );
}
