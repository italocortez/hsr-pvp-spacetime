import type { CSSProperties } from 'react';
import styles from './ChartTooltip.module.css';

/*
 * The shared charts' tooltip box (S14.5d1): a title, rows (a key in the series colour, a label, a value) and an
 * optional footer. Visual only (`aria-hidden`): the chart says the same through its accessible names or its table.
 *
 * Placement: absolutely placed in the nearest positioned ancestor (the chart's plot or frame), centred on `x` and
 * kept inside that ancestor's width; above the point at `top` (its bottom edge 10px over it) or below it; or beside
 * `x` on the left or right (a line chart, so the box never covers the dots on its crosshair). Beside placements move
 * above the plot when the chart is 520px wide or less, where a box beside the crosshair would cover the plot.
 */

export type ChartTipRow = {
    key: string;
    label: string;
    value: string;
    /** A CSS colour for the key ("var(--chart-line-moc)"); no key without it. */
    color?: string;
    /** The key is a short line (a line series), dashed when the series is. */
    line?: boolean;
    dash?: boolean;
};

export type ChartTip = { title: string; rows?: readonly ChartTipRow[]; footer?: string };

export type ChartTooltipProps = {
    tip: ChartTip;
    /** Horizontal centre, a CSS length or percentage ("40%"). */
    x: string;
    /** The point's vertical place, a CSS length or percentage. */
    top: string;
    /** Above or below the point, or beside it (a line chart's crosshair: the box's top at `top`). */
    placement?: 'above' | 'below' | 'left' | 'right';
};

export function ChartTooltip({ tip, x, top, placement = 'above' }: ChartTooltipProps) {
    return (
        <div
            className={styles.tip}
            aria-hidden="true"
            data-placement={placement}
            style={{ '--tip-x': x, '--tip-top': top } as CSSProperties}
        >
            <span className={styles.title}>{tip.title}</span>
            {tip.rows?.map((row) => (
                <span key={row.key} className={styles.row}>
                    <i
                        className={styles.key}
                        data-line={row.line ? '' : undefined}
                        data-dash={row.dash ? '' : undefined}
                        style={
                            row.color ? ({ '--key-color': row.color } as CSSProperties) : undefined
                        }
                    />
                    <span>{row.label}</span>
                    <b>{row.value}</b>
                </span>
            ))}
            {tip.footer && <span className={styles.footer}>{tip.footer}</span>}
        </div>
    );
}
