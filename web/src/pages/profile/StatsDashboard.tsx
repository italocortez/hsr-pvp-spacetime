import type { MmrHistory, MyCharacterStatRow, MyPlayerStatRow } from '@bindings/types';
import { useMemo } from 'react';
import { BarList } from '@/components/BarList/BarList';
import { ChartCard } from '@/components/ChartCard/ChartCard';
import { ColumnChart } from '@/components/ColumnChart/ColumnChart';
import { LineChart, type LineSeries } from '@/components/LineChart/LineChart';
import {
    SegmentedControl,
    type SegmentOption,
} from '@/components/SegmentedControl/SegmentedControl';
import { StatTile, StatTiles } from '@/components/StatTile/StatTile';
import { TopNSelect } from '@/components/TopNSelect/TopNSelect';
import { signed, symmetricRange } from '@/lib/chartTicks';
import { type MmrSummary, MODE_KEYS, type ModeKey } from './profileModel';
import styles from './StatsDashboard.module.css';
import {
    bestAndWorst,
    characterTotals,
    countItems,
    type DraftFilter,
    type MatchFilter,
    type ModeFilter,
    matchupItems,
    ofSeason,
    type RatingSeriesKey,
    rateText,
    ratingModel,
    type TeamFilter,
    type TopN,
    topCharacterItems,
    topN,
    winRates,
} from './statsModel';
import { STATS_TEXT as TEXT } from './statsText';
import type { StatsControls } from './useStatsControls';

/*
 * The profile's stats dashboard (S14.5d2), presentational: the four filters, the summary tiles and the six charts, from
 * the rows it is given (the live view `StatsView` subscribes them; the dev fixture `/dev/stats` passes made-up rows).
 * Every number comes from `statsModel.ts`; this file only lays the parts out (the mockup's order: rating history and
 * recent form wide, then top characters, matchups, most banned, most faced).
 *
 * Each data group has its own state, so one failed subscription stalls only its own cards: the tiles
 * (`view_my_player_stats`), the four ranked charts (`view_my_character_stats` and the reference set's names), the
 * two rating charts (`view_my_mmr_history`; for a guest, who plays casual matches only, a sentence instead).
 * Colours (A232): the mockup's, set as custom properties in the module (rating lines, count bars); the matchups and
 * the recent form take the chart theme's gain and loss colours.
 */

export type GroupState = 'loading' | 'ready' | 'failed';

export type StatsData = {
    seasonId: number;
    players: { state: GroupState; rows: readonly MyPlayerStatRow[] };
    characters: {
        state: GroupState;
        rows: readonly MyCharacterStatRow[];
        /** The reference set's display name; undefined for a character it lacks (the stored name is shown). */
        nameOf: (key: string) => string | undefined;
    };
    history: {
        state: GroupState | 'guest';
        rows: readonly MmrHistory[];
        /** The rail's per-mode ratings (a mode with no row in the window starts there). */
        current: MmrSummary;
    };
};

const SERIES: Record<RatingSeriesKey, LineSeries> = {
    global: {
        key: 'global',
        label: TEXT.global,
        color: 'var(--stats-line-global)',
        emphasis: true,
        fill: true,
    },
    moc: { key: 'moc', label: TEXT.modeShort.moc, color: 'var(--stats-line-moc)' },
    // The dashed line (A232 item 1): AS and AA are close for colour-blind readers.
    as: { key: 'as', label: TEXT.modeShort.as, color: 'var(--stats-line-as)', dash: true },
    aa: { key: 'aa', label: TEXT.modeShort.aa, color: 'var(--stats-line-aa)' },
};

const opts = <V extends string>(
    pairs: readonly (readonly [V, string, string?])[],
): SegmentOption<V>[] => pairs.map(([value, label, ariaLabel]) => ({ value, label, ariaLabel }));

const MATCH_OPTIONS = opts<MatchFilter>([
    ['all', TEXT.all],
    ['ranked', TEXT.ranked],
    ['casual', TEXT.casual],
]);
const DRAFT_OPTIONS = opts<DraftFilter>([
    ['all', TEXT.all],
    ['classic', TEXT.classic],
    ['auction', TEXT.auction],
]);
const TEAM_OPTIONS = opts<TeamFilter>([
    ['all', TEXT.all],
    ['1v1', TEXT.oneVsOne, TEXT.oneVsOneName],
    ['xvx', TEXT.teamVsTeam, TEXT.teamVsTeamName],
]);
const MODE_OPTIONS = opts<ModeFilter>([
    ['all', TEXT.all],
    ...MODE_KEYS.map((k) => [k, TEXT.modeShort[k], TEXT.modeName[k]] as const),
]);

/** Rows shown before a ranked chart scrolls (the mockup's 300px box at 34px a row). */
const VISIBLE_ROWS = 8;

