import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, type FocusTarget } from '@/components/Dialog/Dialog';
import { LockIcon } from '@/components/Icons/Icons';
import { useFieldErrors } from '@/components/LobbySettingsForm/useFieldErrors';
import {
    defaultAccountName,
    GAME_ACCOUNT_NAME_MAX,
    type GameAccount,
    gameAccountNameError,
    ownsUid,
    regionLabel,
    regionOfUid,
    uidError,
} from '@/lib/gameAccounts';
import { NO_AUTOFILL } from '@/lib/noAutofill';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './RosterDialogs.module.css';
import { ROSTER_TEXT as TEXT } from './rosterText';

/*
 * Adding a game account (S14.5b2; A226 R4: a dialog, because the module needs the UID up front). The name is optional
 * (blank: the module names it "Account N"), up to 32 characters (A231 item 17); the UID is checked by the module's
 * rules before sending, with the module's own sentences (`lib/gameAccounts.ts`), and the region it gives is shown as
 * soon as the UID is valid. Before the person commits the dialog says the UID is fixed afterwards and that a moderator
 * can correct it. One of the person's own accounts holding the UID already is refused here (the module only marks
 * such accounts; see the step log). The module's refusals (the account limit, the rate limit) show in the dialog's
 * error region.
 *
 * Errors follow the repo's form pattern (`useFieldErrors`, web-guidance validate-input-after-interaction.md and
 * accessible-error-announcement.md): a field's error shows once it was left or changed, every error after a submit,
 * and a failed submit moves focus to the first invalid field.
 */

type Field = 'name' | 'uid';
const FIELDS: readonly Field[] = ['name', 'uid'];
const LABELS: Record<Field, string> = { name: TEXT.createNameLabel, uid: TEXT.createUidLabel };

type CreateGameAccountDialogProps = {
    open: boolean;
    /** The person's accounts now (the default name's number, the own-UID check). */
    accounts: readonly GameAccount[];
    onCancel: () => void;
    /** Sends `create_hsr_account`: null when done (the caller closes the dialog), else the sentence to show. */
    onCreate: (uid: string, name: string) => Promise<string | null>;
    /** Where focus goes when the control that opened it is gone (the empty state's button, after the first account). */
    fallbackFocus?: FocusTarget;
};

/**
 * Each opening is a new form (S14.5b2 fix S1): the form's state, `useFieldErrors`' touched fields included, lives in a
 * component keyed by the opening, so a reopened dialog never shows the errors of the last one. The key changes when
 * `open` turns true, in the same render (no effect, so the old form is never shown open); a close keeps the key, so
 * the dialog closes as itself and returns focus.
 */
export function CreateGameAccountDialog(props: CreateGameAccountDialogProps) {
    const [opening, setOpening] = useState(0);
    const [wasOpen, setWasOpen] = useState(props.open);
    if (props.open !== wasOpen) {
        setWasOpen(props.open);
        if (props.open) setOpening((n) => n + 1);
    }
    return <CreateGameAccountForm key={opening} {...props} />;
}

function CreateGameAccountForm({
    open,
    accounts,
    onCancel,
    onCreate,
    fallbackFocus,
}: CreateGameAccountDialogProps) {
    const id = useId();
    const [name, setName] = useState('');
    const [uid, setUid] = useState('');
    const [submitCount, setSubmitCount] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const alive = useRef(true);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);

    const errors: Partial<Record<Field, string>> = {};
    const nameError = gameAccountNameError(name, { allowBlank: true });
    if (nameError) errors.name = nameError;
    const uidProblem = uidError(uid) ?? (ownsUid(accounts, uid) ? TEXT.ownDuplicate : null);
    if (uidProblem) errors.uid = uidProblem;

    const { shows, touch, errorId, errorProps, announcement, containerRef } = useFieldErrors({
        fields: FIELDS,
        labels: LABELS,
        errors,
        submitCount,
        idPrefix: id,
    });

    const region = regionOfUid(uid);
    const fallback = defaultAccountName(accounts.length);

    const submit = async () => {
        if (busy) return;
        if (errors.name || errors.uid) {
            setSubmitCount((n) => n + 1);
            return;
        }
        setBusy(true);
        setError(null);
        const result = await onCreate(uid, name.trim());
        // The caller closes the dialog on success; a refusal keeps it open with the sentence.
        if (!alive.current) return;
        setBusy(false);
        if (result !== null) setError(result);
    };

    const errorLine = (key: Field) =>
        shows(key) ? (
            <p id={errorId(key)} className={styles.error}>
                {errors[key]}
            </p>
        ) : null;

    return (
        <Dialog
            open={open}
            onClose={() => onCancel()}
            title={TEXT.createTitle}
            size="sheet"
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
                        aria-disabled={busy || undefined}
                    >
                        {busy ? TEXT.creating : TEXT.create}
                    </button>
                </>
            }
        >
            <fieldset ref={containerRef} className={styles.fields}>
                <div className={styles.field}>
                    <label className={styles.label} htmlFor={`${id}-label`}>
                        {TEXT.createNameLabel}
                    </label>
                    <input
                        // Not "-name": nothing for an autofill heuristic to take for a person's name.
                        id={`${id}-label`}
                        className={styles.input}
                        type="text"
                        value={name}
                        maxLength={GAME_ACCOUNT_NAME_MAX}
                        placeholder={fallback}
                        readOnly={busy}
                        {...NO_AUTOFILL}
                        onChange={(e) => {
                            setName(e.currentTarget.value);
                            setError(null);
                        }}
                        onBlur={() => touch('name')}
                        {...errorProps('name')}
                        // The hint while there is no error (after `errorProps`, which sets only the error's id).
                        aria-describedby={shows('name') ? errorId('name') : `${id}-label-hint`}
                    />
                    {errorLine('name') ?? (
                        <p id={`${id}-label-hint`} className={styles.hint}>
                            {TEXT.createNameHint(fallback)}
                        </p>
                    )}
                </div>

                <div className={styles.field}>
                    <label className={styles.label} htmlFor={`${id}-uid`}>
                        {TEXT.createUidLabel}
                    </label>
                    <input
                        id={`${id}-uid`}
                        className={`${styles.input} ${styles.uid}`}
                        type="text"
                        inputMode="numeric"
                        value={uid}
                        maxLength={16}
                        placeholder="700000000"
                        readOnly={busy}
                        spellCheck={false}
                        {...NO_AUTOFILL}
                        onChange={(e) => {
                            // Digits only, as the mockup's field: spaces and separators from a paste go.
                            setUid(e.currentTarget.value.replace(/\D/g, ''));
                            setError(null);
                        }}
                        onBlur={() => touch('uid')}
                        {...errorProps('uid')}
                        // The hint (or the error) and the "fixed afterwards" line.
                        aria-describedby={`${shows('uid') ? errorId('uid') : `${id}-uid-hint`} ${id}-fixed`}
                    />
                    {errorLine('uid') ?? (
                        <p id={`${id}-uid-hint`} className={styles.hint}>
                            {TEXT.createUidHint}
                        </p>
                    )}
                    {region && !errors.uid && (
                        <p className={styles.note}>{TEXT.createRegion(regionLabel(region))}</p>
                    )}
                </div>

                <p id={`${id}-fixed`} className={styles.fixed}>
                    <LockIcon className={styles.fixedIcon} />
                    <span>{TEXT.createFixed}</span>
                </p>
            </fieldset>
            <p className={hidden.visuallyHidden} role="status">
                {announcement}
            </p>
        </Dialog>
    );
}
