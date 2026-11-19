import {
    type CSSProperties,
    type KeyboardEvent,
    type PointerEvent,
    useMemo,
    useRef,
    useState,
} from 'react';
import { ChartLegend } from '@/components/ChartLegend/ChartLegend';
import { ChartTable } from '@/components/ChartTable/ChartTable';
import { type ChartTip, ChartTooltip } from '@/components/ChartTooltip/ChartTooltip';
import {
    areaPath,
    type ChartPoint,
    type LineShape,
    linePath,
    nearestIndex,
    pointX,
    spreadLabels,
} from '@/lib/chartCurve';
import {
    type ChartRange,
    formatNumber,
    niceRange,
    pickTickIndices,
    toPercent,
} from '@/lib/chartTicks';
import { useChartMotion } from '@/lib/useChartMotion';
import { useChartTip } from '@/lib/useChartTip';
import theme from '@/styles/chartTheme.module.css';
import styles from './LineChart.module.css';

/*
 * A line chart with one or more series over the same x categories (S14.5d1, A227; component-hygiene.md Rule 6e).
 *
 * Drawing: the lines and the area are SVG paths in a `viewBox="0 0 100 100"` stretched over the plot
 * (`preserveAspectRatio="none"`) with `vector-effect: non-scaling-stroke`, so the stroke and its dashes keep their
 * pixel size at any width. Everything that would distort when stretched (text, dots, the crosshair, the tooltip) is
 * HTML placed in percent. No measuring and no resize code: the layout is percent and container queries. The paths
 * and the table are built once per data change, never per hover step.
 *
 * Reading: the visuals are hidden from assistive technology; a visually hidden table holds every value. With
 * `keyboard` (on by default; A231 item 23) the plot is one focusable slider over the points: the arrow keys, Page Up
 * and Page Down (a tenth of the points), Home and End move between points, the tooltip follows, and the slider's
 * value text is the point's sentence. The mouse leaving the plot leaves the slider where the keys put it.
 * Set `keyboard={false}` to drop it (the table stays).
 *
 * Identity without colour: a legend, an end label per line ("MoC 1,412") and a dash on any series with `dash`.
 * Forced colours: every line in CanvasText, the dashes kept. Motion (`motion`, on by default; A232 item 4): the lines
 * draw in from the left once, when the data first shows; none under reduced motion.
 *
 * No data yet (`loading`) and no data (`empty`) keep the drawn chart's frame (legend row, plot height, x axis row),
 * so nothing below moves when the rows arrive.
 */

export type LineSeries = {
    key: string;
    label: string;
    /** A CSS colour ("var(--chart-line-moc)"). */
    color: string;
    /** The heavier line (a total such as Global). */
    emphasis?: boolean;
    /** A 12% area under the line. */
    fill?: boolean;
    /** A dashed line: the cue left in forced colours and for colour-blind readers. */
    dash?: boolean;
};

export type LinePoint = {
    key: string;
    /** The x label ("12"). */
    label: string;
    /** Per series key; a missing, null or non-finite value leaves a gap in that line. */
    values: Readonly<Record<string, number | null | undefined>>;
};

export type LineChartProps = {
    /** The chart's accessible name and the table's caption ("Rating history"). */
    label: string;
    /** Heads the table's first column ("Match"). */
    xTitle: string;
    series: readonly LineSeries[];
    points: readonly LinePoint[];
    /** Shown in place of the lines when there is no point. */
    empty: string;
    /** The data has not arrived yet: the frame with `loadingText` in place of the lines. */
    loading?: boolean;
    loadingText?: string;
    /** Values in labels, ticks, the tooltip and the table (default "1,412"). */
    format?: (value: number) => string;
    /** The tooltip's title (default "<xTitle> <label>"). */
    tipTitle?: (point: LinePoint, index: number) => string;
    shape?: LineShape;
    /** The value axis; by default a round range around the data (`yTicks` grid lines at most). */
    range?: ChartRange;
    /** At most this many y grid lines (both ends counted). */
    yTicks?: number;
    /** At most this many x labels on a wide chart, and under 520px of chart width. */
    xLabels?: number;
    xLabelsNarrow?: number;
    endLabels?: boolean;
    legend?: boolean;
    keyboard?: boolean;
    motion?: boolean;
    className?: string;
};

const has = (v: number | null | undefined): v is number =>
    typeof v === 'number' && Number.isFinite(v);

