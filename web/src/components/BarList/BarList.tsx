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
import styles from './BarList.module.css';

/*
 * A ranked list of horizontal bars (S14.5d1, A227; component-hygiene.md Rule 6e): one row per item with its name, its
 * bar and its value. Two forms:
 *
 * - one series: bars grow from 0 to the right, in `color` (or `--chart-bar`), the value written past the bar's end;
 * - `diverging`: signed values around a centre line at 0; positive bars grow right in `--chart-positive`, negative
 *   bars left in `--chart-negative` (the side and the sign tell them apart without colour; a matchup chart passes
 *   `rate - 50` and formats the ticks back as "25%", "50%", "75%"). The default range is symmetric; a `range` that is
 *   not moves the centre line to 0's place on it.
 *
 * Markup: an ordered list of buttons, one per item, named by the item's sentence ("Firefly: 88 matches, 64% win
 * rate"); the drawing inside is hidden from assistive technology. One Tab stop for the whole list (a roving tabindex):
 * the arrow keys, Home and End move between rows, so a list of 83 rows is not 83 Tab stops. Hover, focus or a tap
 * shows the tooltip; Escape hides it. With `maxVisibleRows` the rows scroll inside a box (focus scrolls it, and the
 * tooltip follows its row; a row scrolled out of the box closes it); the tooltip is drawn outside the box so the box
 * never cuts it.
 *
 * No data yet (`loading`) and no data (`empty`): a box of `placeholderRows` rows plus the axis row (default
 * `maxVisibleRows`, else 4) with a line of text, so a page that knows its row count passes it and nothing moves
 * when the rows arrive. With `maxVisibleRows` a list with fewer rows keeps that box's height too (the rows at the top),
 * so a short list does not shrink the card when it replaces the placeholder (S14.5d2 fix pass, review M7). A value
 * that is not a finite number draws as 0.
 */

export type BarItem = {
    key: string;
    name: string;
    value: number;
    /** Written past the bar's end ("64%"); none when left out. */
    valueText?: string;
    /**
     * Written right after `valueText` (" · 40", a matchup's game count), dropped where the chart is under 420px wide
     * so the bars keep their room; say it in `description` and `tip` too.
     */
    valueDetail?: string;
    /** The row's accessible name: the whole sentence. */
    description: string;
    /** The tooltip (default: the name as its title and `valueText` as its footer). */
    tip?: ChartTip;
};

export type BarListProps = {
    /** The list's accessible name. */
    label: string;
    items: readonly BarItem[];
    /** Shown in place of the list when there is no item. */
    empty: string;
    /** The data has not arrived yet: the placeholder box with `loadingText`. */
    loading?: boolean;
    loadingText?: string;
    /** The empty and loading box's height in rows (default `maxVisibleRows`, else 4). */
    placeholderRows?: number;
    diverging?: boolean;
    /** The value axis; by default from the largest value (0 up, or symmetric when diverging). */
    range?: ChartRange;
    /** Tick labels under the list. */
    ticks?: boolean;
    formatTick?: (value: number) => string;
    /** One-series bars: a CSS colour ("var(--color-prestige)"); default `--chart-bar`. */
    color?: string;
    /** Rows beyond this count scroll inside the box. */
    maxVisibleRows?: number;
    motion?: boolean;
    className?: string;
};

type TipPlace = { x: number; top: number; placement: 'above' | 'below' };

/** Room the tooltip needs above a row before it flips below it (px). */
const TIP_ROOM = 90;

const finite = (v: number) => (Number.isFinite(v) ? v : 0);

