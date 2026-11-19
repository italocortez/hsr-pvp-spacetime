import type { CSSProperties } from 'react';
import styles from './ChartLegend.module.css';

/*
 * The shared charts' legend (S14.5d1): a swatch for bars, a short line key for lines (dashed when the series is),
 * labels in text colour, never the series colour (dataviz). Hidden from assistive technology by default: a chart's
 * table or its accessible names already say which value belongs to which series.
 */

export type ChartLegendItem = {
    key: string;
    label: string;
    /** A CSS colour ("var(--chart-line-moc)"). */
    color: string;
    form?: 'swatch' | 'line';
    dash?: boolean;
    /** A heavier key (the emphasised line). */
    emphasis?: boolean;
};

export function ChartLegend({
    items,
    hidden = true,
    className,
}: {
    items: readonly ChartLegendItem[];
    /** False: the legend is read by assistive technology (a chart whose marks carry no names). */
    hidden?: boolean;
    className?: string;
}) {
    if (items.length === 0) return null;
    return (
        <ul
            className={`${styles.legend} ${className ?? ''}`}
            aria-hidden={hidden ? 'true' : undefined}
        >
            {items.map((item) => (
                <li key={item.key}>
                    <i
                        className={styles.key}
                        data-form={item.form ?? 'swatch'}
                        data-dash={item.dash ? '' : undefined}
                        data-emphasis={item.emphasis ? '' : undefined}
                        style={{ '--key-color': item.color } as CSSProperties}
                    />
                    {item.label}
                </li>
            ))}
        </ul>
    );
}
