import { Link } from '@tanstack/react-router';
import type { ReactNode, Ref } from 'react';
import type { FileRouteTypes } from '@/routeTree.gen';
import styles from './ActionCard.module.css';

/** An in-app path without route params. */
type FixedPath = Exclude<FileRouteTypes['to'], `${string}$${string}`>;

/*
 * A card that names a thing and its value, and may lead somewhere (S14.5a, the profile's mockup `.featCard` and
 * `.setCard`; dashboards and settings pages later). Two looks:
 *
 * - `feature`: a round icon well, a small label, the value in large type, an optional link line under it.
 * - `setting`: an inline icon, the label over the value, an end mark (a chevron, a tick).
 *
 * The element follows what it does: a router link with `to`, a button with `onClick`, otherwise a plain box (a
 * value with nothing to open). `tone` colours the icon (`gold`), the Discord link (`discord`) or a destructive
 * action (`danger`). The accessible name of a link or button is its text.
 */

export type ActionCardProps = {
    variant?: 'feature' | 'setting';
    tone?: 'default' | 'gold' | 'discord' | 'danger' | 'ok';
    icon: ReactNode;
    label: ReactNode;
    value: ReactNode;
    /** `feature`: a link line under the value ("View card"). */
    hint?: ReactNode;
    /** `setting`: the mark at the end. */
    end?: ReactNode;
    /** The value and end mark in the success colour (a done state: "Linked"). */
    positive?: boolean;
    to?: FixedPath;
    onClick?: () => void;
    /** `aria-haspopup` for a button that opens a dialog. */
    opensDialog?: boolean;
    buttonRef?: Ref<HTMLButtonElement>;
};

export function ActionCard({
    variant = 'feature',
    tone = 'default',
    icon,
    label,
    value,
    hint,
    end,
    positive = false,
    to,
    onClick,
    opensDialog = false,
    buttonRef,
}: ActionCardProps) {
    const content = (
        <>
            <span className={styles.icon} aria-hidden="true">
                {icon}
            </span>
            <span className={styles.body}>
                <span className={styles.label}>{label}</span>
                {/* One line with an ellipsis: a text value keeps its whole text as the hover title (review M14). */}
                <span
                    className={styles.value}
                    title={typeof value === 'string' ? value : undefined}
                >
                    {value}
                </span>
                {hint && variant === 'feature' && <span className={styles.hint}>{hint}</span>}
            </span>
            {end && variant === 'setting' && (
                <span className={styles.end} aria-hidden="true">
                    {end}
                </span>
            )}
        </>
    );
    const common = {
        className: styles.card,
        'data-variant': variant,
        'data-tone': tone,
        'data-positive': positive ? '' : undefined,
    };
    if (to) {
        return (
            <Link to={to} {...common} data-interactive="">
                {content}
            </Link>
        );
    }
    if (onClick) {
        return (
            <button
                ref={buttonRef}
                type="button"
                onClick={onClick}
                aria-haspopup={opensDialog ? 'dialog' : undefined}
                {...common}
                data-interactive=""
            >
                {content}
            </button>
        );
    }
    return <div {...common}>{content}</div>;
}
