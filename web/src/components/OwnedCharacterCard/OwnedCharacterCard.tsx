import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import { EidolonStepper } from '@/components/EidolonStepper/EidolonStepper';
import { RarityBadge } from '@/components/RarityBadge/RarityBadge';
import { RemoteImage } from '@/components/RemoteImage/RemoteImage';
import { ELEMENT_LABEL, PATH_LABEL } from '@/lib/rosterModel';
import type { ElementParam, PathParam } from '@/lib/rosterSearch';
import styles from './OwnedCharacterCard.module.css';

/*
 * A character a player owns or not, with its eidolon (S14.5b3; design/mockups/profile.html `.rosterChar`). For every
 * place that edits a roster: the profile's roster grid now, an admin roster editor later. The mockup's row card (A233
 * item 10; the square tile of S14.5b3's look B was removed in S14.5w): a 54px portrait with the element and path marks,
 * the name with the rarity badge, the Add / Owned button, and the stepper at the end while owned.
 *
 * `locked` (S14.5w, A233 item 6: the account is locked by a lobby): the button and the stepper are shown but not
 * offered (`aria-disabled`, focus kept) and described by the caller's reason (`lockedBy`, the shared `LockNote`).
 *
 * The button is one control that changes its words with the state ("Add", "Owned"); its name always begins with
 * those words (label in name) and says what a press does: "Add Kafka", "Owned Kafka, remove". What level a character
 * added back gets is the caller's rule. Not owned: the portrait is dimmed, as the mockup; the text keeps at least
 * 4.5:1 (review low 9). The element and path marks carry their names as image text (review low 5).
 *
 * - `changeNote`: a short visible mark ("Added", "Removed") for a card the caller keeps in a list it no longer fits
 *   (the roster grid's Owned switch, fix pass S2).
 * - The stepper's value is not a live region here (`liveValue={false}`): the caller reads a change out once, so a
 *   rollback or rows from elsewhere do not read out every card (review low 8).
 * - When the stepper goes while it has focus (a rollback of an Add, rows from elsewhere), focus moves to the button
 *   instead of dropping to the page.
 */

export const OWNED_CARD_TEXT = {
    add: 'Add',
    owned: 'Owned',
    addName: (name: string) => `Add ${name}`,
    ownedName: (name: string) => `Owned ${name}, remove`,
} as const;

export type OwnedCardCharacter = {
    name: string;
    displayName: string;
    rarity: number;
    element: ElementParam;
    path: PathParam;
    imageUrl: string;
};

export type OwnedCharacterCardProps = {
    character: OwnedCardCharacter;
    /** The eidolon level when owned, else undefined. */
    eidolon: number | undefined;
    onToggle: (name: string) => void;
    onEidolon: (name: string, level: number) => void;
    changeNote?: string;
    /** Not offered: the account is locked. */
    locked?: boolean;
    /** The id of the line that says why. */
    lockedBy?: string;
};

export const OwnedCharacterCard = memo(function OwnedCharacterCard({
    character: c,
    eidolon,
    onToggle,
    onEidolon,
    changeNote,
    locked = false,
    lockedBy,
}: OwnedCharacterCardProps) {
    const owned = eidolon !== undefined;
    const cardRef = useRef<HTMLDivElement>(null);
    const toggleRef = useRef<HTMLButtonElement>(null);
    const stepperFocused = useRef(false);
    // Where focus is inside the card (native listeners: the card itself is not a control).
    useEffect(() => {
        const node = cardRef.current;
        if (!node) return;
        const onIn = (e: FocusEvent) => {
            stepperFocused.current = (e.target as Element).closest('[data-stepper]') !== null;
        };
        const onOut = (e: FocusEvent) => {
            if (!node.contains(e.relatedTarget as Node | null)) stepperFocused.current = false;
        };
        node.addEventListener('focusin', onIn);
        node.addEventListener('focusout', onOut);
        return () => {
            node.removeEventListener('focusin', onIn);
            node.removeEventListener('focusout', onOut);
        };
    }, []);
    useLayoutEffect(() => {
        if (owned || !stepperFocused.current) return;
        stepperFocused.current = false;
        const active = document.activeElement;
        if (active === null || active === document.body) toggleRef.current?.focus();
    }, [owned]);

    const stepper = owned && (
        <span className={styles.steps} data-stepper="">
            <EidolonStepper
                name={c.displayName}
                value={eidolon}
                onChange={(level) => onEidolon(c.name, level)}
                liveValue={false}
                disabled={locked}
                describedBy={lockedBy}
            />
        </span>
    );
    return (
        <div
            ref={cardRef}
            className={styles.card}
            data-owned={owned || undefined}
            data-changed={changeNote ? '' : undefined}
            data-locked={locked || undefined}
        >
            <div className={styles.portrait}>
                <RemoteImage
                    src={c.imageUrl}
                    alt=""
                    width={54}
                    height={54}
                    className={styles.image}
                />
                <span
                    className={`${styles.mark} ${styles.element}`}
                    title={ELEMENT_LABEL[c.element]}
                >
                    <img
                        src={`/elements/${c.element}.webp`}
                        alt={ELEMENT_LABEL[c.element]}
                        width={14}
                        height={14}
                    />
                </span>
                <span className={`${styles.mark} ${styles.path}`} title={PATH_LABEL[c.path]}>
                    <img
                        src={`/paths/${c.path}.webp`}
                        alt={PATH_LABEL[c.path]}
                        width={14}
                        height={14}
                    />
                </span>
            </div>
            <div className={styles.body}>
                <span className={styles.head}>
                    <span className={styles.name}>{c.displayName}</span>
                    <RarityBadge rarity={c.rarity} />
                </span>
                <span className={styles.controls}>
                    <button
                        ref={toggleRef}
                        type="button"
                        className={styles.toggle}
                        aria-label={
                            owned
                                ? OWNED_CARD_TEXT.ownedName(c.displayName)
                                : OWNED_CARD_TEXT.addName(c.displayName)
                        }
                        aria-disabled={locked || undefined}
                        aria-describedby={locked ? lockedBy : undefined}
                        onClick={() => {
                            if (!locked) onToggle(c.name);
                        }}
                    >
                        {owned ? OWNED_CARD_TEXT.owned : OWNED_CARD_TEXT.add}
                    </button>
                    {changeNote && <span className={styles.note}>{changeNote}</span>}
                </span>
            </div>
            {stepper}
        </div>
    );
});
