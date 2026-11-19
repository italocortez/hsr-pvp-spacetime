import type { ReactNode } from 'react';
import styles from './StatTile.module.css';

/*
 * Summary tiles (S14.5d2): a row of headline numbers above a dashboard (dataviz: a stat tile, not a chart). From
 * design/mockups/profile.html `.statKpis` / `.statKpi`: card surface, radius 12, mono label in small caps, a 24px
 * tabular value, an optional note under it. `StatTiles` is a named group holding the list (a `dl`, so each label names
 * its value) and its
 * grid: four columns, two under 720px of its own width, one under 380px (an inline-size container on the list itself,
 * a grid child or a block, never a flex child inside another size container: Rule 6d).
 *
 * `accent` gives the value the iris tone (the mockup's Global tile); the label carries the meaning, the colour is only
 * an accent. Users: the profile's stats view; next the leaderboard's and a tournament's summaries.
 */

export function StatTiles({
    label,
    className,
    children,
}: {
    /** The list's accessible name ("Win rates this season"). */
    label: string;
    className?: string;
    children: ReactNode;
}) {
    return (
        // The name sits on a group around the list (a `fieldset`, the native group): a `dl` has no role, so a name
        // on it may be dropped (review M6).
        <div className={`${styles.wrap} ${className ?? ''}`}>
            <fieldset className={styles.group} aria-label={label}>
                <dl className={styles.tiles}>{children}</dl>
            </fieldset>
        </div>
    );
}

export function StatTile({
    label,
    value,
    note,
    accent = false,
    busy = false,
}: {
    label: string;
    value: ReactNode;
    /** A line under the value ("41 wins of 64 matches"). */
    note?: ReactNode;
    accent?: boolean;
    /** The value is still loading (shown as given, marked busy). */
    busy?: boolean;
}) {
    return (
        <div className={styles.tile}>
            <dt className={styles.label}>{label}</dt>
            <dd
                className={styles.value}
                data-accent={accent ? '' : undefined}
                aria-busy={busy || undefined}
            >
                {value}
            </dd>
            {note !== undefined && <dd className={styles.note}>{note}</dd>}
        </div>
    );
}
