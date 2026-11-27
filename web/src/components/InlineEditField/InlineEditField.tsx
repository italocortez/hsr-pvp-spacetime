import {
    type FocusEvent,
    type KeyboardEvent,
    type MutableRefObject,
    type ReactNode,
    type RefObject,
    useEffect,
    useId,
    useRef,
    useState,
} from 'react';
import { CloseIcon, PencilIcon } from '@/components/Icons/Icons';
import { NO_AUTOFILL } from '@/lib/noAutofill';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './InlineEditField.module.css';

/*
 * A value shown as text with a pencil button that turns it into a field in its place (S14.5a: the profile's display
 * name and username; any page that renames something in place). The mockup's edit-in-place field (A231 item 3): the
 * field takes the text's place and look (the caller's `inputClassName`). Enter saves, leaving the field (a click or
 * Tab elsewhere on the page) saves, Escape puts the old value back.
 *
 * Not a contenteditable heading (the mockup's): a real `input` keeps IME, paste and screen readers plain. The caller
 * owns the rules: `validate` returns the sentence for a draft the rule refuses (shown once the person pauses, leaves
 * the field or tries to save), `note` is a line the caller computes while typing (a "taken" check), and `onSave`
 * returns null when saved or the sentence to show (the module's refusal). A draft equal to the value closes without a
 * call. After a save from Enter, focus goes back to the pencil button and "Saved." is read out.
 *
 * Leaving the field (S14.5a-fix, review S1 to S3; A231 item 3; S14.5a2-fix, review S1 to S3, S5, M1, M3):
 * - A blur while the window or the tab itself lost focus (Alt+Tab, another app, another browser tab) is ignored:
 *   nothing saves, nothing closes, the draft stays.
 * - The first blur within RETURN_GRACE_MS of the window getting focus back is the click that brought the window back,
 *   not a click elsewhere: nothing saves. The field is then "parked" (open, unfocused): the next click outside it, or
 *   a Tab out of it, counts as leaving and saves. The same window applies to a parked field: the click that brings
 *   the window back never saves it (fix2 S3).
 * - A parked field leaves on a completed click outside it (press and release: the `click` event), not on the press
 *   (fix2 M2): a touch that starts a scroll and a press on the page's scrollbar fire no click, so they save nothing.
 * - A module refusal already shown, on a draft not changed since (any change clears it), is not sent again by
 *   leaving the field: the field keeps the draft and the sentence (fix2 S1); Enter sends it again on purpose.
 * - `onSave` rejecting (it should not) counts as a refusal with `texts.failed`, so no save stays in flight for good.
 * - Focus or a press on a `companions` element (the username's info icon) or on the field's own cancel button is not
 *   leaving either: the field parks the same way, and the next press or focus outside both leaves.
 * - Leaving with a draft the rule refuses, or one the caller's `error` note blocks ("taken"), sends nothing: the field
 *   stays open with its draft and the sentence, so the person sees why nothing was saved; the old value stays saved.
 *   Escape, or the cancel button, closes it with the old value.
 * - The cancel button (a cross) shows while the field is open and unfocused, or shows an error: a touch keyboard has
 *   no Escape. While the person is simply typing the field keeps the mockup's look.
 * - A save started by leaving never moves focus: the person is somewhere else by the time it resolves. A refused Enter
 *   save takes focus back only when focus has nowhere better to be (still in the field, or on the page's body).
 * - `flushRef`: the page's leave guard (`useSaveBeforeLeaving`) asks the field before a navigation. An open changed
 *   draft is saved as a click elsewhere would save it; a save in flight is waited for. It answers false only for a
 *   save the module refused, which the field then shows; a draft already refused, or one the rule refuses, is dropped.
 * - The line under the field keeps its height while editing (a `hint`, or nothing), so the sentence appearing does not
 *   move the page.
 */

export type InlineEditNote = { text: string; tone: 'quiet' | 'ok' | 'error' };

/** Saves an open draft before a navigation: true when the page may leave, false to stay (a refusal is shown). */
export type InlineEditFlush = () => Promise<boolean>;