/**
 * The matchup axis: a fixed 0% to 100%, centred on 50% (orchestrator's choice on review M3). Never clips, and a bar's
 * length means the same rate for every player and under every filter.
 */
const MATCHUP_RANGE = symmetricRange(50, 1);

/** The placeholder and reserved height of a ranked chart: its Top N, at most the visible rows. */
const reservedRows = (n: TopN) => (n === 'all' ? VISIBLE_ROWS : Math.min(n, VISIBLE_ROWS));

export function StatsDashboard({
    data,
    controls,
    motion = true,
}: {
    data: StatsData;
    controls: StatsControls;
    motion?: boolean;
}) {
    const { filters, setFilter, top, setTop } = controls;
    const { seasonId, players, characters, history } = data;

    const rates = useMemo(
        () => winRates(ofSeason(players.rows, seasonId), filters),
        [players.rows, seasonId, filters],
    );

    const charts = useMemo(() => {
        const totals = characterTotals(
            ofSeason(characters.rows, seasonId),
            filters,
            characters.nameOf,
        );
        return {
            top: topCharacterItems(totals),
            matchups: matchupItems(totals),
            banned: countItems(totals, 'banned'),
            faced: countItems(totals, 'faced'),
        };
    }, [characters.rows, characters.nameOf, seasonId, filters]);

    const rating = useMemo(
        () =>
            ratingModel(history.rows, {
                seasonId,
                current: history.current,
                mode: filters.mode,
            }),
        [history.rows, history.current, seasonId, filters.mode],
    );

    // The rating charts: a guest's sentence, the Casual filter's sentence, a failure, or the data.
    const ratingMessage =
        history.state === 'guest'
            ? TEXT.guestRated
            : filters.match === 'casual'
              ? TEXT.casualOnly
              : history.state === 'failed'
                ? TEXT.failed
                : TEXT.noRated;
    const ratingShown = history.state === 'ready' && filters.match !== 'casual';
    const ratingLoading = history.state === 'loading' && filters.match !== 'casual';
    const points = ratingShown ? rating.points : [];
    const columns = ratingShown ? rating.columns : [];
    const matches = ratingShown ? rating.matches : 0;
    const filtersNote =
        filters.draft !== 'all' || filters.team !== 'all' ? ` · ${TEXT.ratingFiltersNote}` : '';
    const ratingSub =
        (filters.mode === 'all'
            ? TEXT.ratingSub(matches)
            : TEXT.ratingSubMode(TEXT.modeShort[filters.mode], matches)) + filtersNote;

    const charState = characters.state;
    const charLoading = charState === 'loading';
    const charMessage = (empty: string) => (charState === 'failed' ? TEXT.failed : empty);
    const charItems = <T,>(items: readonly T[]) => (charState === 'ready' ? items : []);

    const tileValue = (key: 'global' | ModeKey) =>
        players.state === 'ready' ? rateText(rates[key]) : players.state === 'loading' ? '…' : '—';
    // While loading, the note line is held by a hidden space, so nothing below moves when the rows arrive.
    const tileNote = (key: 'global' | ModeKey) =>
        players.state === 'ready' ? (
            TEXT.tileNote(rates[key].wins, rates[key].played)
        ) : players.state === 'loading' ? (
            <span aria-hidden="true">{' '}</span>
        ) : undefined;

    return (
        <div className={styles.stats}>
            <div className={styles.filters}>
                <SegmentedControl
                    label={TEXT.match}
                    options={MATCH_OPTIONS}
                    value={filters.match}
                    onChange={(v) => setFilter('match', v)}
                />
                <SegmentedControl
                    label={TEXT.draft}
                    options={DRAFT_OPTIONS}
                    value={filters.draft}
                    onChange={(v) => setFilter('draft', v)}
                />
                <SegmentedControl
                    label={TEXT.team}
                    options={TEAM_OPTIONS}
                    value={filters.team}
                    onChange={(v) => setFilter('team', v)}
                />
                <SegmentedControl
                    label={TEXT.mode}
                    options={MODE_OPTIONS}
                    value={filters.mode}
                    onChange={(v) => setFilter('mode', v)}
                />
            </div>

            <div className={styles.tiles}>
                <StatTiles label={TEXT.tilesLabel}>
                    <StatTile
                        label={TEXT.globalRate}
                        value={tileValue('global')}
                        note={tileNote('global')}
                        accent
                        busy={players.state === 'loading'}
                    />
                    {MODE_KEYS.map((k) => (
                        <StatTile
                            key={k}
                            label={TEXT.modeRate(TEXT.modeShort[k])}
                            value={tileValue(k)}
                            note={tileNote(k)}
                            busy={players.state === 'loading'}
                        />
                    ))}
                </StatTiles>
                {players.state === 'failed' && <p className={styles.note}>{TEXT.tilesFailed}</p>}
            </div>

            <div className={styles.grid}>
                <ChartCard wide title={TEXT.ratingTitle} subtitle={ratingSub}>
                    <LineChart
                        label={TEXT.ratingLabel}
                        xTitle={TEXT.ratingX}
                        series={rating.series.map((k) => SERIES[k])}
                        points={points}
                        empty={ratingMessage}
                        loading={ratingLoading}
                        loadingText={TEXT.loading}
                        tipTitle={(_p, i) => rating.titles[i] ?? ''}
                        motion={motion}
                    />
                </ChartCard>
                <ChartCard
                    wide
                    title={TEXT.formTitle}
                    subtitle={
                        <span className={styles.formSub}>
                            {TEXT.formSub(columns.length) + filtersNote}
                        </span>
                    }
                >
                    <ColumnChart
                        label={TEXT.formLabel}
                        columns={columns}
                        empty={ratingMessage}
                        loading={ratingLoading}
                        loadingText={TEXT.loading}
                        formatTick={signed}
                        motion={motion}
                    />
                </ChartCard>
                <ChartCard
                    title={TEXT.topTitle}
                    subtitle={TEXT.topSub}
                    action={
                        <TopNSelect
                            label={TEXT.topSelect}
                            value={top.characters}
                            options={[5, 8]}
                            onChange={(v) => setTop('characters', v)}
                            allLabel={TEXT.all}
                            optionLabel={TEXT.top}
                        />
                    }
                >
                    <BarList
                        label={TEXT.topLabel}
                        items={charItems(topN(charts.top, top.characters))}
                        empty={charMessage(TEXT.noTop)}
                        loading={charLoading}
                        loadingText={TEXT.loading}
                        color="var(--stats-bar-top)"
                        maxVisibleRows={VISIBLE_ROWS}
                        placeholderRows={reservedRows(top.characters)}
                        motion={motion}
                    />
                </ChartCard>
                <ChartCard
                    title={TEXT.matchupTitle}
                    subtitle={
                        <>
                            {TEXT.matchupSub}
                            <span className={styles.matchupGames}>{TEXT.matchupSubGames}</span>
                        </>
                    }
                    className={styles.matchups}
                    action={
                        <TopNSelect
                            label={TEXT.matchupSelect}
                            value={top.matchups}
                            options={[6, 8]}
                            onChange={(v) => setTop('matchups', v)}
                            allLabel={TEXT.all}
                            optionLabel={TEXT.top}
                        />
                    }
                >
                    <BarList
                        label={TEXT.matchupLabel}
                        items={charItems(bestAndWorst(charts.matchups, top.matchups))}
                        empty={charMessage(TEXT.noMatchups)}
                        loading={charLoading}
                        loadingText={TEXT.loading}
                        diverging
                        range={MATCHUP_RANGE}
                        formatTick={(v) => `${50 + v}%`}
                        maxVisibleRows={VISIBLE_ROWS}
                        placeholderRows={reservedRows(top.matchups)}
                        motion={motion}
                    />
                </ChartCard>
                <ChartCard
                    title={TEXT.bannedTitle}
                    subtitle={TEXT.bannedSub}
                    action={
                        <TopNSelect
                            label={TEXT.bannedSelect}
                            value={top.banned}
                            options={[5, 8]}
                            onChange={(v) => setTop('banned', v)}
                            allLabel={TEXT.all}
                            optionLabel={TEXT.top}
                        />
                    }
                >
                    <BarList
                        label={TEXT.bannedLabel}
                        items={charItems(topN(charts.banned, top.banned))}
                        empty={charMessage(TEXT.noBanned)}
                        loading={charLoading}
                        loadingText={TEXT.loading}
                        color="var(--stats-bar-banned)"
                        maxVisibleRows={VISIBLE_ROWS}
                        placeholderRows={reservedRows(top.banned)}
                        motion={motion}
                    />
                </ChartCard>
                <ChartCard
                    title={TEXT.facedTitle}
                    subtitle={TEXT.facedSub}
                    action={
                        <TopNSelect
                            label={TEXT.facedSelect}
                            value={top.faced}
                            options={[5, 8]}
                            onChange={(v) => setTop('faced', v)}
                            allLabel={TEXT.all}
                            optionLabel={TEXT.top}
                        />
                    }
                >
                    <BarList
                        label={TEXT.facedLabel}
                        items={charItems(topN(charts.faced, top.faced))}
                        empty={charMessage(TEXT.noFaced)}
                        loading={charLoading}
                        loadingText={TEXT.loading}
                        color="var(--stats-bar-faced)"
                        maxVisibleRows={VISIBLE_ROWS}
                        placeholderRows={reservedRows(top.faced)}
                        motion={motion}
                    />
                </ChartCard>
            </div>
        </div>
    );
}
