import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, type FocusTarget } from '@/components/Dialog/Dialog';
import { copyOutcome, type GameAccount } from '@/lib/gameAccounts';
import styles from './RosterDialogs.module.css';
import { ROSTER_TEXT as TEXT } from './rosterText';

/*
 * Copying a roster into the shown account (S14.5b2; A226 R4 and A231 item 15: copy only, no move). The person picks
 * one of their other accounts; the dialog says what the copy does to this account in numbers before it is sent
 * (`copyOutcome`: adds, changes, keeps), read from the same rows the module will copy. A source with no characters
 * leaves nothing to send. The module's refusals (an account selected in a lobby, the rate limit) show in the dialog's
 * error region. Deviation from the mockup, from the brief: the mockup copies the shown account "to" another; here the
 * shown account receives ("Copy roster from…"), so the numbers are about the account on screen.
 */

export function CopyRosterDialog({
    open,
    target,
    sources,
    onCancel,
    onSourceGone,
    onCopy,
    fallbackFocus,
}: {
    open: boolean;
    /** The shown account, which receives the copy. */
    target: GameAccount;
    /** The person's other accounts. */
    sources: readonly GameAccount[];
    onCancel: () => void;
    /**
     * The chosen account left the list while the dialog was open and nothing was on its way (S14.5b2 fix S4): the
     * caller closes the dialog and says so. The dialog never moves on to another account by itself.
     */
    onSourceGone: (source: GameAccount) => void;
    /** Sends `migrate_roster` in copy mode: null when done (the caller closes), else the sentence to show. */
    onCopy: (source: GameAccount) => Promise<string | null>;
    /** Where focus goes when the control that opened it is gone. */
    fallbackFocus?: FocusTarget;
}) {
    const id = useId();
    const [sourceId, setSourceId] = useState<number | undefined>(sources[0]?.id);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // The account last chosen, as it was: named by the caller if it disappears.
    const chosen = useRef<GameAccount | undefined>(undefined);

    // A new opening starts at the first other account.
    // biome-ignore lint/correctness/useExhaustiveDependencies: only a new opening resets the choice
    useEffect(() => {
        if (!open) return;
        setSourceId(sources[0]?.id);
        setBusy(false);
        setError(null);
    }, [open]);

    // No fall-back to another account: a chosen one that is gone leaves nothing to send until the caller closes.
    const source = sources.find((s) => s.id === sourceId);
    if (source) chosen.current = source;
    const gone = open && !busy && sourceId !== undefined && source === undefined;
    // biome-ignore lint/correctness/useExhaustiveDependencies: fires once per disappearance; the callback is the caller's
    useEffect(() => {
        if (gone && chosen.current) onSourceGone(chosen.current);
    }, [gone]);
    const outcome = source ? copyOutcome(source, target) : undefined;
    const empty = source !== undefined && source.characters.size === 0;
    const blocked = busy || !source || empty;

    const submit = async () => {
        if (blocked || !source) return;
        setBusy(true);
        setError(null);
        const result = await onCopy(source);
        setBusy(false);
        if (result !== null) setError(result);
    };

    return (
        <Dialog
            open={open}
            onClose={() => onCancel()}
            title={TEXT.copyTitle}
            description={TEXT.copyInto(target.label)}
            closeLabel={TEXT.close}
            dismissible={!busy}
            fallbackFocus={fallbackFocus}
            className={styles.dialog}
            error={error}
            onSubmit={() => void submit()}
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
                        {TEXT.cancel}
                    </button>
                    <button
                        type="submit"
                        className={`${styles.button} ${styles.primary}`}
                        aria-disabled={blocked || undefined}
                        aria-describedby={`${id}-outcome`}
                    >
                        {busy ? TEXT.copying : TEXT.copyConfirm}
                    </button>
                </>
            }
        >
            <div className={styles.field}>
                <label className={styles.label} htmlFor={`${id}-source`}>
                    {TEXT.copySourceLabel}
                </label>
                <select
                    id={`${id}-source`}
                    className={styles.select}
                    value={source?.id ?? ''}
                    disabled={busy}
                    onChange={(e) => {
                        setSourceId(Number(e.currentTarget.value));
                        setError(null);
                    }}
                >
                    {sources.map((s) => (
                        <option key={s.id} value={s.id}>
                            {s.label} · {s.uid}
                        </option>
                    ))}
                </select>
            </div>
            <div className={styles.body}>
                <p>{TEXT.copyRule}</p>
            </div>
            <p id={`${id}-outcome`} className={styles.note} aria-live="polite">
                {source && outcome && !empty ? (
                    <strong>
                        {TEXT.copyOutcome(outcome.adds, outcome.changes, outcome.keeps)}
                    </strong>
                ) : source ? (
                    TEXT.copyEmpty(source.label)
                ) : null}
            </p>
        </Dialog>
    );
}