export type InlineEditFieldProps = {
    /** The field's accessible name ("Display name"). */
    label: string;
    /** The pencil button's accessible name ("Edit display name"). */
    editLabel: string;
    /** The saved value, the field's starting text. */
    value: string;
    /** The value as text (an `h1`, a pill); shown while not editing, beside the pencil. */
    children: ReactNode;
    maxLength: number;
    /** The rule's sentence for a draft, or null when the rule accepts it. */
    validate?: (draft: string) => string | null;
    /** Called with every change of the draft while editing, and with null when editing ends. */
    onDraftChange?: (draft: string | null) => void;
    /** A line under the field the caller computes (checking, available, taken). An `error` note blocks a save. */
    note?: InlineEditNote | null;
    /** A quiet line under the field while editing, when nothing else shows there ("One change per hour."). */
    hint?: string;
    /** Saves the draft: null when done, else the sentence to show. Never rejects. */
    onSave: (draft: string) => Promise<string | null>;
    /** Elements beside the field whose focus or press is not leaving it (an info icon about the rule). */
    companions?: readonly RefObject<HTMLElement | null>[];
    /** Set to the field's flush while mounted, for the page's leave guard (`useSaveBeforeLeaving`). */
    flushRef?: MutableRefObject<InlineEditFlush | null>;
    /** The input's class (the text's look). */
    inputClassName?: string;
    /** A class on the root, for the caller's layout. */
    className?: string;
    /** Rewrites the text as it is typed (lowercase for a username); the draft is the rewritten text. */
    transform?: (raw: string) => string;
    /** Shown only while editing, before the field (a visually hidden heading that keeps the page's `h1`). */
    whileEditing?: ReactNode;
    /** Texts (defaults in English). */
    texts?: Partial<typeof DEFAULT_TEXTS>;
};

export const DEFAULT_TEXTS = {
    saving: 'Saving…',
    saved: 'Saved.',
    cancel: 'Cancel editing',
    failed: 'Could not be saved. Try again.',
};

/** How long the rule waits after the last keystroke before it shows its sentence. */
export const RULE_PAUSE_MS = 600;

/** A blur this soon after the window got focus back is the click that brought it back (review S2). */
export const RETURN_GRACE_MS = 300;

/**
 * The page itself lost focus (another window, app or browser tab): not a click elsewhere on the page. Shared with the
 * always-open field (`OpenEditField`, S14.5w), which keeps the same leave rules.
 */
export function pageLostFocus(): boolean {
    return !document.hasFocus() || document.visibilityState === 'hidden';
}

