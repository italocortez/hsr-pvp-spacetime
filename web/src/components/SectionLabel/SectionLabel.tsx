import type { ReactNode } from 'react';
import styles from './SectionLabel.module.css';

/*
 * A section's small heading with the gold lead rule and the hairline to the end (S14.5a; profile.html `.sectionLabel`,
 * the dashboards and settings pages of the later mockups use the same). An `h2` by default; `id` lets the section
 * take it as its name (`aria-labelledby`).
 */
export function SectionLabel({
    children,
    id,
    level = 2,
}: {
    children: ReactNode;
    id?: string;
    level?: 2 | 3;
}) {
    const Tag = level === 2 ? 'h2' : 'h3';
    return (
        <Tag id={id} className={styles.label}>
            {children}
        </Tag>
    );
}
