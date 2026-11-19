import { type ReactNode, useId } from 'react';
import styles from './ChartCard.module.css';

/*
 * The frame of one chart (S14.5d1): a titled section with an optional subtitle, an optional action at the top right
 * (a "Top N" select) and the chart as its body. `wide` spans the whole row of a grid of cards. The body is a grid,
 * not a flex box, so a chart inside may be a size container (Rule 6d).
 */

export type ChartCardProps = {
    title: string;
    subtitle?: ReactNode;
    /** Top right, beside the title (a select or a small button). */
    action?: ReactNode;
    wide?: boolean;
    /** The title's heading level (3 by default). */
    level?: 2 | 3 | 4;
    className?: string;
    children: ReactNode;
};

export function ChartCard({
    title,
    subtitle,
    action,
    wide,
    level = 3,
    className,
    children,
}: ChartCardProps) {
    const id = useId();
    const Heading = `h${level}` as 'h3';
    return (
        <section
            className={`${styles.card} ${className ?? ''}`}
            aria-labelledby={id}
            data-wide={wide ? '' : undefined}
        >
            <div className={styles.head}>
                <div className={styles.titles}>
                    <Heading id={id} className={styles.title}>
                        {title}
                    </Heading>
                    {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
                </div>
                {action && <div className={styles.action}>{action}</div>}
            </div>
            <div className={styles.body}>{children}</div>
        </section>
    );
}
