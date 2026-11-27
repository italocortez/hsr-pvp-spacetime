import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, type FocusTarget } from '@/components/Dialog/Dialog';
import { copyOutcome, type GameAccount } from '@/lib/gameAccounts';
import styles from './RosterDialogs.module.css';
import { ROSTER_TEXT as TEXT } from './rosterText';

/*
 * "Copy roster to…" (S14.5b2; A226 R4 and A231 item 15: copy only, no move; S14.5w, A233 item 13: the mockup's
 * direction). The shown account is the source; the person picks one of their other accounts to copy into ("Copy to"),
 * and the dialog says what the copy does to that account in numbers before it is sent (`copyOutcome`: adds, changes,
 * keeps), read from the same rows the module will copy. A source with no characters leaves nothing to send.
 *
 * An account a lobby locks (`locked`, from `view_my_locked_accounts`) is listed but not offered (a disabled option
 * that says why); if none is left, the dialog says so. While it is open (fix pass, review L5): a lock that ends when
 * nothing could be chosen chooses the first account offered; a lock that starts on the chosen account holds the button
 * back and says why (the choice stays; another can be picked). The module's refusals (an account selected in a lobby,
 * the rate limit) show in the dialog's error region.
 */

export function CopyRosterDialog({
    open,
    source,
    targets,
    locked,
    onCancel,
    onTargetGone,
    onCopy,
    fallbackFocus,
}: {
    open: boolean;
    /** The shown account, copied out of. */
    source: GameAccount;
    /** The person's other accounts. */
    targets: readonly GameAccount[];
    /** The targets a lobby locks, with the lobby's code (not offered). */
    locked?: ReadonlyMap<number, string | undefined>;
    onCancel: () => void;
    /**
     * The chosen account left the list while the dialog was open and nothing was on its way (S14.5b2 fix S4): the
     * caller closes the dialog and says so. The dialog never moves on to another account by itself.
     */
    onTargetGone: (target: GameAccount) => void;
    /** Sends `migrate_roster` in copy mode: null when done (the caller closes), else the sentence to show. */
    onCopy: (target: GameAccount) => Promise<string | null>;
    /** Where focus goes when the control that opened it is gone. */
    fallbackFocus?: FocusTarget;
}) {
    const id = useId();
    const offered = targets.filter((t) => !locked?.has(t.id));
    const [targetId, setTargetId] = useState<number | undefined>(offered[0]?.id);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // The account last chosen, as it was: named by the caller if it disappears.
    const chosen = useRef<GameAccount | undefined>(undefined);

    // A new opening starts at the first account offered.
    // biome-ignore lint/correctness/useExhaustiveDependencies: only a new opening resets the choice
    useEffect(() => {
        if (!open) return;
        setTargetId(offered[0]?.id);
        setBusy(false);
        setError(null);
    }, [open]);

    // Fix pass (review L5a): opened with every target locked, nothing was chosen; once a lock ends, the first account
    // offered is chosen (the select shows it, so the choice must be it too). A chosen account is never replaced.
    const firstOffered = offered[0]?.id;
    if (open && !busy && targetId === undefined && firstOffered !== undefined) {
        setTargetId(firstOffered);
    }

    // No fall-back to another account: a chosen one that is gone leaves nothing to send until the caller closes.
    const target = targets.find((t) => t.id === targetId);
    if (target) chosen.current = target;
    const gone = open && !busy && targetId !== undefined && target === undefined;
    // biome-ignore lint/correctness/useExhaustiveDependencies: fires once per disappearance; the callback is the caller's
    useEffect(() => {
        if (gone && chosen.current) onTargetGone(chosen.current);
    }, [gone]);
    // A target locked after it was chosen is not sent to either.
    const targetLocked = target !== undefined && locked?.has(target.id) === true;
    const outcome = target ? copyOutcome(source, target) : undefined;
    const empty = source.characters.size === 0;
    const blocked = busy || !target || targetLocked || empty;

    const submit = async () => {
        if (blocked || !target) return;
        setBusy(true);
        setError(null);
        const result = await onCopy(target);
        setBusy(false);
        if (result !== null) setError(result);
    };

    // Fix pass (review L5b): a chosen account that a lobby locks meanwhile says why the button is held back.
    const isOutcome = !empty && offered.length > 0 && !targetLocked && !!target && !!outcome;
    const note = empty
        ? TEXT.copyEmpty(source.label)
        : offered.length === 0
          ? TEXT.copyNoTarget
          : target && targetLocked
            ? TEXT.copyChosenLocked(target.label, locked?.get(target.id))
            : target && outcome
              ? TEXT.copyOutcome(outcome.adds, outcome.changes, outcome.keeps, target.label)
              : null;

    return (
        <Dialog
            open={open}
            onClose={() => onCancel()}
            title={TEXT.copyTitle}
            description={TEXT.copyFromName(source.label)}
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
                <label className={styles.label} htmlFor={`${id}-target`}>
                    {TEXT.copyTargetLabel}
                </label>
                <select
                    id={`${id}-target`}
                    className={styles.select}
                    value={target?.id ?? ''}
                    disabled={busy}
                    onChange={(e) => {
                        setTargetId(Number(e.currentTarget.value));
                        setError(null);
                    }}
                >
                    {offered.length === 0 && <option value="" disabled />}
                    {targets.map((t) => {
                        const lock = locked?.has(t.id);
                        return (
                            <option key={t.id} value={t.id} disabled={lock}>
                                {t.label} · {t.uid}
                                {lock ? ` (${TEXT.copyTargetLocked(locked?.get(t.id))})` : ''}
                            </option>
                        );
                    })}
                </select>
            </div>
            <div className={styles.body}>
                <p>{TEXT.copyRule(source.label)}</p>
            </div>
            <p id={`${id}-outcome`} className={styles.note} aria-live="polite">
                {isOutcome ? <strong>{note}</strong> : note}
            </p>
        </Dialog>
    );
}
