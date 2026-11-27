import {
    type KeyboardEvent,
    type MutableRefObject,
    useEffect,
    useId,
    useRef,
    useState,
} from 'react';
import {
    type InlineEditFlush,
    pageLostFocus,
    RETURN_GRACE_MS,
    RULE_PAUSE_MS,
} from '@/components/InlineEditField/InlineEditField';
import { NO_AUTOFILL } from '@/lib/noAutofill';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './OpenEditField.module.css';

/*
 * An always-open text field that saves itself (S14.5w, A233 item 9: the mockup's `.acctInput`, look B of S14.5b2).
 * For every name that is edited where it is shown and has no pencil: the roster's game account name now. Enter saves,
 * leaving the field (a click elsewhere or Tab, A233 item 2) saves, Escape puts the saved value back. The line under the
 * field holds the caller's `hint` ("Up to 32 characters."), the rule's sentence, the module's refusal or "Saving…".
 *
 * The same guards as the pencil field (`InlineEditField`, whose helpers it reuses):
 * - Unchanged text (trimmed) never calls `onSave`.
 * - The window's return: a blur while the window or tab lost focus is not leaving (nothing saves; the draft stays). The
 *   first blur within RETURN_GRACE_MS of the window getting focus back is the click that brought it back: the field
 *   parks (unfocused, the draft kept) and the next completed click outside it, or a Tab out of it after a key, saves.
 * - A draft the rule refuses is not sent: the sentence shows and the draft stays. A refusal already shown, on a draft
 *   not changed since, is not sent again by leaving; Enter sends it again on purpose.
 * - `flushRef`: the page's leave guard (`useSaveBeforeLeaving`) asks before a navigation; a save in flight is waited
 *   for, a changed draft is saved as leaving would save it. It answers false only for a refusal of that save (shown).
 * - A new saved value from the server replaces the draft while the field is not being edited: unless the person typed
 *   a change since (fix pass, review M4), focus alone is not editing, and leaving a field with nothing typed never
 *   saves, so a rename made in another tab or by a moderator is not sent back over.
 * - `onSave` should never reject; if it does, it counts as a refusal with `texts.failed`.
 */

export type OpenEditFieldProps = {
    /** The id of the visible label (the field's name). */
    labelledBy: string;
    /** The saved value. */
    value: string;
    maxLength: number;
    /** The rule's sentence for a draft, or null. */
    validate?: (draft: string) => string | null;
    /** Saves the draft: null when done, else the sentence to show. */
    onSave: (draft: string) => Promise<string | null>;
    /** Set to the field's flush while mounted, for the page's leave guard. */
    flushRef?: MutableRefObject<InlineEditFlush | null>;
    /** A quiet line under the field when nothing else shows there. */
    hint?: string;
    inputClassName?: string;
    className?: string;
    texts?: Partial<typeof OPEN_EDIT_TEXTS>;
};

export const OPEN_EDIT_TEXTS = {
    saving: 'Saving…',
    saved: 'Saved.',
    failed: 'Could not be saved. Try again.',
};