export function BarList({
    label,
    items,
    empty,
    loading = false,
    loadingText = 'Loading…',
    placeholderRows,
    diverging = false,
    range,
    ticks = true,
    formatTick = formatNumber,
    color,
    maxVisibleRows,
    motion = true,
    className,
}: BarListProps) {
    const rootRef = useRef<HTMLDivElement>(null);
    const scrollerRef = useRef<HTMLDivElement>(null);
    const rowRefs = useRef(new Map<string, HTMLButtonElement>());
    const tip = useChartTip<string>(rootRef);
    const [place, setPlace] = useState<TipPlace | null>(null);
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const shown = loading ? [] : items;
    const animate = useChartMotion(motion, shown.length > 0);

    const scale = useMemo(() => {
        if (range) return range;
        const values = items.map((i) => finite(i.value));
        if (diverging) return symmetricRange(Math.max(0, ...values.map(Math.abs)), 1);
        const largest = Math.max(0, ...values);
        // Whole counts never get a step under 1 ("0.5 matches").
        const whole = values.every((v) => Number.isInteger(v));
        return zeroRange(largest, whole && largest > 0 ? Math.min(4, Math.ceil(largest)) : 4);
    }, [range, diverging, items]);

    /** 0's place on the scale (percent of the track): the centre line of a diverging list. */
    const zero = toPercent(0, scale);
    const span = scale.max - scale.min;

    const rovingKey = shown.some((i) => i.key === focusKey) ? focusKey : (shown[0]?.key ?? null);

    /** Where the tooltip of `item` goes, measured from its row now. */
    const measure = (item: BarItem, row: HTMLElement): TipPlace | null => {
        const root = rootRef.current;
        if (!root) return null;
        const bar = row.querySelector<HTMLElement>('[data-bar]');
        const r = root.getBoundingClientRect();
        const rowRect = row.getBoundingClientRect();
        const barRect = bar?.getBoundingClientRect();
        const x = barRect
            ? (finite(item.value) < 0 ? barRect.left : barRect.right) - r.left
            : rowRect.left + rowRect.width / 2 - r.left;
        const above = rowRect.top - r.top;
        return above >= TIP_ROOM
            ? { x, top: above, placement: 'above' }
            : { x, top: rowRect.bottom - r.top, placement: 'below' };
    };

    const show = (item: BarItem, row: HTMLElement, reveal: boolean) => {
        setPlace(measure(item, row));
        tip.show(item.key, reveal);
    };

    // The box scrolled (a key move past the visible rows, the wheel): the tooltip follows its row while the row is
    // in the box, and closes once the row has left it.
    const onScroll = () => {
        const key = tip.active;
        if (key === null) return;
        const row = rowRefs.current.get(key);
        const box = scrollerRef.current?.getBoundingClientRect();
        const item = shown.find((i) => i.key === key);
        if (!row || !box || !item) return;
        const rowRect = row.getBoundingClientRect();
        if (rowRect.bottom <= box.top + 1 || rowRect.top >= box.bottom - 1) tip.clear(key);
        else setPlace(measure(item, row));
    };

    const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
        const next =
            e.key === 'ArrowDown' || e.key === 'ArrowRight'
                ? index + 1
                : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
                  ? index - 1
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? shown.length - 1
                      : null;
        if (next === null) return;
        e.preventDefault();
        const item = shown[Math.min(shown.length - 1, Math.max(0, next))];
        if (!item) return;
        setFocusKey(item.key);
        rowRefs.current.get(item.key)?.focus();
    };

    /** The bar's length as a share of the whole track, 0..1. */
    const share = (v: number) => {
        if (!(span > 0)) return 0;
        if (diverging) {
            // Each side may hold only the room between 0 and its end of the scale.
            const room = v < 0 ? zero / 100 : 1 - zero / 100;
            return Math.min(room, Math.abs(v) / span);
        }
        return v > 0 ? toPercent(v, scale) / 100 : 0;
    };

    const steps = Math.max(1, Math.round(span / scale.step));
    const activeItem = tip.visible ? shown.find((i) => i.key === tip.active) : undefined;
    const message = loading ? loadingText : shown.length === 0 ? empty : null;

    return (
        <div
            ref={rootRef}
            className={`${theme.chartTheme} ${styles.chart} ${className ?? ''}`}
            data-diverging={diverging ? '' : undefined}
            data-motion={animate ? '' : undefined}
            data-reserve={maxVisibleRows ? '' : undefined}
            data-ticks={ticks ? '' : undefined}
            aria-busy={loading || undefined}
            style={
                {
                    '--steps': steps,
                    '--zero': zero,
                    ...(color ? { '--chart-bar': color } : {}),
                    ...(maxVisibleRows ? { '--visible-rows': maxVisibleRows } : {}),
                    '--placeholder-rows': placeholderRows ?? maxVisibleRows ?? 4,
                } as CSSProperties
            }
        >
            {message !== null ? (
                <p
                    className={styles.empty}
                    data-ticks={ticks ? '' : undefined}
                    data-loading={loading ? '' : undefined}
                >
                    {message}
                </p>
            ) : (
                <>
                    <div
                        ref={scrollerRef}
                        className={styles.scroller}
                        data-scrolls={
                            maxVisibleRows && shown.length > maxVisibleRows ? '' : undefined
                        }
                        onScroll={onScroll}
                    >
                        <ol className={styles.list} aria-label={label}>
                            {shown.map((item, index) => {
                                const value = finite(item.value);
                                const s = share(value);
                                const sign = value < 0 ? 'negative' : 'positive';
                                return (
                                    <li key={item.key}>
                                        <button
                                            ref={(el) => {
                                                if (el) rowRefs.current.set(item.key, el);
                                                else rowRefs.current.delete(item.key);
                                            }}
                                            type="button"
                                            className={styles.row}
                                            aria-label={item.description}
                                            tabIndex={item.key === rovingKey ? 0 : -1}
                                            data-active={tip.active === item.key ? '' : undefined}
                                            onPointerEnter={(e) => {
                                                if (e.pointerType === 'mouse')
                                                    show(item, e.currentTarget, false);
                                            }}
                                            onPointerLeave={(e) => {
                                                if (e.pointerType === 'mouse') tip.clear(item.key);
                                            }}
                                            onFocus={(e) => {
                                                setFocusKey(item.key);
                                                show(item, e.currentTarget, true);
                                            }}
                                            onBlur={() => tip.clear(item.key)}
                                            onClick={(e) => show(item, e.currentTarget, true)}
                                            onKeyDown={(e) => onKeyDown(e, index)}
                                        >
                                            <span className={styles.name} aria-hidden="true">
                                                {item.name}
                                            </span>
                                            <span className={styles.track} aria-hidden="true">
                                                {s > 0 ? (
                                                    <span
                                                        className={styles.bar}
                                                        data-bar=""
                                                        data-sign={sign}
                                                        style={{ '--share': s } as CSSProperties}
                                                    />
                                                ) : (
                                                    diverging && (
                                                        <span className={styles.zero} data-bar="" />
                                                    )
                                                )}
                                                {item.valueText && (
                                                    <span
                                                        className={styles.value}
                                                        data-sign={sign}
                                                        style={{ '--share': s } as CSSProperties}
                                                    >
                                                        {item.valueText}
                                                        {item.valueDetail && (
                                                            <span className={styles.valueDetail}>
                                                                {item.valueDetail}
                                                            </span>
                                                        )}
                                                    </span>
                                                )}
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ol>
                    </div>
                    {ticks && (
                        <div className={styles.axis} aria-hidden="true">
                            <span />
                            <span className={styles.axisTrack}>
                                {scale.ticks.map((t) => (
                                    <span
                                        key={t}
                                        className={styles.tick}
                                        style={{ '--x': toPercent(t, scale) } as CSSProperties}
                                    >
                                        {formatTick(t)}
                                    </span>
                                ))}
                            </span>
                        </div>
                    )}
                    {activeItem && place && (
                        <ChartTooltip
                            tip={
                                activeItem.tip ?? {
                                    title: activeItem.name,
                                    footer: activeItem.valueText,
                                }
                            }
                            x={`${place.x}px`}
                            top={`${place.top}px`}
                            placement={place.placement}
                        />
                    )}
                </>
            )}
        </div>
    );
}
