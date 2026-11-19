import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { PencilIcon } from '@/components/Icons/Icons';
import { NO_AUTOFILL } from '@/lib/noAutofill';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './InlineEditField.module.css';

/*
 * A value shown as text with a pencil button that turns it into a field (S14.5a: the profile's display name and
 * username; any page that renames something in place). Two forms, the profile's look question L1:
 *
 * - `inline` (the mockup's): the field takes the text's place and look (the caller's `inputClassName`); Enter or
 *   leaving the field saves (unless `saveOnBlur` is false), Escape puts the old value back.
 * - `panel`: the field in a box with a character counter and Save / Cancel; Enter saves, Escape cancels, leaving the
 *   field keeps it open.
 *
 * Not a contenteditable heading (the mockup's): a real `input` keeps IME, paste and screen readers plain. The caller
 * owns the rules: `validate` returns the sentence for a draft the rule refuses (shown once the person pauses, leaves
 * the field or tries to save), `note` is a line the caller computes while typing (a "taken" check), and `onSave`
 * returns null when saved or the sentence to show (the module's refusal). A draft equal to the value closes without a
 * call. After a save from Enter or Save, focus goes back to the pencil button and "Saved." is read out.
 *
 * Leaving the field (S14.5a-fix, review S1 to S3):
 * - A blur while the window itself lost focus (Alt+Tab, another app) is ignored: nothing saves, nothing closes.
 * - `saveOnBlur` false (a rate-limited value such as the username): leaving with a changed draft keeps the field open
 *   with its draft and shows the rule's sentence if any; only Enter or Save sends it.
 * - A save started by leaving never moves focus: the person is somewhere else by the time it resolves.
 * - A refused draft never pulls focus back on leaving (Tab always leaves); Enter or Save refocus the field.
 */

export type InlineEditNote = { text: string; tone: 'quiet' | 'ok' | 'error' };

export type InlineEditFieldProps = {
    /** The field's accessible name ("Display name"). */
    label: string;
    /** The pencil button's accessible name ("Edit display name"). */
    editLabel: string;
    /** The saved value, the field's starting text. */
    value: string;
    /** The value as text (an `h1`, a pill); shown while not editing, beside the pencil. */
    children: ReactNode;
    form?: 'inline' | 'panel';
    maxLength: number;
    /** The rule's sentence for a draft, or null when the rule accepts it. */
    validate?: (draft: string) => string | null;
    /** Called with every change of the draft while editing, and with null when editing ends. */
    onDraftChange?: (draft: string | null) => void;
    /** A line under the field the caller computes (checking, available, taken). An `error` note blocks Save. */
    note?: InlineEditNote | null;
    /** Saves the draft: null when done, else the sentence to show. Never rejects. */
    onSave: (draft: string) => Promise<string | null>;
    /** The input's class in the `inline` form (the text's look). */
    inputClassName?: string;
    /** A class on the root, for the caller's layout. */
    className?: string;
    /** `inline` form: leaving the field with a changed draft saves it (default). False keeps the draft open instead. */
    saveOnBlur?: boolean;
    /** Rewrites the text as it is typed (lowercase for a username); the draft is the rewritten text. */
    transform?: (raw: string) => string;
    /** Shown only while editing, before the field (a visually hidden heading that keeps the page's `h1`). */
    whileEditing?: ReactNode;
    /** Texts (defaults in English). */
    texts?: Partial<typeof DEFAULT_TEXTS>;
};

export const DEFAULT_TEXTS = {
    save: 'Save',
    cancel: 'Cancel',
    saving: 'Saving…',
    saved: 'Saved.',
    counter: (n: number, max: number) => `${n} / ${max}`,
};

/** How long the rule waits after the last keystroke before it shows its sentence. */
export const RULE_PAUSE_MS = 600;

