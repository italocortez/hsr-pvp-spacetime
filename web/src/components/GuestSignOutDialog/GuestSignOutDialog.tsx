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
 *
 * In a lobby (S14.5w, A233 item 1: `lobby`, the membership that is not finished): a guest cannot sign out until they
 * leave it. The dialog says so and offers "Go to lobby" and "Link Discord" (still first focus); there is no "Sign out".
 * The caller passes the lobby the same pick as everywhere (`currentLobbyOf`), so the form follows the rows: leaving
 * the lobby in another tab brings "Sign out" back.
 */

export type GuestSignOutDialogProps = {
    open: boolean;
    /** A cancel by the person (Escape, the back gesture, the close button). */
    onCancel: () => void;
    /** "Link Discord": the caller closes this dialog and opens the sign-in dialog. */
    onLinkDiscord: () => void;
    /** "Sign out": the caller signs out. Not offered while `lobby` is set. */
    onSignOut: () => void;
    /** The lobby the guest is in now (its join code): sign-out waits until they leave it. */
    lobby?: { code: string };
    /** "Go to lobby": the caller closes this dialog and opens the lobby. */
    onGoToLobby?: () => void;
    /** Where focus goes after a cancel (the control that opened it, when that one is gone by then). */
    returnFocus?: FocusTarget;
    texts?: Partial<typeof GUEST_SIGN_OUT_TEXT>;
};

export function GuestSignOutDialog({
    open,
    onCancel,
    onLinkDiscord,
    onSignOut,
    lobby,
    onGoToLobby,
    returnFocus,
    texts: overrides,
}: GuestSignOutDialogProps) {
    const texts = { ...GUEST_SIGN_OUT_TEXT, ...overrides };
    const linkRef = useRef<HTMLButtonElement>(null);
    return (
        <Dialog
            open={open}
            onClose={() => onCancel()}
            title={lobby ? texts.inLobbyTitle : texts.title}
            description={lobby ? texts.inLobbyBody(lobby.code) : texts.body}
            closeLabel={texts.close}
            initialFocus={linkRef}
            returnFocus={returnFocus}
            className={styles.dialog}
            data-guest-sign-out=""
            data-in-lobby={lobby ? '' : undefined}
            actions={
                <>
                    {lobby ? (
                        <button
                            type="button"
                            className={`${styles.button} ${styles.secondary}`}
                            onClick={() => onGoToLobby?.()}
                        >
                            {texts.goToLobby}
                        </button>
                    ) : (
                        <button
                            type="button"
                            className={`${styles.button} ${styles.danger}`}
                            onClick={onSignOut}
                        >
                            {texts.signOut}
                        </button>
                    )}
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
