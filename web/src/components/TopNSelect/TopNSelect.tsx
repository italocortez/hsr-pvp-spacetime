import styles from './TopNSelect.module.css';

/*
 * A chart's "Top N" select (S14.5d2), for a `ChartCard`'s action slot: a native `<select>` (web-guidance
 * branded-select-styling: the platform control, only its box styled) named by `label`, with "Top n" options and
 * "All". From design/mockups/profile.html `.chartN`. Users: the profile's stats charts; next any ranked chart.
 */

export type TopNValue = number | 'all';

export function TopNSelect({
    label,
    value,
    options,
    onChange,
    allLabel = 'All',
    optionLabel = (n: number) => `Top ${n}`,
}: {
    /** The select's accessible name ("Top characters to show"). */
    label: string;
    value: TopNValue;
    /** The counts offered before "All" ([5, 8]). */
    options: readonly number[];
    onChange: (value: TopNValue) => void;
    allLabel?: string;
    optionLabel?: (n: number) => string;
}) {
    return (
        <select
            className={styles.select}
            aria-label={label}
            value={String(value)}
            onChange={(e) => onChange(e.target.value === 'all' ? 'all' : Number(e.target.value))}
        >
            {options.map((n) => (
                <option key={n} value={String(n)}>
                    {optionLabel(n)}
                </option>
            ))}
            <option value="all">{allLabel}</option>
        </select>
    );
}
