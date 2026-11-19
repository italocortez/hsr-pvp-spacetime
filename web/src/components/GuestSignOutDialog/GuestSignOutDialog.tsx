import { useRef } from 'react';
import { Dialog, type FocusTarget } from '@/components/Dialog/Dialog';
import styles from './GuestSignOutDialog.module.css';
import { GUEST_SIGN_OUT_TEXT } from './guestSignOutText';

/*
 * The guest's sign-out warning (S14.5a2, A231 item 8): a guest account lives only in this browser's token, so signing
 * out loses it for good. On the shared `Dialog` (small card): the warning, then "Sign out" (the danger button) and
 * "Link Discord" (the way to keep the account; it takes the first focus, so a held Enter keeps the account). Escape,
 * the back gesture and the close button cancel. The caller does the actions: the bar's account menu (sign out, or
 * open the shared sign-in dialog); any page that offers a guest's sign-out can use it the same way.
 */

export type GuestSignOutDialogProps = {
    open: boolean;
    /** A cancel by the person (Escape, the back gesture, the close button). */
    onCancel: () => void;
    /** "Link Discord": the caller closes this dialog and opens the sign-in dialog. */
    onLinkDiscord: () => void;
    /** "Sign out": the caller signs out. */
    onSignOut: () => void;
    /** Where focus goes after a cancel (the control that opened it, when that one is gone by then). */
    returnFocus?: FocusTarget;
    texts?: Partial<typeof GUEST_SIGN_OUT_TEXT>;
};

export function GuestSignOutDialog({
    open,
    onCancel,
    onLinkDiscord,
    onSignOut,
    returnFocus,
    texts: overrides,
}: GuestSignOutDialogProps) {
    const texts = { ...GUEST_SIGN_OUT_TEXT, ...overrides };
    const linkRef = useRef<HTMLButtonElement>(null);
    return (
        <Dialog
            open={open}
            onClose={() => onCancel()}
            title={texts.title}
            description={texts.body}
            closeLabel={texts.close}
            initialFocus={linkRef}
            returnFocus={returnFocus}
            className={styles.dialog}
            data-guest-sign-out=""
            actions={
                <>
                    <button
                        type="button"
                        className={`${styles.button} ${styles.danger}`}
                        onClick={onSignOut}
                    >
                        {texts.signOut}
                    </button>
                    <button
                        ref={linkRef}
                        type="button"
                        className={`${styles.button} ${styles.primary}`}
                        onClick={onLinkDiscord}
                    >
                        {texts.linkDiscord}
                    </button>
                </>
            }
        />
    );
}
