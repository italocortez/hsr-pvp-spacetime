import { type ElementType, type ReactNode, useEffect, useRef, useState } from 'react';
import { CheckIcon } from '@/components/Icons/Icons';
import styles from './ToggleCard.module.css';

/*
 * A card that is itself an on/off control (S14.5w, A233 item 19): a press turns it on, a press on the card that is on
 * turns it off; no separate button. For every card a person switches on and off: the profile's titles now (equip and
 * unequip), any "pick one, press again to drop it" list later.
 *
 * Built after web-guidance card.md ("Clickable cards with independent actions"): the control is one real `button`
 * (`ToggleCardControl`, placed in the card's heading so the heading keeps its text) whose `::after` stretches over the
 * whole card; other buttons and links inside (an info icon) sit above it and stay usable. Enter and Space are the
 * button's own; its state is `aria-pressed`. The card draws hover and focus (`:has()` on the control), the pointer
 * cursor and the pressed look: the accent border with a soft glow, and `ToggleCardMark` (the check mark with a word).
 * An off card that can be pressed shows `ToggleCardRing` in the mark's place (fix pass, review M3: the resting cue on
 * every screen). Hover is drawn only where the device hovers (`@media (hover: hover)`), so a card a tap just turned
 * off does not keep a half-pressed look on a phone. A card with no control (a locked one) has none of that.
 *
 * When `pressed` changes after the first render the card plays a short animation (`data-flash` "on" or "off": the
 * glow swells and the mark pops in, or the glow fades out); none under reduced motion, where the attribute is never
 * set. It is cleared when the card's animation ends, or at the latest after FLASH_CLEAR_MS (fix pass, review L8).
 * Settable: `--toggle-accent` (iris) on the card.
 *
 * The card's contract (review L9): the control's `::after` hit area covers the card, so the card's other text cannot be
 * selected with the pointer, and the card must stay the control's nearest positioned ancestor (a positioned element
 * between them would shrink the hit area to that element). Other buttons and links inside sit above it.
 */

export type ToggleCardProps = {
    /** The element (an `li` in a list). */
    as?: ElementType;
    pressed: boolean;
    /** The card holds a `ToggleCardControl` (look and cursor of a control). */
    interactive: boolean;
    /** A press is on its way: the card is quieted. */
    busy?: boolean;
    className?: string;
    children: ReactNode;
    /** Data attributes for the caller's styles (`data-rarity`). */
    [data: `data-${string}`]: string | undefined;
};

/** A little past the longest flash animation (480 ms): the attribute is gone even if no `animationend` arrives. */
export const FLASH_CLEAR_MS = 600;

function reducedMotion(): boolean {
    return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

export function ToggleCard({
    as: Tag = 'div',
    pressed,
    interactive,
    busy = false,
    className,
    children,
    ...data
}: ToggleCardProps) {
    const [flash, setFlash] = useState<'on' | 'off' | null>(null);
    const last = useRef(pressed);
    const ref = useRef<HTMLElement>(null);
    // Fix pass (review L8): no flash under reduced motion (no animation would clear it), and each flash is cleared by
    // a timer as well, a little after its longest animation, in case no `animationend` arrives.
    useEffect(() => {
        if (last.current === pressed) return;
        last.current = pressed;
        if (reducedMotion()) {
            setFlash(null);
            return;
        }
        setFlash(pressed ? 'on' : 'off');
        const timer = setTimeout(() => setFlash(null), FLASH_CLEAR_MS);
        return () => clearTimeout(timer);
    }, [pressed]);
    // A native listener (React maps `onAnimationEnd` to a prefixed name where `AnimationEvent` is missing). The card's
    // own animation, or its glow's (the mark's ends earlier and bubbles here from its own element). Not
    // `animationcancel`: a quick on then off cancels the first flash's animation, and that must not clear the second.
    useEffect(() => {
        const node = ref.current;
        if (!node) return;
        const done = (event: Event) => {
            if (event.target === node) setFlash(null);
        };
        node.addEventListener('animationend', done);
        return () => node.removeEventListener('animationend', done);
    }, []);
    return (
        <Tag
            {...data}
            ref={ref}
            className={className ? `${styles.card} ${className}` : styles.card}
            data-pressed={pressed ? '' : undefined}
            data-interactive={interactive ? '' : undefined}
            data-busy={busy ? '' : undefined}
            data-flash={flash ?? undefined}
        >
            {children}
        </Tag>
    );
}

export type ToggleCardControlProps = {
    pressed: boolean;
    /** Shown but not offered (`aria-disabled`: it keeps focus): a press on another card is on its way. */
    disabled?: boolean;
    onToggle: () => void;
    describedBy?: string;
    children: ReactNode;
};

/** The card's one control: a toggle button whose hit area is the whole card. */
export function ToggleCardControl({
    pressed,
    disabled = false,
    onToggle,
    describedBy,
    children,
}: ToggleCardControlProps) {
    return (
        <button
            type="button"
            className={styles.control}
            aria-pressed={pressed}
            aria-disabled={disabled || undefined}
            aria-describedby={describedBy}
            onClick={() => {
                if (!disabled) onToggle();
            }}
        >
            {children}
        </button>
    );
}

/**
 * The resting cue of a card that is off but can be turned on (fix pass, review M3): an empty outlined ring with a faint
 * check, where the pressed card's mark sits, so the card reads as something to press on every screen (a phone has no
 * hover). Decorative: the control's `aria-pressed` carries the state. The ring lights up on hover where there is
 * hover.
 */
export function ToggleCardRing() {
    return (
        <span className={styles.ring} aria-hidden="true" data-toggle-ring="">
            <CheckIcon className={styles.ringIcon} />
        </span>
    );
}

/** The pressed card's mark: a check in a pill with a word ("Equipped"), or a word alone while busy. */
export function ToggleCardMark({
    children,
    busy = false,
}: {
    children: ReactNode;
    busy?: boolean;
}) {
    return (
        <span className={styles.mark} data-busy={busy ? '' : undefined}>
            {!busy && <CheckIcon className={styles.markIcon} />}
            {children}
        </span>
    );
}
