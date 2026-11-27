import type { ReactNode } from 'react';
import { LockIcon } from '@/components/Icons/Icons';
import styles from './LockNote.module.css';

/*
 * Why something is locked (S14.5w, A233 item 6): the padlock, what locks it ("In lobby K7QX2") with an optional way
 * there ("Go to lobby"), and an optional second line saying what the lock holds back. For every place that shows a
 * lock: the roster's game account and its character grid now, the lobby room's account selection later.
 *
 * The reason is visible text, so it reaches touch and keyboard alike (never a `title`). A control the lock holds back
 * stays focusable (`aria-disabled`) and points here with `aria-describedby={id}`. `tone`: `warning` (the roster's
 * lock), `quiet` (a lock that only explains, such as the active account held by another account's lobby).
 */

export type LockNoteProps = {
    /** For `aria-describedby` on the controls the lock holds back. */
    id?: string;
    /** What locks it ("In lobby K7QX2"). */
    title: ReactNode;
    /** A link or button after the title ("Go to lobby"). */
    action?: ReactNode;
    /** What the lock holds back, under the title. */
    detail?: ReactNode;
    tone?: 'warning' | 'quiet';
    className?: string;
};

export function LockNote({
    id,
    title,
    action,
    detail,
    tone = 'warning',
    className,
}: LockNoteProps) {
    return (
        <div
            id={id}
            className={className ? `${styles.note} ${className}` : styles.note}
            data-tone={tone}
            data-lock-note=""
        >
            <LockIcon className={styles.icon} />
            <p className={styles.title}>
                <span className={styles.what}>{title}</span>
                {action && (
                    <>
                        {' '}
                        <span className={styles.action}>{action}</span>
                    </>
                )}
            </p>
            {detail && <p className={styles.detail}>{detail}</p>}
        </div>
    );
}
