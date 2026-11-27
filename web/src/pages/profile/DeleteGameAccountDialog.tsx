import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, type FocusTarget } from '@/components/Dialog/Dialog';
import type { GameAccount } from '@/lib/gameAccounts';
import styles from './RosterDialogs.module.css';
import { ROSTER_TEXT as TEXT } from './rosterText';

/*
 * Deleting a game account (S14.5b2; research L2; A233 item 7: a dialog, the mockup's two-press button was removed in
 * S14.5w): a small dialog that names the account, its UID and what goes with it (its characters and rating), and says
 * when the active account goes and which one takes its place (the module activates the oldest remaining). "Keep
 * account" first and focused, so a held Enter keeps. The module's refusals (selected in a lobby, locked by a
 * tournament, the rate limit) show in the dialog's error region; a lock the page already knows of
 * (`view_my_locked_accounts`) keeps the dialog from opening at all.
 */

export function DeleteGameAccountDialog({
    open,
    account,
    othersRemain,
    onCancel,
    onDelete,
    fallbackFocus,
}: {
    open: boolean;
    account: GameAccount;
    /** Other accounts remain: one of them becomes active when this, the active one, goes. */
    othersRemain: boolean;
    onCancel: () => void;
    /** Sends `delete_hsr_account`: null when done (the caller closes), else the sentence to show. */
    onDelete: () => Promise<string | null>;
    /**
     * Where focus goes after a deletion (S14.5b2 fix S3): the button that opened the dialog went with the account, so
     * the browser's return of focus finds nothing.
     */
    fallbackFocus?: FocusTarget;
}) {
    const id = useId();
    const keepRef = useRef<HTMLButtonElement>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        setBusy(false);
        setError(null);
    }, [open]);

    const submit = async () => {
        if (busy) return;
        setBusy(true);
        setError(null);
        const result = await onDelete();
        setBusy(false);
        if (result !== null) setError(result);
    };

    return (
        <Dialog
            open={open}
            onClose={() => onCancel()}
            title={TEXT.deleteTitle}
            describedBy={`${id}-body`}
            closeLabel={TEXT.close}
            dismissible={!busy}
            initialFocus={keepRef}
            fallbackFocus={fallbackFocus}
            className={styles.dialog}
            error={error}
            onSubmit={() => void submit()}
            actions={
                <>
                    <button
                        ref={keepRef}
                        type="button"
                        className={styles.button}
                        aria-disabled={busy || undefined}
                        onClick={() => {
                            if (!busy) onCancel();
                        }}
                    >
                        {TEXT.keep}
                    </button>
                    <button
                        type="submit"
                        className={`${styles.button} ${styles.danger}`}
                        aria-disabled={busy || undefined}
                    >
                        {busy ? TEXT.deleting : TEXT.deleteConfirm}
                    </button>
                </>
            }
        >
            <div id={`${id}-body`} className={styles.body}>
                <p>{TEXT.deleteBody(account.label, account.uid, account.characters.size)}</p>
                {account.isActive && othersRemain && <p>{TEXT.deleteActive}</p>}
                <p>{TEXT.deleteFinal}</p>
            </div>
        </Dialog>
    );
}