/** Consecutive points of one series that have a value: one path each. */
function runsOf(ys: readonly (number | null)[], count: number): ChartPoint[][] {
    const runs: ChartPoint[][] = [];
    let run: ChartPoint[] = [];
    ys.forEach((y, i) => {
        if (y === null) {
            if (run.length) runs.push(run);
            run = [];
        } else run.push({ x: pointX(i, count), y });
    });
    if (run.length) runs.push(run);
    return runs;
}

/** Vertical room between two end labels, in percent of the plot's height. */
const LABEL_GAP = 9;

export function LineChart({
    label,
    xTitle,
    series,
    points,
    empty,
    loading = false,
    loadingText = 'Loading…',
    format = formatNumber,
    tipTitle,
    shape = 'smooth',
    range,
    yTicks = 5,
    xLabels = 8,
    xLabelsNarrow = 5,
    endLabels = true,
    legend = true,
    keyboard = true,
    motion = true,
    className,
}: LineChartProps) {
    const rootRef = useRef<HTMLDivElement>(null);
    const plotRef = useRef<HTMLDivElement>(null);
    const tip = useChartTip<number>(rootRef);
    /** Where the keys last put the slider (the mouse leaving the plot returns to it). */
    const [keyIndex, setKeyIndex] = useState<number | null>(null);
    const count = loading ? 0 : points.length;
    const animate = useChartMotion(motion, count > 0);

    const model = useMemo(() => {
        const titleOf = (i: number) => {
            const p = points[i] as LinePoint;
            return tipTitle ? tipTitle(p, i) : `${xTitle} ${p.label}`;
        };
        const all = points.flatMap((p) => series.map((s) => p.values[s.key]).filter(has));
        // Whole-number data never gets a step under 1 ("1,000.5").
        const whole = all.every((v) => Number.isInteger(v));
        const yRange =
            range ?? niceRange(Math.min(...all), Math.max(...all), yTicks, whole ? 1 : 0);
        // y in drawing space: 0 at the top.
        const ys = series.map((s) =>
            points.map((p) => {
                const v = p.values[s.key];
                return has(v) ? 100 - toPercent(v, yRange) : null;
            }),
        );
        const n = points.length;
        const paths = series.map((s, si) =>
            runsOf(ys[si] ?? [], n).map((run) => ({
                key: `${s.key}-${run[0]?.x}`,
                line: linePath(run, shape),
                area: s.fill && run.length > 1 ? areaPath(run, 100, shape) : null,
            })),
        );
        // Points with no neighbour in their series draw no line: they keep a dot.
        const lone = series.flatMap((s, si) =>
            (ys[si] ?? []).flatMap((y, i) => {
                if (y === null) return [];
                const before = ys[si]?.[i - 1] ?? null;
                const after = ys[si]?.[i + 1] ?? null;
                return before === null && after === null ? [{ si, i, y, key: s.key }] : [];
            }),
        );
        // x labels: the wide set and the narrow set (CSS shows one of them by the chart's width).
        const wide = new Set(pickTickIndices(n, xLabels));
        const narrow = new Set(pickTickIndices(n, xLabelsNarrow));
        const xTicks = [...new Set([...wide, ...narrow])]
            .sort((a, b) => a - b)
            .map((i) => ({ i, wide: wide.has(i), narrow: narrow.has(i) }));
        const lastValues = series.map((s) => points[n - 1]?.values[s.key]);
        // End labels for the lines that reach the last point, pushed apart where they would touch.
        const labelled = series.flatMap((_, si) => {
            const y = ys[si]?.[n - 1];
            return y === null || y === undefined ? [] : [{ si, y }];
        });
        const spread = spreadLabels(
            labelled.map((l) => l.y),
            LABEL_GAP,
        );
        const ends = new Map(labelled.map((l, k) => [l.si, spread[k] as number]));
        const table = {
            columns: [xTitle, ...series.map((s) => s.label)],
            rows: points.map((p, i) => ({
                key: p.key,
                cells: [
                    tipTitle ? titleOf(i) : p.label,
                    ...series.map((s) => {
                        const v = p.values[s.key];
                        return has(v) ? format(v) : '—';
                    }),
                ],
            })),
        };
        return {
            range: yRange,
            ys,
            paths,
            lone,
            xTicks,
            lastValues,
            ends,
            table,
            titleOf,
        };
    }, [points, series, range, yTicks, xLabels, xLabelsNarrow, shape, xTitle, tipTitle, format]);

    const legendItems = useMemo(
        () =>
            series.map((s) => ({
                key: s.key,
                label: s.label,
                color: s.color,
                form: 'line' as const,
                dash: s.dash,
                emphasis: s.emphasis,
            })),
        [series],
    );

    const clampIndex = (i: number) => Math.min(count - 1, Math.max(0, i));

    const sentence = (i: number) => {
        const p = points[i] as LinePoint;
        const parts = series
            .filter((s) => has(p.values[s.key]))
            .map((s) => `${s.label} ${format(p.values[s.key] as number)}`);
        return `${model.titleOf(i)}: ${parts.join(', ')}`;
    };

    const tipFor = (i: number): ChartTip => ({
        title: model.titleOf(i),
        rows: series
            .filter((s) => has(points[i]?.values[s.key]))
            .map((s) => ({
                key: s.key,
                label: s.label,
                value: format(points[i]?.values[s.key] as number),
                color: s.color,
                line: true,
                dash: s.dash,
            })),
    });

    const indexAt = (e: PointerEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (!(rect.width > 0)) return -1;
        return nearestIndex(((e.clientX - rect.left) / rect.width) * 100, count);
    };

    /** The pointer is gone: back to the keys' point while the slider has focus, else no tooltip. */
    const pointerGone = () => {
        if (keyboard && plotRef.current && document.activeElement === plotRef.current)
            tip.show(clampIndex(keyIndex ?? count - 1));
        else tip.clear();
    };

    const keyIndexNow = clampIndex(keyIndex ?? count - 1);

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const current = tip.active ?? keyIndexNow;
        const page = Math.max(1, Math.round(count / 10));
        const next =
            e.key === 'ArrowLeft' || e.key === 'ArrowDown'
                ? current - 1
                : e.key === 'ArrowRight' || e.key === 'ArrowUp'
                  ? current + 1
                  : e.key === 'PageDown'
                    ? current - page
                    : e.key === 'PageUp'
                      ? current + page
                      : e.key === 'Home'
                        ? 0
                        : e.key === 'End'
                          ? count - 1
                          : null;
        if (next === null) return;
        e.preventDefault();
        const i = clampIndex(next);
        setKeyIndex(i);
        tip.show(i, true);
    };

    const active = tip.active !== null && tip.active < count ? tip.active : null;
    const shownIndex = active ?? keyIndexNow;

    const message = loading ? loadingText : count === 0 ? empty : null;

    return (
        <div
            ref={rootRef}
            className={`${theme.chartTheme} ${styles.chart} ${className ?? ''}`}
            data-motion={animate ? '' : undefined}
            data-end-labels={endLabels ? '' : undefined}
            aria-busy={loading || undefined}
        >
            {legend && series.length > 0 && (
                <ChartLegend
                    items={legendItems}
                    className={`${styles.legend} ${!loading && count === 0 ? styles.placeholder : ''}`}
                />
            )}
            <div className={styles.frame}>
                <div className={styles.yAxis} aria-hidden="true">
                    {message === null &&
                        model.range.ticks.map((t) => (
                            <span
                                key={t}
                                className={styles.yTick}
                                style={{ '--y': 100 - toPercent(t, model.range) } as CSSProperties}
                            >
                                {format(t)}
                            </span>
                        ))}
                </div>
                <div className={styles.plotArea}>
                    {message !== null ? (
                        <div className={styles.plot}>
                            <p className={styles.message} data-loading={loading ? '' : undefined}>
                                {message}
                            </p>
                        </div>
                    ) : (
                        <div
                            ref={plotRef}
                            className={styles.plot}
                            onPointerMove={(e) => {
                                const i = indexAt(e);
                                if (i >= 0) tip.show(i);
                            }}
                            onPointerDown={(e) => {
                                const i = indexAt(e);
                                if (i >= 0) tip.show(i, true);
                            }}
                            onPointerLeave={(e) => {
                                if (e.pointerType === 'mouse') pointerGone();
                            }}
                            // A touch that turns into a page scroll or a pinch: no tooltip left behind.
                            onPointerCancel={pointerGone}
                            {...(keyboard
                                ? {
                                      role: 'slider',
                                      tabIndex: 0,
                                      'aria-label': label,
                                      'aria-valuemin': 1,
                                      'aria-valuemax': count,
                                      'aria-valuenow': shownIndex + 1,
                                      'aria-valuetext': sentence(shownIndex),
                                      onKeyDown,
                                      onFocus: () => {
                                          const i = tip.active ?? keyIndexNow;
                                          setKeyIndex(i);
                                          tip.show(i, true);
                                      },
                                      onBlur: () => tip.clear(),
                                  }
                                : {})}
                        >
                            <div className={styles.grid} aria-hidden="true">
                                {model.range.ticks.map((t) => (
                                    <span
                                        key={t}
                                        style={
                                            {
                                                '--y': 100 - toPercent(t, model.range),
                                            } as CSSProperties
                                        }
                                    />
                                ))}
                            </div>
                            <svg
                                className={styles.svg}
                                viewBox="0 0 100 100"
                                preserveAspectRatio="none"
                                aria-hidden="true"
                                focusable="false"
                            >
                                {series.map((s, si) =>
                                    (model.paths[si] ?? []).map((path) => (
                                        <g
                                            key={path.key}
                                            style={{ '--line-color': s.color } as CSSProperties}
                                        >
                                            {path.area && (
                                                <path className={styles.area} d={path.area} />
                                            )}
                                            <path
                                                className={styles.line}
                                                d={path.line}
                                                vectorEffect="non-scaling-stroke"
                                                data-emphasis={s.emphasis ? '' : undefined}
                                                data-dash={s.dash ? '' : undefined}
                                            />
                                        </g>
                                    )),
                                )}
                            </svg>
                            {model.lone.map(({ si, i, y, key }) =>
                                i === active ? null : (
                                    <span
                                        key={`lone-${key}-${points[i]?.key}`}
                                        className={styles.dot}
                                        aria-hidden="true"
                                        style={
                                            {
                                                '--x': pointX(i, count),
                                                '--y': y,
                                                '--line-color': series[si]?.color,
                                            } as CSSProperties
                                        }
                                    />
                                ),
                            )}
                            {active !== null &&
                                series.map((s, si) => {
                                    const y = model.ys[si]?.[active];
                                    if (y === null || y === undefined) return null;
                                    return (
                                        <span
                                            key={`active-${s.key}`}
                                            className={styles.dot}
                                            aria-hidden="true"
                                            style={
                                                {
                                                    '--x': pointX(active, count),
                                                    '--y': y,
                                                    '--line-color': s.color,
                                                } as CSSProperties
                                            }
                                        />
                                    );
                                })}
                            {active !== null && (
                                <span
                                    className={styles.crosshair}
                                    aria-hidden="true"
                                    style={{ '--x': pointX(active, count) } as CSSProperties}
                                />
                            )}
                            {endLabels &&
                                series.map((s, si) => {
                                    const v = model.lastValues[si];
                                    const y = model.ends.get(si);
                                    if (!has(v) || y === undefined) return null;
                                    return (
                                        <span
                                            key={s.key}
                                            className={styles.endLabel}
                                            aria-hidden="true"
                                            style={{ '--y': y } as CSSProperties}
                                        >
                                            <i
                                                className={styles.endKey}
                                                data-dash={s.dash ? '' : undefined}
                                                style={{ '--line-color': s.color } as CSSProperties}
                                            />
                                            {s.label}
                                            <span className={styles.endValue}> {format(v)}</span>
                                        </span>
                                    );
                                })}
                            {active !== null && tip.visible && (
                                <ChartTooltip
                                    tip={tipFor(active)}
                                    x={`${pointX(active, count)}%`}
                                    top="0px"
                                    placement={pointX(active, count) > 55 ? 'left' : 'right'}
                                />
                            )}
                        </div>
                    )}
                    <div className={styles.xAxis} aria-hidden="true">
                        {message === null &&
                            model.xTicks.map(({ i, wide, narrow }) => (
                                <span
                                    key={points[i]?.key}
                                    className={styles.xTick}
                                    data-wide={wide ? '' : undefined}
                                    data-narrow={narrow ? '' : undefined}
                                    data-last={i === count - 1 ? '' : undefined}
                                    style={{ '--x': pointX(i, count) } as CSSProperties}
                                >
                                    {points[i]?.label}
                                </span>
                            ))}
                    </div>
                </div>
            </div>
            {!loading && <ChartTable caption={label} table={model.table} />}
        </div>
    );
}
