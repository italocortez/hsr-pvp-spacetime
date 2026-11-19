import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider,
} from '@tanstack/react-router';
import { useMemo } from 'react';
import { ProfileSubview } from '@/pages/profile/ProfileSubview';
import { type GroupState, StatsDashboard, type StatsData } from '@/pages/profile/StatsDashboard';
import { useStatsControls } from '@/pages/profile/useStatsControls';
import styles from './StatsDemo.module.css';
import { DEMO_NAMES, DEMO_SEASON, type StatsFixture, statsRows } from './statsDemoData';

/*
 * Dev only (S14.5d2): the profile's stats view (the real `ProfileSubview` bar and `StatsDashboard`) on made-up view rows,
 * since an agent cannot play matches. Opened at `/dev/stats` on the dev server: main.tsx renders it in place of the app
 * behind `import.meta.env.DEV`, so a production build drops it (its marker `hsr-dev-stats-demo` must not appear in
 * web/dist, check:patterns gate 3). No connection, no subscription; a memory router gives the bar's link its context.
 *
 * Address parameters: `data` = heavy (default) | light | empty | guest (casual rows only; the rating charts' guest
 * sentence) | ties (the light user with matchups whose rates tie at different game counts); `state` = ready (default) | loading (every group loading); `fail` = a comma list of groups that failed
 * (`players`, `characters`, `history`, or `all`); `names=failed` (the reference set failed: stored names); `motion=0`.
 * Example: `/dev/stats?data=light`, `/dev/stats?fail=characters`, `/dev/stats?state=loading`.
 */

const DEMO_MARK = 'hsr-dev-stats-demo';

const LINKS: readonly (readonly [string, string])[] = [
    ['heavy', '?data=heavy'],
    ['light', '?data=light'],
    ['empty', '?data=empty'],
    ['guest', '?data=guest'],
    ['matchup ties', '?data=ties'],
    ['loading', '?state=loading'],
    ['fail tiles', '?fail=players'],
    ['fail characters', '?fail=characters'],
    ['fail history', '?fail=history'],
    ['fail all', '?fail=all'],
    ['names failed', '?data=light&names=failed'],
];

function readParams() {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('data');
    const guest = raw === 'guest';
    const data: StatsFixture =
        raw === 'light' || raw === 'empty' || raw === 'ties' ? raw : guest ? 'light' : 'heavy';
    const fail = new Set((params.get('fail') ?? '').split(',').filter(Boolean));
    return {
        data,
        guest,
        loading: params.get('state') === 'loading',
        fail: (group: string) => fail.has(group) || fail.has('all'),
        namesFailed: params.get('names') === 'failed',
        motion: params.get('motion') !== '0',
    };
}

function DemoBody() {
    const p = useMemo(readParams, []);
    const controls = useStatsControls();
    const rows = useMemo(() => statsRows(p.data, p.guest), [p.data, p.guest]);
    const nameOf = useMemo(
        () => (p.namesFailed ? () => undefined : (key: string) => DEMO_NAMES.get(key)),
        [p.namesFailed],
    );
    const state = (group: string): GroupState =>
        p.fail(group) ? 'failed' : p.loading ? 'loading' : 'ready';
    const data: StatsData = {
        seasonId: DEMO_SEASON,
        players: { state: state('players'), rows: rows.players },
        characters: { state: state('characters'), rows: rows.characters, nameOf },
        history: {
            state: p.guest && !p.fail('history') ? 'guest' : state('history'),
            rows: rows.history,
            current: rows.current,
        },
    };
    const here = window.location.search || '?data=heavy';

    return (
        <div className={styles.demo} data-demo={DEMO_MARK}>
            <header className={styles.head}>
                <p className={styles.kicker}>Dev only · S14.5d2 fixture</p>
                <nav className={styles.nav} aria-label="Fixture states">
                    {LINKS.map(([name, query]) => (
                        <a
                            key={name}
                            href={query}
                            aria-current={query === here ? 'page' : undefined}
                        >
                            {name}
                        </a>
                    ))}
                </nav>
            </header>
            <main className={styles.main}>
                <ProfileSubview kind="stats">
                    <StatsDashboard data={data} controls={controls} motion={p.motion} />
                </ProfileSubview>
            </main>
        </div>
    );
}

const rootRoute = createRootRoute({ component: DemoBody });
const router = createRouter({
    routeTree: rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: '/' })]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
});

export default function StatsDemo() {
    // The app's registered router type is not this one; the demo needs only the context.
    return <RouterProvider router={router as never} />;
}
