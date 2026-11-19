import { type CSSProperties, type KeyboardEvent, useMemo, useRef, useState } from 'react';
import { type ChartTip, ChartTooltip } from '@/components/ChartTooltip/ChartTooltip';
import {
    type ChartRange,
    formatNumber,
    symmetricRange,
    toPercent,
    zeroRange,
} from '@/lib/chartTicks';
import { useChartMotion } from '@/lib/useChartMotion';
import { useChartTip } from '@/lib/useChartTip';
import theme from '@/styles/chartTheme.module.css';
import styles from './ColumnChart.module.css';

/*
 * Signed columns from a 0 baseline (S14.5d1, A227; component-hygiene.md Rule 6e): gains up in `--chart-positive`,
 * losses down in `--chart-negative`, a value of 0 as a short neutral tick on the baseline. The side of the baseline
 * and the sign in each name tell gains from losses without colour. Only positive values: a plain column chart from 0.
 *
 * Markup: an ordered list of buttons, one per column, named by the column's sentence ("Match 12, MoC: +14 MMR");
 * the drawing is hidden from assistive technology. One Tab stop (a roving tabindex): Left, Right, Home and End move
 * between columns. Hover, focus or a tap shows the tooltip; Escape hides it.
 *
 * Supported count: up to about 30 columns (the research's recent form is 18). The slots share the plot's width with
 * no minimum, so at 320px 30 columns are about 7px each; more need a page-side cut (the last N) first.
 *
 * No data yet (`loading`) and no data (`empty`) keep the drawn chart's frame with a line of text in the plot, so
 * nothing below moves when the rows arrive. A value that is not a finite number draws as 0.
 */

export type ColumnItem = {
    key: string;
    value: number;
    /** The column's accessible name: the whole sentence. */
    description: string;
    tip: ChartTip;
};

export type ColumnChartProps = {
    /** The list's accessible name. */
    label: string;
    columns: readonly ColumnItem[];
    empty: string;
    /** The data has not arrived yet: the frame with `loadingText` in place of the columns. */
    loading?: boolean;
    loadingText?: string;
    /** The value axis; by default symmetric around 0 when a value is negative, else from 0. */
    range?: ChartRange;
    /** Tick labels ("+20", "−20"). */
    formatTick?: (value: number) => string;
    motion?: boolean;
    className?: string;
};

