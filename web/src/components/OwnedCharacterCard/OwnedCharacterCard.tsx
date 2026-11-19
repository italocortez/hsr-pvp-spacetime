import { memo } from 'react';
import { EidolonStepper } from '@/components/EidolonStepper/EidolonStepper';
import { RarityBadge } from '@/components/RarityBadge/RarityBadge';
import { RemoteImage } from '@/components/RemoteImage/RemoteImage';
import { ELEMENT_LABEL, PATH_LABEL } from '@/lib/rosterModel';
import type { ElementParam, PathParam } from '@/lib/rosterSearch';
import styles from './OwnedCharacterCard.module.css';

/*
 * A character a player owns or not, with its eidolon (S14.5b3; design/mockups/profile.html `.rosterChar`). For every
 * place that edits a roster: the profile's roster grid now, an admin roster editor later. Two looks, an open question
 * (research L1):
 * - `row` (A, the mockup's): a 54px portrait with the element and path marks, the name with the rarity badge, the
 *   Add / Owned button, and the stepper at the end while owned.
 * - `tile` (B, like the team builder's pool): a square portrait with the marks, the name and rarity under it, then
 *   the button and the stepper.
 *
 * The button is one control that changes its words with the state ("Add", "Owned"); its name always begins with
 * those words (label in name) and says what a press does: "Add Kafka", "Owned Kafka, remove". A removed character
 * added again starts at E0 (the caller's rule). Not owned: dimmed, as the mockup.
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
    look?: 'row' | 'tile';
};

export const OwnedCharacterCard = memo(function OwnedCharacterCard({
    character: c,
    eidolon,
    onToggle,
    onEidolon,
    look = 'row',
}: OwnedCharacterCardProps) {
    const owned = eidolon !== undefined;
    const tile = look === 'tile';
    return (
        <div className={styles.card} data-look={look} data-owned={owned || undefined}>
            <div className={styles.portrait}>
                <RemoteImage
                    src={c.imageUrl}
                    alt=""
                    width={tile ? 150 : 54}
                    height={tile ? 150 : 54}
                    className={styles.image}
                />
                <span
                    className={`${styles.mark} ${styles.element}`}
                    title={ELEMENT_LABEL[c.element]}
                >
                    <img src={`/elements/${c.element}.webp`} alt="" width={14} height={14} />
                </span>
                <span className={`${styles.mark} ${styles.path}`} title={PATH_LABEL[c.path]}>
                    <img src={`/paths/${c.path}.webp`} alt="" width={14} height={14} />
                </span>
            </div>
            <div className={styles.body}>
                <span className={styles.head}>
                    <span className={styles.name}>{c.displayName}</span>
                    <RarityBadge rarity={c.rarity} />
                </span>
                <span className={styles.controls}>
                    <button
                        type="button"
                        className={styles.toggle}
                        aria-label={
                            owned
                                ? OWNED_CARD_TEXT.ownedName(c.displayName)
                                : OWNED_CARD_TEXT.addName(c.displayName)
                        }
                        onClick={() => onToggle(c.name)}
                    >
                        {owned ? OWNED_CARD_TEXT.owned : OWNED_CARD_TEXT.add}
                    </button>
                    {tile && owned && (
                        <EidolonStepper
                            name={c.displayName}
                            value={eidolon}
                            onChange={(level) => onEidolon(c.name, level)}
                        />
                    )}
                </span>
            </div>
            {!tile && owned && (
                <span className={styles.steps}>
                    <EidolonStepper
                        name={c.displayName}
                        value={eidolon}
                        onChange={(level) => onEidolon(c.name, level)}
                    />
                </span>
            )}
        </div>
    );
});
