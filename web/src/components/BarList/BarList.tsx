import { type CSSProperties, type KeyboardEvent, useMemo, useRef, useState } from 'react';
import { type ChartTip, ChartTooltip } from '@/components/ChartTooltip/ChartTooltip';
import {
    type ChartRange,
    formatNumber,
    symmetricRange,
    toPercent,
    zeroRange,
} from '@/lib/chartTicks';
import { useChartTip } from '@/lib/useChartTip';
import theme from '@/styles/chartTheme.module.css';
import styles from './BarList.module.css';

/*
 * A ranked list of horizontal bars (S14.5d1, A227; component-hygiene.md Rule 6e): one row per item with its name, its
 * bar and its value. Two forms:
 *
 * - one series: bars grow from 0 to the right, in `color` (or `--chart-bar`), the value written past the bar's end;
 * - `diverging`: signed values around a centre line; positive bars grow right in `--chart-positive`, negative bars
 *   left in `--chart-negative` (the side and the sign tell them apart without colour; a matchup chart passes
 *   `rate - 50` and formats the ticks back as "25%", "50%", "75%").
 *
 * Markup: an ordered list of buttons, one per item, named by the item's sentence ("Firefly: 88 matches, 64% win
 * rate"); the drawing inside is hidden from assistive technology. One Tab stop for the whole list (a roving tabindex):
 * the arrow keys, Home and End move between rows, so a list of 83 rows is not 83 Tab stops. Hover, focus or a tap
 * shows the tooltip; Escape hides it. With `maxVisibleRows` the rows scroll inside a box (focus scrolls it); the
 * tooltip is drawn outside the box so the box never cuts it.
 */

export type BarItem = {
    key: string;
    name: string;
    value: number;
    /** Written past the bar's end ("64%"); none when left out. */
    valueText?: string;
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

export function BarList({
    label,
    items,
    empty,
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
    const rowRefs = useRef(new Map<string, HTMLButtonElement>());
    const tip = useChartTip<string>(rootRef);
    const [place, setPlace] = useState<TipPlace | null>(null);
    const [focusKey, setFocusKey] = useState<string | null>(null);

    const scale = useMemo(() => {
        if (range) return range;
        if (diverging)
            return symmetricRange(Math.max(0, ...items.map((i) => Math.abs(i.value))), 1);
        const largest = Math.max(0, ...items.map((i) => i.value));
        // Whole counts never get a step under 1 ("0.5 matches").
        const whole = items.every((i) => Number.isInteger(i.value));
        return zeroRange(largest, whole && largest > 0 ? Math.min(4, Math.ceil(largest)) : 4);
    }, [range, diverging, items]);

    const rovingKey = items.some((i) => i.key === focusKey) ? focusKey : (items[0]?.key ?? null);

    const show = (item: BarItem, row: HTMLElement) => {
        const root = rootRef.current;
        const bar = row.querySelector<HTMLElement>('[data-bar]');
        if (root) {
            const r = root.getBoundingClientRect();
            const rowRect = row.getBoundingClientRect();
            const barRect = bar?.getBoundingClientRect();
            const x = barRect
                ? (item.value < 0 ? barRect.left : barRect.right) - r.left
                : rowRect.left + rowRect.width / 2 - r.left;
            const above = rowRect.top - r.top;
            setPlace(
                above >= TIP_ROOM
                    ? { x, top: above, placement: 'above' }
                    : { x, top: rowRect.bottom - r.top, placement: 'below' },
            );
        }
        tip.show(item.key);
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
                      ? items.length - 1
                      : null;
        if (next === null) return;
        e.preventDefault();
        const item = items[Math.min(items.length - 1, Math.max(0, next))];
        if (!item) return;
        setFocusKey(item.key);
        rowRefs.current.get(item.key)?.focus();
    };

    const share = (v: number) => {
        if (diverging) return Math.min(1, Math.abs(v) / (scale.max || 1));
        return v > 0 ? toPercent(v, scale) / 100 : 0;
    };

    const steps = Math.max(1, Math.round((scale.max - scale.min) / scale.step));
    const activeItem = tip.visible ? items.find((i) => i.key === tip.active) : undefined;

    return (
        <div
            ref={rootRef}
            className={`${theme.chartTheme} ${styles.chart} ${className ?? ''}`}
            data-diverging={diverging ? '' : undefined}
            data-motion={motion ? '' : undefined}
            style={
                {
                    '--steps': steps,
                    ...(color ? { '--chart-bar': color } : {}),
                    ...(maxVisibleRows ? { '--visible-rows': maxVisibleRows } : {}),
                } as CSSProperties
            }
        >
            {items.length === 0 ? (
                <p className={styles.empty}>{empty}</p>
            ) : (
                <>
                    <div
                        className={styles.scroller}
                        data-scrolls={
                            maxVisibleRows && items.length > maxVisibleRows ? '' : undefined
                        }
                        onScroll={() => tip.clear()}
                    >
                        <ol className={styles.list} aria-label={label}>
                            {items.map((item, index) => {
                                const s = share(item.value);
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
                                                    show(item, e.currentTarget);
                                            }}
                                            onPointerLeave={(e) => {
                                                if (e.pointerType === 'mouse') tip.clear(item.key);
                                            }}
                                            onFocus={(e) => {
                                                setFocusKey(item.key);
                                                show(item, e.currentTarget);
                                            }}
                                            onBlur={() => tip.clear(item.key)}
                                            onClick={(e) => show(item, e.currentTarget)}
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
                                                        data-sign={
                                                            item.value < 0 ? 'negative' : 'positive'
                                                        }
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
                                                        data-sign={
                                                            item.value < 0 ? 'negative' : 'positive'
                                                        }
                                                        style={{ '--share': s } as CSSProperties}
                                                    >
                                                        {item.valueText}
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
