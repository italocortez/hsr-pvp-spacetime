import { type CSSProperties, type KeyboardEvent, type PointerEvent, useMemo, useRef } from 'react';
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
import { formatNumber, niceRange, pickTickIndices, toPercent } from '@/lib/chartTicks';
import { useChartTip } from '@/lib/useChartTip';
import theme from '@/styles/chartTheme.module.css';
import styles from './LineChart.module.css';

/*
 * A line chart with one or more series over the same x categories (S14.5d1, A227; component-hygiene.md Rule 6e).
 *
 * Drawing: the lines and the area are SVG paths in a `viewBox="0 0 100 100"` stretched over the plot
 * (`preserveAspectRatio="none"`) with `vector-effect: non-scaling-stroke`, so the stroke and its dashes keep their
 * pixel size at any width. Everything that would distort when stretched (text, dots, the crosshair, the tooltip) is
 * HTML placed in percent. No measuring and no resize code: the layout is percent and container queries.
 *
 * Reading: the visuals are hidden from assistive technology; a visually hidden table holds every value. With
 * `keyboard` (on by default; the research's P5 option a) the plot is one focusable slider over the points: the arrow
 * keys, Home and End move between points, the tooltip follows, and the slider's value text is the point's sentence.
 * Set `keyboard={false}` to drop it (the table stays).
 *
 * Identity without colour: a legend, an end label per line ("MoC 1,412") and a dash on any series with `dash`.
 * Forced colours: every line in CanvasText, the dashes kept. Motion (`motion`, on by default): the lines draw in from
 * the left on first show; none under reduced motion.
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
    /** Per series key; a missing or null value leaves a gap in that line. */
    values: Readonly<Record<string, number | null | undefined>>;
};

