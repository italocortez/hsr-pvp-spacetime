import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Dialog } from '@/components/Dialog/Dialog';
import { NO_AUTOFILL } from '@/lib/noAutofill';
import styles from './ConfirmByTypingDialog.module.css';

/*
 * A destructive action confirmed by typing a word (S14.5a: deleting the account; later any other action that cannot
 * be undone). On the shared `Dialog` (small card): the title, the body the caller writes (what happens, what stays),
 * a field asking for `phrase`, then "Keep" (first, so a held Enter keeps) and the danger button, which acts only once
 * the field holds the phrase (case and outer spaces ignored). While `busy` nothing closes it and the buttons do
 * nothing (`aria-disabled`); `error` is the module's refusal, in the dialog's error region.
 */

export type ConfirmByTypingDialogProps = {
    open: boolean;
    /** A close by the person (Keep, Escape, the close button). */
    onCancel: () => void;
    /** The danger button, pressed with the phrase typed. */
    onConfirm: () => void;
    title: string;
    /** What happens and what stays. */
    children: ReactNode;
    /** The word to type ("delete"). */
    phrase: string;
    /** The field's label ("Type delete to confirm"). */
    fieldLabel: string;
    confirmLabel: string;
    busyLabel: string;
    cancelLabel: string;
    closeLabel: string;
    busy?: boolean;
    error?: string | null;
};

/** Whether `typed` is the phrase (case and outer spaces ignored). */
export function matchesPhrase(typed: string, phrase: string): boolean {
    return typed.trim().toLowerCase() === phrase.trim().toLowerCase();
}

export function ConfirmByTypingDialog({
    open,
    onCancel,
    onConfirm,
    title,
    children,
    phrase,
    fieldLabel,
    confirmLabel,
    busyLabel,
    cancelLabel,
    closeLabel,
    busy = false,
    error = null,
}: ConfirmByTypingDialogProps) {
    const [typed, setTyped] = useState('');
    const fieldRef = useRef<HTMLInputElement>(null);
    const id = useId();
    const ready = matchesPhrase(typed, phrase);

    // A new opening starts empty.
    useEffect(() => {
        if (open) setTyped('');
    }, [open]);

    return (
        <Dialog
            open={open}
            onClose={() => onCancel()}
            title={title}
            describedBy={`${id}-body`}
            closeLabel={closeLabel}
            dismissible={!busy}
            initialFocus={fieldRef}
            className={styles.dialog}
            error={error}
            onSubmit={() => {
                if (ready && !busy) onConfirm();
            }}
            actions={
                <>
                    <button
                        type="button"
                        className={styles.button}
                        aria-disabled={busy || undefined}
                        onClick={() => {
                            if (!busy) onCancel();
                        }}
                    >
                        {cancelLabel}
                    </button>
                    <button
                        type="submit"
                        className={`${styles.button} ${styles.danger}`}
                        aria-disabled={!ready || busy || undefined}
                    >
                        {busy ? busyLabel : confirmLabel}
                    </button>
                </>
            }
        >
            <div id={`${id}-body`} className={styles.body}>
                {children}
            </div>
            <label className={styles.field}>
                <span className={styles.label}>{fieldLabel}</span>
                <input
                    ref={fieldRef}
                    type="text"
                    className={styles.input}
                    value={typed}
                    readOnly={busy}
                    {...NO_AUTOFILL}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    onChange={(e) => setTyped(e.currentTarget.value)}
                />
            </label>
        </Dialog>
    );
}