export function InlineEditField({
    label,
    editLabel,
    value,
    children,
    maxLength,
    validate,
    onDraftChange,
    note,
    hint,
    onSave,
    companions,
    flushRef,
    inputClassName,
    className,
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
    const [focused, setFocused] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const editRef = useRef<HTMLButtonElement>(null);
    const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const alive = useRef(true);
    const focusEdit = useRef(false);
    const closing = useRef(false);
    /** The save running now (Enter, leaving, or the leave guard): true when saved or nothing to send. */
    const inFlight = useRef<Promise<boolean> | null>(null);
    /** Open and unfocused after a blur that was not leaving (a companion, the window's return click). */
    const parked = useRef(false);
    /** A key was pressed since the field parked: a focus move outside is then the person's Tab, not a press's. */
    const keyedSincePark = useRef(false);
    /** The last press landed on the field or a companion (a button that takes no focus on a press sends no target). */
    const pressInside = useRef(false);
    /** The press under way started outside a parked field, and not as the window's return: its click leaves. */
    const pressMayLeave = useRef(false);
    /** When the window last got focus back (`performance.now()`). */
    const returnedAt = useRef(Number.NEGATIVE_INFINITY);
    /** Within RETURN_GRACE_MS of the window getting focus back: a press now is the one that brought it back. */
    const justReturned = () => performance.now() - returnedAt.current < RETURN_GRACE_MS;
    const justReturnedRef = useRef(justReturned);
    justReturnedRef.current = justReturned;
    const id = useId();
    const errorId = `${id}-error`;
    const noteId = `${id}-note`;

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
    const hintShown = shownError === null && !noteShown && !saving && hint ? hint : null;
    // What the status region reads while editing: an error, or a note that says something ("Available", "taken");
    // a quiet note ("Checking…") stays silent. `repeat` adds a no-break space so the same sentence is read again.
    const spoken =
        shownError ?? (noteShown && noteShown.tone !== 'quiet' ? noteShown.text : null) ?? '';
    // A way out without Escape (touch keyboards): while the field is open and unfocused, or shows an error.
    const showCancel = editing && !saving && (!focused || invalid);

    const start = () => {
        closing.current = false;
        parked.current = false;
        setDraft(value);
        setError(null);
        setShowRule(false);
        setAnnounce('');
        setRepeat(false);
        // The input takes focus in the effect below; counted focused now, so the cancel button never flashes.
        setFocused(true);
        setEditing(true);
        onDraftChange?.(value);
    };

    const stop = (returnFocus: boolean) => {
        // The field leaves the page: the blur that removal may fire must not save.
        closing.current = true;
        parked.current = false;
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

    /**
     * `fromBlur`: started by leaving the field, so it never moves focus. Resolves true when saved or when there was
     * nothing the module could take (unchanged, or refused by the rule or the note), false for the module's refusal.
     */
    const save = (fromBlur: boolean): Promise<boolean> => {
        if (inFlight.current) return inFlight.current;
        parked.current = false;
        // Unchanged text never calls `onSave`.
        if (draft.trim() === value.trim()) {
            stop(!fromBlur);
            return Promise.resolve(true);
        }
        // A refusal already shown for this very draft (a change clears `error`): leaving does not send it again; the
        // field keeps it with the sentence (fix2 S1). Only Enter sends it again.
        if (fromBlur && error !== null) return Promise.resolve(true);
        if (ruleError !== null || note?.tone === 'error') {
            if (ruleError !== null) setShowRule(true);
            if (!fromBlur) {
                inputRef.current?.focus();
                // Say again why nothing happened (S5): the region reads a changed text only.
                setRepeat((r) => !r);
            }
            return Promise.resolve(true);
        }
        setSaving(true);
        setError(null);
        const run = (async () => {
            let result: string | null;
            try {
                result = await onSave(draft);
            } catch {
                // `onSave` should never reject; if it does, it counts as a refusal (fix2 M1).
                result = texts.failed;
            } finally {
                // Always cleared: a save left in flight would make every later flush wait on it.
                inFlight.current = null;
            }
            if (!alive.current) return result === null;
            setSaving(false);
            // Focus has nowhere better to be: still in the field, or dropped to the page's body.
            const active = document.activeElement;
            const lost = active === null || active === document.body || active === inputRef.current;
            if (result === null) {
                // Back to the pencil only then: a click elsewhere during the save leaves focus where it went (M1).
                stop(lost);
                setAnnounce(texts.saved);
                return true;
            }
            setError(result);
            if (!fromBlur && lost) inputRef.current?.focus();
            return false;
        })();
        inFlight.current = run;
        return run;
    };

    // The latest closures, for the document listeners and the leave guard (they outlive a render).
    const saveRef = useRef(save);
    saveRef.current = save;
    const errorRef = useRef(error);
    errorRef.current = error;
    const companionsRef = useRef(companions);
    companionsRef.current = companions;

    const isInside = (node: EventTarget | null): boolean => {
        if (!(node instanceof Node)) return false;
        if (rootRef.current?.contains(node)) return true;
        return companionsRef.current?.some((r) => r.current?.contains(node) === true) === true;
    };
    const isInsideRef = useRef(isInside);
    isInsideRef.current = isInside;

    const park = () => {
        parked.current = true;
        keyedSincePark.current = false;
    };

    // While editing: the window's return (S2), presses on the field or its companions (S3), and leaving a parked field.
    useEffect(() => {
        if (!editing) return;
        const leave = () => {
            parked.current = false;
            void saveRef.current(true);
        };
        const onWindowFocus = (event: Event) => {
            // The window's own focus (an element's focus does not bubble here; the target is not a Node).
            if (!(event.target instanceof Node)) returnedAt.current = performance.now();
        };
        const onPointerDown = (event: Event) => {
            const inside = isInsideRef.current(event.target);
            pressInside.current = inside;
            // The press that brings the window back never leaves a parked field (fix2 S3).
            pressMayLeave.current = parked.current && !inside && !justReturnedRef.current();
        };
        const onPointerCancel = () => {
            // A touch that became a scroll (or a press the browser took over): no click follows (fix2 M2, M3).
            pressInside.current = false;
            pressMayLeave.current = false;
        };
        const onClick = (event: Event) => {
            // A parked field leaves on a completed click outside it, not on the press (fix2 M2).
            const mayLeave =
                pressMayLeave.current && parked.current && !isInsideRef.current(event.target);
            pressMayLeave.current = false;
            if (mayLeave) leave();
            // The press's blur (if any) came before its click: it no longer counts after this.
            setTimeout(() => {
                pressInside.current = false;
            }, 0);
        };
        const onKeyDown = () => {
            pressInside.current = false;
            pressMayLeave.current = false;
            if (parked.current) keyedSincePark.current = true;
        };
        const onFocusIn = (event: Event) => {
            if (!parked.current || !keyedSincePark.current) return;
            if (!isInsideRef.current(event.target)) leave();
        };
        window.addEventListener('focus', onWindowFocus);
        document.addEventListener('pointerdown', onPointerDown, { capture: true });
        document.addEventListener('pointercancel', onPointerCancel, { capture: true });
        document.addEventListener('click', onClick, { capture: true });
        document.addEventListener('keydown', onKeyDown, { capture: true });
        document.addEventListener('focusin', onFocusIn);
        return () => {
            window.removeEventListener('focus', onWindowFocus);
            document.removeEventListener('pointerdown', onPointerDown, { capture: true });
            document.removeEventListener('pointercancel', onPointerCancel, { capture: true });
            document.removeEventListener('click', onClick, { capture: true });
            document.removeEventListener('keydown', onKeyDown, { capture: true });
            document.removeEventListener('focusin', onFocusIn);
            pressInside.current = false;
            pressMayLeave.current = false;
        };
    }, [editing]);

    // The page's leave guard (S5): an open changed draft saves as a click elsewhere would; a refusal keeps the page.
    const editingRef = useRef(editing);
    editingRef.current = editing;
    useEffect(() => {
        if (!flushRef) return;
        const flush: InlineEditFlush = async () => {
            if (inFlight.current) return inFlight.current;
            if (!editingRef.current) return true;
            // A refusal already shown: the person has seen it; leaving drops the draft (no second refusal to wait on).
            if (errorRef.current !== null) return true;
            return saveRef.current(true);
        };
        flushRef.current = flush;
        return () => {
            if (flushRef.current === flush) flushRef.current = null;
        };
    }, [flushRef]);

    const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        // An IME composition's Enter picks a candidate; it does not save.
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            void save(false);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            if (!inFlight.current) stop(true);
        }
    };

    const focus = () => {
        setFocused(true);
        parked.current = false;
    };

    const blur = (event: FocusEvent<HTMLInputElement>) => {
        setFocused(false);
        if (inFlight.current || closing.current) return;
        // The window or tab lost focus (Alt+Tab, another app or tab): the person has not left the field (S2).
        if (pageLostFocus()) return;
        // The press that caused this blur is used up here, so it cannot park a later blur with no press (fix2 M3).
        const pressed = pressInside.current;
        pressInside.current = false;
        // The cancel button or a companion (S3), or the click that brought the window back (S2): not leaving yet.
        if (isInside(event.relatedTarget) || pressed) {
            park();
            return;
        }
        if (justReturned()) {
            park();
            return;
        }
        void save(true);
    };

    const cancel = () => {
        if (!inFlight.current) stop(true);
    };

    const described = [shownError !== null ? errorId : null, noteShown || hintShown ? noteId : null]
        .filter(Boolean)
        .join(' ');

    return (
        <div ref={rootRef} className={className ? `${styles.root} ${className}` : styles.root}>
            {editing && whileEditing}
            {editing ? (
                <div className={styles.editor}>
                    <div className={styles.fieldRow}>
                        <label className={hidden.visuallyHidden} htmlFor={`${id}-input`}>
                            {label}
                        </label>
                        <input
                            ref={inputRef}
                            id={`${id}-input`}
                            type="text"
                            className={
                                inputClassName ? `${styles.input} ${inputClassName}` : styles.input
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
                            onFocus={focus}
                            onBlur={blur}
                        />
                        {showCancel && (
                            <button
                                type="button"
                                className={styles.edit}
                                aria-label={texts.cancel}
                                title={texts.cancel}
                                onClick={cancel}
                                onKeyDown={(e) => {
                                    if (e.key !== 'Escape') return;
                                    e.preventDefault();
                                    cancel();
                                }}
                            >
                                <CloseIcon className={styles.editIcon} />
                            </button>
                        )}
                    </div>
                    <div className={styles.lines}>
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
                        {hintShown && (
                            <span id={noteId} className={styles.note} data-tone="quiet">
                                {hintShown}
                            </span>
                        )}
                        {saving && (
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
                {announce || (editing && spoken ? `${spoken}${repeat ? ' ' : ''}` : '')}
            </p>
        </div>
    );
}