export function OpenEditField({
    labelledBy,
    value,
    maxLength,
    validate,
    onSave,
    flushRef,
    hint,
    inputClassName,
    className,
    texts: overrides,
}: OpenEditFieldProps) {
    const texts = { ...OPEN_EDIT_TEXTS, ...overrides };
    const id = useId();
    const [draft, setDraft] = useState(value);
    const [error, setError] = useState<string | null>(null);
    const [showRule, setShowRule] = useState(false);
    const [saving, setSaving] = useState(false);
    const [announce, setAnnounce] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);
    const alive = useRef(true);
    const focused = useRef(false);
    const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const inFlight = useRef<Promise<boolean> | null>(null);
    const parked = useRef(false);
    const keyedSincePark = useRef(false);
    const pressMayLeave = useRef(false);
    const returnedAt = useRef(Number.NEGATIVE_INFINITY);
    const justReturned = () => performance.now() - returnedAt.current < RETURN_GRACE_MS;

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            clearTimeout(pause.current);
        };
    }, []);

    // Fix pass (review M4): the draft holds a change the person typed (set by typing that makes it differ from the
    // saved value; cleared by a save, Escape, or the draft taking a new saved value). Without one the field only shows
    // the saved value: a new one replaces the draft even while the field has focus, and leaving never saves, so a
    // rename made elsewhere is never sent back over by a field that was merely clicked into.
    const typed = useRef(false);

    // A new saved value shows while the person is not editing (no change typed in the focused or parked field, no
    // refusal shown).
    const editingRef = useRef(false);
    editingRef.current = ((focused.current || parked.current) && typed.current) || error !== null;
    useEffect(() => {
        if (editingRef.current) return;
        typed.current = false;
        setDraft(value);
    }, [value]);

    const ruleError = validate ? validate(draft) : null;
    const shownError = error ?? (showRule ? ruleError : null);

    /** `fromLeave`: started by leaving the field (or the leave guard). True when saved or nothing the module could take. */
    const save = (fromLeave: boolean): Promise<boolean> => {
        if (inFlight.current) return inFlight.current;
        parked.current = false;
        // Nothing typed (fix pass M4): leaving never saves; the draft is the saved value, or a refusal already shown.
        if (fromLeave && !typed.current) return Promise.resolve(true);
        if (draft.trim() === value.trim()) {
            typed.current = false;
            setError(null);
            setShowRule(false);
            return Promise.resolve(true);
        }
        if (fromLeave && error !== null) return Promise.resolve(true);
        if (ruleError !== null) {
            setShowRule(true);
            return Promise.resolve(true);
        }
        typed.current = false;
        setSaving(true);
        setError(null);
        const sent = draft;
        const run = (async () => {
            let result: string | null;
            try {
                result = await onSave(sent);
            } catch {
                result = texts.failed;
            } finally {
                inFlight.current = null;
            }
            if (!alive.current) return result === null;
            setSaving(false);
            if (result === null) {
                setDraft((d) => (d === sent ? sent.trim() : d));
                setAnnounce(texts.saved);
                return true;
            }
            setError(result);
            return false;
        })();
        inFlight.current = run;
        return run;
    };
    const saveRef = useRef(save);
    saveRef.current = save;
    const errorRef = useRef(error);
    errorRef.current = error;

    // The window's return (always), and leaving a parked field (a completed click outside it, or a Tab after a key).
    useEffect(() => {
        const input = () => inputRef.current;
        const inside = (node: EventTarget | null) =>
            node instanceof Node && input()?.contains(node) === true;
        const onWindowFocus = (event: Event) => {
            if (!(event.target instanceof Node)) returnedAt.current = performance.now();
        };
        const onPointerDown = (event: Event) => {
            // The press that brings the window back never leaves a parked field.
            const returning = performance.now() - returnedAt.current < RETURN_GRACE_MS;
            pressMayLeave.current = parked.current && !inside(event.target) && !returning;
        };
        const onPointerCancel = () => {
            pressMayLeave.current = false;
        };
        const onClick = (event: Event) => {
            const leave = pressMayLeave.current && parked.current && !inside(event.target);
            pressMayLeave.current = false;
            if (leave) void saveRef.current(true);
        };
        const onKeyDown = () => {
            pressMayLeave.current = false;
            if (parked.current) keyedSincePark.current = true;
        };
        const onFocusIn = (event: Event) => {
            if (!parked.current || !keyedSincePark.current) return;
            if (!inside(event.target)) void saveRef.current(true);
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
        };
    }, []);

    // The page's leave guard: a save in flight is waited for; a changed draft saves; a shown refusal is dropped.
    useEffect(() => {
        if (!flushRef) return;
        const flush: InlineEditFlush = async () => {
            if (inFlight.current) return inFlight.current;
            if (errorRef.current !== null) return true;
            return saveRef.current(true);
        };
        flushRef.current = flush;
        return () => {
            if (flushRef.current === flush) flushRef.current = null;
        };
    }, [flushRef]);

    const onChange = (next: string) => {
        // Typing back to the saved value is no change (a new saved value then still replaces the draft).
        typed.current = next !== value;
        setDraft(next);
        setError(null);
        setShowRule(false);
        setAnnounce('');
        clearTimeout(pause.current);
        pause.current = setTimeout(() => {
            if (alive.current) setShowRule(true);
        }, RULE_PAUSE_MS);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        // An IME composition's Enter picks a candidate; it does not save.
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            void save(false);
        } else if (event.key === 'Escape') {
            if (inFlight.current) return;
            event.preventDefault();
            clearTimeout(pause.current);
            typed.current = false;
            setDraft(value);
            setError(null);
            setShowRule(false);
        }
    };

    const onFocus = () => {
        focused.current = true;
        parked.current = false;
    };

    const onBlur = () => {
        focused.current = false;
        if (inFlight.current) return;
        // The window or tab lost focus: the person has not left the field.
        if (pageLostFocus()) return;
        // The click that brought the window back: not leaving yet.
        if (justReturned()) {
            parked.current = true;
            keyedSincePark.current = false;
            return;
        }
        void save(true);
    };

    const errorId = `${id}-error`;
    const hintId = `${id}-hint`;
    const line = shownError ?? (saving ? texts.saving : hint);
    const lineId = shownError !== null ? errorId : hint || saving ? hintId : undefined;

    return (
        <span className={className ? `${styles.root} ${className}` : styles.root}>
            <input
                ref={inputRef}
                type="text"
                className={inputClassName ? `${styles.input} ${inputClassName}` : styles.input}
                aria-labelledby={labelledBy}
                aria-invalid={shownError !== null}
                aria-describedby={lineId}
                aria-busy={saving || undefined}
                value={draft}
                maxLength={maxLength}
                readOnly={saving}
                {...NO_AUTOFILL}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => onChange(e.currentTarget.value)}
                onKeyDown={onKeyDown}
                onFocus={onFocus}
                onBlur={onBlur}
            />
            {line && (
                <span
                    id={shownError !== null ? errorId : hintId}
                    className={styles.line}
                    data-tone={shownError !== null ? 'error' : 'quiet'}
                >
                    {line}
                </span>
            )}
            <span className={hidden.visuallyHidden} role="status">
                {shownError ?? announce}
            </span>
        </span>
    );
}