export function ColumnChart({
    label,
    columns: given,
    empty,
    loading = false,
    loadingText = 'Loading…',
    range,
    formatTick = formatNumber,
    motion = true,
    className,
}: ColumnChartProps) {
    const rootRef = useRef<HTMLDivElement>(null);
    const buttons = useRef(new Map<string, HTMLButtonElement>());
    const tip = useChartTip<string>(rootRef);
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const columns = useMemo(
        () =>
            loading ? [] : given.map((c) => (Number.isFinite(c.value) ? c : { ...c, value: 0 })),
        [given, loading],
    );
    const animate = useChartMotion(motion, columns.length > 0);

    const scale = useMemo(() => {
        if (range) return range;
        const values = columns.map((c) => c.value);
        const largest = Math.max(0, ...values.map(Math.abs));
        // Whole values never get a step under 1.
        // Only zeros: the baseline in the middle.
        if (largest === 0) return symmetricRange(1, 1);
        const whole = values.every((v) => Number.isInteger(v));
        if (values.some((v) => v < 0))
            return symmetricRange(largest, whole ? Math.min(2, Math.ceil(largest)) : 2);
        return zeroRange(largest, whole ? Math.min(4, Math.ceil(largest)) : 4);
    }, [range, columns]);

    /** The baseline's distance from the top, in percent of the plot. */
    const zeroTop = 100 - toPercent(0, scale);
    const rovingKey = columns.some((c) => c.key === focusKey)
        ? focusKey
        : (columns[0]?.key ?? null);

    const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
        const next =
            e.key === 'ArrowRight' || e.key === 'ArrowDown'
                ? index + 1
                : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
                  ? index - 1
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? columns.length - 1
                      : null;
        if (next === null) return;
        e.preventDefault();
        const column = columns[Math.min(columns.length - 1, Math.max(0, next))];
        if (!column) return;
        setFocusKey(column.key);
        buttons.current.get(column.key)?.focus();
    };

    const activeIndex = tip.visible ? columns.findIndex((c) => c.key === tip.active) : -1;
    const active = columns[activeIndex];
    const center = (i: number) => ((i + 0.5) * 100) / Math.max(1, columns.length);

    return (
        <div
            ref={rootRef}
            className={`${theme.chartTheme} ${styles.chart} ${className ?? ''}`}
            data-motion={animate ? '' : undefined}
            aria-busy={loading || undefined}
        >
            {columns.length === 0 ? (
                <div className={styles.frame}>
                    <div className={styles.yAxis} aria-hidden="true" />
                    <div className={styles.plot}>
                        <p className={styles.message} data-loading={loading ? '' : undefined}>
                            {loading ? loadingText : empty}
                        </p>
                    </div>
                </div>
            ) : (
                <div className={styles.frame}>
                    <div className={styles.yAxis} aria-hidden="true">
                        {scale.ticks.map((t) => (
                            <span
                                key={t}
                                className={styles.yTick}
                                style={{ '--y': 100 - toPercent(t, scale) } as CSSProperties}
                            >
                                {formatTick(t)}
                            </span>
                        ))}
                    </div>
                    <div className={styles.plot}>
                        <div className={styles.grid} aria-hidden="true">
                            {scale.ticks.map((t) => (
                                <span
                                    key={t}
                                    data-zero={t === 0 ? '' : undefined}
                                    style={{ '--y': 100 - toPercent(t, scale) } as CSSProperties}
                                />
                            ))}
                        </div>
                        <ol
                            className={styles.columns}
                            aria-label={label}
                            style={{ '--columns': columns.length } as CSSProperties}
                        >
                            {columns.map((c, index) => {
                                const valueTop = 100 - toPercent(c.value, scale);
                                const top = Math.min(valueTop, zeroTop);
                                const height = Math.abs(valueTop - zeroTop);
                                return (
                                    <li key={c.key} className={styles.column}>
                                        <button
                                            ref={(el) => {
                                                if (el) buttons.current.set(c.key, el);
                                                else buttons.current.delete(c.key);
                                            }}
                                            type="button"
                                            className={styles.hit}
                                            aria-label={c.description}
                                            tabIndex={c.key === rovingKey ? 0 : -1}
                                            data-active={tip.active === c.key ? '' : undefined}
                                            onPointerEnter={(e) => {
                                                if (e.pointerType === 'mouse') tip.show(c.key);
                                            }}
                                            onPointerLeave={(e) => {
                                                if (e.pointerType === 'mouse') tip.clear(c.key);
                                            }}
                                            onFocus={() => {
                                                setFocusKey(c.key);
                                                tip.show(c.key, true);
                                            }}
                                            onBlur={() => tip.clear(c.key)}
                                            onClick={() => tip.show(c.key, true)}
                                            onKeyDown={(e) => onKeyDown(e, index)}
                                        >
                                            <span
                                                className={styles.bar}
                                                aria-hidden="true"
                                                data-sign={
                                                    c.value > 0
                                                        ? 'positive'
                                                        : c.value < 0
                                                          ? 'negative'
                                                          : 'zero'
                                                }
                                                style={
                                                    {
                                                        '--top': top,
                                                        '--height': height,
                                                    } as CSSProperties
                                                }
                                            />
                                        </button>
                                    </li>
                                );
                            })}
                        </ol>
                        {active && (
                            <ChartTooltip
                                tip={active.tip}
                                x={`${center(activeIndex)}%`}
                                // Above the column's top; for a loss above the baseline, so it stays in the card.
                                top={`${Math.min(100 - toPercent(active.value, scale), zeroTop)}%`}
                                placement="above"
                            />
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