export function InlineEditField({
    label,
    editLabel,
    value,
    children,
    form = 'inline',
    maxLength,
    validate,
    onDraftChange,
    note,
    onSave,
    inputClassName,
    className,
    saveOnBlur = true,
    transform,
    whileEditing,
    texts: textOverrides,
}: InlineEditFieldProps) {
    const texts = { ...DEFAULT_TEXTS, ...textOverrides };
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(value);
    const [saving, setSaving] = useState(false);
    const [showRule, setShowRule] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [announce, setAnnounce] = useState('');
    const [repeat, setRepeat] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const editRef = useRef<HTMLButtonElement>(null);
    const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const alive = useRef(true);
    const focusEdit = useRef(false);
    const closing = useRef(false);
    const id = useId();
    const errorId = `${id}-error`;
    const noteId = `${id}-note`;
    const counterId = `${id}-counter`;

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            clearTimeout(pause.current);
        };
    }, []);

    useEffect(() => {
        if (editing) {
            inputRef.current?.focus();
            inputRef.current?.select();
        } else if (focusEdit.current) {
            focusEdit.current = false;
            editRef.current?.focus();
        }
    }, [editing]);

    const ruleError = validate ? validate(draft) : null;
    const shownError = error ?? (showRule ? ruleError : null);
    const noteShown = shownError === null && note ? note : null;
    const invalid = shownError !== null || noteShown?.tone === 'error';
    // What the status region reads while editing: an error, or a note that says something ("Available", "taken");
    // a quiet note ("Checking…") stays silent. `repeat` adds a no-break space so the same sentence is read again.
    const spoken =
        shownError ?? (noteShown && noteShown.tone !== 'quiet' ? noteShown.text : null) ?? '';

    const start = () => {
        closing.current = false;
        setDraft(value);
        setError(null);
        setShowRule(false);
        setAnnounce('');
        setRepeat(false);
        setEditing(true);
        onDraftChange?.(value);
    };

    const stop = (returnFocus: boolean) => {
        // The field leaves the page: the blur that removal may fire must not save.
        closing.current = true;
        clearTimeout(pause.current);
        focusEdit.current = returnFocus;
        setEditing(false);
        setError(null);
        setShowRule(false);
        onDraftChange?.(null);
    };

    const change = (input: HTMLInputElement) => {
        let next = input.value;
        if (transform) {
            const rewritten = transform(next);
            if (rewritten !== next) {
                // Rewrite the field itself first, caret kept: React then finds the value it expects and leaves it.
                const { selectionStart, selectionEnd } = input;
                input.value = rewritten;
                if (selectionStart !== null && selectionEnd !== null)
                    input.setSelectionRange(selectionStart, selectionEnd);
                next = rewritten;
            }
        }
        setDraft(next);
        setError(null);
        setShowRule(false);
        onDraftChange?.(next);
        clearTimeout(pause.current);
        pause.current = setTimeout(() => {
            if (alive.current) setShowRule(true);
        }, RULE_PAUSE_MS);
    };

    /** `fromBlur`: started by leaving the field, so it never moves focus (S1, S3). */
    const save = async (fromBlur: boolean) => {
        if (saving) return;
        if (draft.trim() === value.trim()) {
            stop(!fromBlur);
            return;
        }
        if (ruleError !== null) {
            setShowRule(true);
            if (!fromBlur) {
                inputRef.current?.focus();
                setRepeat((r) => !r);
            }
            return;
        }
        if (note?.tone === 'error') {
            if (!fromBlur) {
                inputRef.current?.focus();
                // Say again why nothing happened (S5): the region reads a changed text only.
                setRepeat((r) => !r);
            }
            return;
        }
        setSaving(true);
        const result = await onSave(draft);
        if (!alive.current) return;
        setSaving(false);
        if (result === null) {
            // Back to the pencil only when focus has nowhere better to be: a blur save leaves it where it went.
            const active = document.activeElement;
            const lost = active === null || active === document.body || active === inputRef.current;
            stop(!fromBlur || lost);
            setAnnounce(texts.saved);
        } else {
            setError(result);
            if (!fromBlur) inputRef.current?.focus();
        }
    };

    const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        // An IME composition's Enter picks a candidate; it does not save.
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            void save(false);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            if (!saving) stop(true);
        }
    };

    const blur = () => {
        if (form !== 'inline' || saving || closing.current) return;
        // The window lost focus (Alt+Tab, another app): the person has not left the field (S2).
        if (!document.hasFocus()) return;
        // An unchanged draft just closes.
        if (draft.trim() === value.trim()) stop(false);
        // Leaving saves (the mockup's), unless the caller turned it off: then the draft stays open, its rule shown.
        else if (saveOnBlur) void save(true);
        else if (ruleError !== null) setShowRule(true);
    };

    const described = [
        form === 'panel' ? counterId : null,
        shownError !== null ? errorId : null,
        noteShown ? noteId : null,
    ]
        .filter(Boolean)
        .join(' ');

    return (
        <div className={className ? `${styles.root} ${className}` : styles.root} data-form={form}>
            {editing && whileEditing}
            {editing ? (
                <div className={styles.editor}>
                    <div className={styles.row}>
                        <label className={hidden.visuallyHidden} htmlFor={`${id}-input`}>
                            {label}
                        </label>
                        <input
                            ref={inputRef}
                            id={`${id}-input`}
                            type="text"
                            className={
                                form === 'inline' && inputClassName
                                    ? `${styles.input} ${inputClassName}`
                                    : styles.input
                            }
                            value={draft}
                            maxLength={maxLength}
                            readOnly={saving}
                            aria-busy={saving || undefined}
                            aria-invalid={invalid}
                            aria-describedby={described || undefined}
                            {...NO_AUTOFILL}
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            onChange={(e) => change(e.currentTarget)}
                            onKeyDown={keyDown}
                            onBlur={blur}
                        />
                        {form === 'panel' && (
                            <div className={styles.actions}>
                                <button
                                    type="button"
                                    className={`${styles.button} ${styles.primary}`}
                                    aria-disabled={saving || undefined}
                                    onClick={() => void save(false)}
                                >
                                    {saving ? texts.saving : texts.save}
                                </button>
                                <button
                                    type="button"
                                    className={styles.button}
                                    aria-disabled={saving || undefined}
                                    onClick={() => {
                                        if (!saving) stop(true);
                                    }}
                                >
                                    {texts.cancel}
                                </button>
                            </div>
                        )}
                    </div>
                    <div className={styles.lines}>
                        {form === 'panel' && (
                            <span id={counterId} className={styles.counter}>
                                {texts.counter(draft.trim().length, maxLength)}
                            </span>
                        )}
                        {shownError !== null && (
                            <span id={errorId} className={styles.error}>
                                {shownError}
                            </span>
                        )}
                        {noteShown && (
                            <span id={noteId} className={styles.note} data-tone={noteShown.tone}>
                                {noteShown.text}
                            </span>
                        )}
                        {form === 'inline' && saving && (
                            <span className={styles.note} data-tone="quiet">
                                {texts.saving}
                            </span>
                        )}
                    </div>
                </div>
            ) : (
                <div className={styles.view}>
                    {children}
                    <button
                        ref={editRef}
                        type="button"
                        className={styles.edit}
                        aria-label={editLabel}
                        title={editLabel}
                        onClick={start}
                    >
                        <PencilIcon className={styles.editIcon} />
                    </button>
                </div>
            )}
            <p className={hidden.visuallyHidden} role="status">
                {announce || (editing && spoken ? `${spoken}${repeat ? ' ' : ''}` : '')}
            </p>
        </div>
    );
}
