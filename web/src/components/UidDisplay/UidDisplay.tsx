import { CheckIcon, CopyIcon } from '@/components/Icons/Icons';
import { regionLabel } from '@/lib/gameAccounts';
import { useCopyText } from '@/lib/useCopyText';
import styles from './UidDisplay.module.css';

/*
 * A game UID as read-only text with a copy button, and the region when given (S14.5b2). For every place that shows a
 * game account's UID: the profile's roster view now, the lobby room's account details and the staff tools later. A
 * UID is fixed once the account exists (A226 R4), so this is never a field.
 *
 * The copy follows web-guidance copy-button.md through the shared `useCopyText`: an icon button named for what it
 * copies, the tick while "copied", and a status line beside it (outside the button) that is the visible and the
 * spoken feedback for both outcomes.
 */

export type UidDisplayTexts = {
    /** The copy button's name ("Copy UID"). */
    copy: string;
    copied: string;
    failed: string;
};

export const UID_DISPLAY_TEXT: UidDisplayTexts = {
    copy: 'Copy UID',
    copied: 'UID copied',
    failed: 'Could not copy the UID',
};

export function UidDisplay({
    uid,
    region,
    texts: overrides,
    id,
}: {
    uid: string;
    /** As stored; shown after the UID ("· Europe") when given. */
    region?: string;
    texts?: Partial<UidDisplayTexts>;
    /** The id of the UID's text (a label's `htmlFor` cannot point at text; use `aria-labelledby` on a group). */
    id?: string;
}) {
    const texts = { ...UID_DISPLAY_TEXT, ...overrides };
    const { state, message, copy } = useCopyText(uid, {
        copied: texts.copied,
        failed: texts.failed,
    });
    return (
        <span className={styles.root}>
            <span id={id} className={styles.uid}>
                {uid}
            </span>
            {region !== undefined && <span className={styles.region}>· {regionLabel(region)}</span>}
            <button
                type="button"
                className={styles.copy}
                aria-label={texts.copy}
                title={texts.copy}
                data-state={state}
                onClick={() => void copy()}
            >
                {state === 'copied' ? (
                    <CheckIcon className={styles.icon} />
                ) : (
                    <CopyIcon className={styles.icon} />
                )}
            </button>
            <span className={styles.status} role="status" data-state={state}>
                {message}
            </span>
        </span>
    );
}