export type LineChartProps = {
    /** The chart's accessible name and the table's caption ("Rating history"). */
    label: string;
    /** Heads the table's first column ("Match"). */
    xTitle: string;
    series: readonly LineSeries[];
    points: readonly LinePoint[];
    /** Shown in place of the plot when there is no point. */
    empty: string;
    /** Values in labels, ticks, the tooltip and the table (default "1,412"). */
    format?: (value: number) => string;
    /** The tooltip's title (default "<xTitle> <label>"). */
    tipTitle?: (point: LinePoint, index: number) => string;
    shape?: LineShape;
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
    format = formatNumber,
    tipTitle,
    shape = 'smooth',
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
    const tip = useChartTip<number>(rootRef);
    const count = points.length;
    const titleOf = (i: number) => {
        const p = points[i] as LinePoint;
        return tipTitle ? tipTitle(p, i) : `${xTitle} ${p.label}`;
    };

    const model = useMemo(() => {
        const all = points.flatMap((p) => series.map((s) => p.values[s.key]).filter(has));
        const range = niceRange(Math.min(...all), Math.max(...all), yTicks);
        // y in drawing space: 0 at the top.
        const ys = series.map((s) =>
            points.map((p) => {
                const v = p.values[s.key];
                return has(v) ? 100 - toPercent(v, range) : null;
            }),
        );
        // x labels: the wide set and the narrow set (CSS shows one of them by the chart's width).
        const wide = new Set(pickTickIndices(count, xLabels));
        const narrow = new Set(pickTickIndices(count, xLabelsNarrow));
        const xTicks = [...new Set([...wide, ...narrow])]
            .sort((a, b) => a - b)
            .map((i) => ({ i, wide: wide.has(i), narrow: narrow.has(i) }));
        const lastValues = series.map((s) => points[count - 1]?.values[s.key]);
        // End labels for the lines that reach the last point, pushed apart where they would touch.
        const labelled = series.flatMap((_, si) => {
            const y = ys[si]?.[count - 1];
            return y === null || y === undefined ? [] : [{ si, y }];
        });
        const spread = spreadLabels(
            labelled.map((l) => l.y),
            LABEL_GAP,
        );
        const ends = new Map(labelled.map((l, k) => [l.si, spread[k] as number]));
        return { range, ys, xTicks, lastValues, ends };
    }, [points, series, yTicks, xLabels, xLabelsNarrow, count]);

    const sentence = (i: number) => {
        const p = points[i] as LinePoint;
        const parts = series
            .filter((s) => has(p.values[s.key]))
            .map((s) => `${s.label} ${format(p.values[s.key] as number)}`);
        return `${titleOf(i)}: ${parts.join(', ')}`;
    };

    const tipFor = (i: number): ChartTip => ({
        title: titleOf(i),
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

    const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (!(rect.width > 0)) return;
        const i = nearestIndex(((e.clientX - rect.left) / rect.width) * 100, count);
        if (i >= 0) tip.show(i);
    };

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const current = tip.active ?? count - 1;
        const next =
            e.key === 'ArrowLeft' || e.key === 'ArrowDown'
                ? current - 1
                : e.key === 'ArrowRight' || e.key === 'ArrowUp'
                  ? current + 1
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? count - 1
                      : null;
        if (next === null) return;
        e.preventDefault();
        tip.show(Math.min(count - 1, Math.max(0, next)));
    };

    const legendItems = series.map((s) => ({
        key: s.key,
        label: s.label,
        color: s.color,
        form: 'line' as const,
        dash: s.dash,
        emphasis: s.emphasis,
    }));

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

    const active = tip.active !== null && tip.active < count ? tip.active : null;
    const shownIndex = active ?? count - 1;

    return (
        <div
            ref={rootRef}
            className={`${theme.chartTheme} ${styles.chart} ${className ?? ''}`}
            data-motion={motion ? '' : undefined}
            data-end-labels={endLabels ? '' : undefined}
        >
            {legend && count > 0 && <ChartLegend items={legendItems} className={styles.legend} />}
            {count === 0 ? (
                <p className={styles.empty}>{empty}</p>
            ) : (
                <div className={styles.frame}>
                    <div className={styles.yAxis} aria-hidden="true">
                        {model.range.ticks.map((t) => (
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
                        <div
                            className={styles.plot}
                            data-active={active !== null ? '' : undefined}
                            onPointerMove={fromPointer}
                            onPointerDown={fromPointer}
                            onPointerLeave={(e) => {
                                if (e.pointerType === 'mouse') tip.clear();
                            }}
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
                                          if (tip.active === null) tip.show(count - 1);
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
                                    runsOf(model.ys[si] ?? [], count).map((run) => (
                                        <g
                                            key={`${s.key}-${run[0]?.x}`}
                                            style={{ '--line-color': s.color } as CSSProperties}
                                        >
                                            {s.fill && run.length > 1 && (
                                                <path
                                                    className={styles.area}
                                                    d={areaPath(run, 100, shape)}
                                                />
                                            )}
                                            <path
                                                className={styles.line}
                                                d={linePath(run, shape)}
                                                vectorEffect="non-scaling-stroke"
                                                data-emphasis={s.emphasis ? '' : undefined}
                                                data-dash={s.dash ? '' : undefined}
                                            />
                                        </g>
                                    )),
                                )}
                            </svg>
                            {series.map((s, si) =>
                                (model.ys[si] ?? []).map((y, i) => {
                                    if (y === null) return null;
                                    const before = model.ys[si]?.[i - 1] ?? null;
                                    const after = model.ys[si]?.[i + 1] ?? null;
                                    // A point with no neighbour draws no line: it keeps a dot.
                                    const lone = before === null && after === null;
                                    const isActive = i === active;
                                    if (!lone && !isActive) return null;
                                    return (
                                        <span
                                            key={`${s.key}-${points[i]?.key}`}
                                            className={styles.dot}
                                            aria-hidden="true"
                                            style={
                                                {
                                                    '--x': pointX(i, count),
                                                    '--y': y,
                                                    '--line-color': s.color,
                                                } as CSSProperties
                                            }
                                        />
                                    );
                                }),
                            )}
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
                        <div className={styles.xAxis} aria-hidden="true">
                            {model.xTicks.map(({ i, wide, narrow }) => (
                                <span
                                    key={points[i]?.key}
                                    className={styles.xTick}
                                    data-wide={wide ? '' : undefined}
                                    data-narrow={narrow ? '' : undefined}
                                    style={{ '--x': pointX(i, count) } as CSSProperties}
                                >
                                    {points[i]?.label}
                                </span>
                            ))}
                        </div>
                    </div>
                </div>
            )}
            <ChartTable caption={label} table={table} />
        </div>
    );
}
