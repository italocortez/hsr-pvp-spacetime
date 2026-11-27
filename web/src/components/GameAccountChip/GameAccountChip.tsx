import type { ReactNode, Ref } from 'react';
import { LockIcon, PlusIcon } from '@/components/Icons/Icons';
import { regionLabel } from '@/lib/gameAccounts';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './GameAccountChip.module.css';

/*
 * A game account as a choice chip (S14.5b2; profile.html `.acctChip`): the name with the "Active" mark, "Region · UID",
 * the rating and, when given, the owned-character count. For every place that picks one of a player's game accounts:
 * the profile's roster view now, the lobby room's account selection later (lobbyroom.html `acctPickName`, `arPill`).
 *
 * A choice card (web-guidance card.md, "Choice cards"): a `label` around a visually hidden radio, so a group of chips
 * is one radio group (arrow keys move between them; the caller wraps them in a `fieldset` with a legend). The chosen
 * chip draws its border and an outline in iris; the outline is the non-colour mark the guide asks for when the radio
 * itself is hidden. Nothing on the chip changes size when chosen. `GameAccountAddChip` is the dashed "New account"
 * button that ends the row.
 *
 * `locked` (S14.5w, A233 item 6): a padlock after the name, and "Locked" in the radio's name; what locks it and what
 * that holds back is the caller's to show (the shared `LockNote`).
 */

export type GameAccountChipTexts = {
    /** The mark on the active account ("Active"). */
    active: string;
    /** The padlock's words, in the radio's name ("Locked"). */
    locked: string;
    /** The rating's word ("Rating"). */
    rating: string;
    /** The owned-character count ("12 characters"). */
    owned: (count: number) => string;
};

export const GAME_ACCOUNT_CHIP_TEXT: GameAccountChipTexts = {
    active: 'Active',
    locked: 'Locked',
    rating: 'Rating',
    owned: (n) => (n === 1 ? '1 character' : `${n.toLocaleString('en-US')} characters`),
};

export type GameAccountChipProps = {
    /** The radio group's name (one per group of chips). */
    group: string;
    label: string;
    uid: string;
    /** As stored (America, Europe, Asia, TW_HK_MO). */
    region: string;
    rating: number;
    isActive: boolean;
    /** Shown as "N characters" when given. */
    ownedCount?: number;
    /** This chip is the chosen one. */
    checked: boolean;
    onSelect: () => void;
    /** Quiet (the rating dimmed): a change to it is on its way. */
    pending?: boolean;
    /** A lobby or a tournament locks it (the padlock). */
    locked?: boolean;
    texts?: Partial<GameAccountChipTexts>;
};

export function GameAccountChip({
    group,
    label,
    uid,
    region,
    rating,
    isActive,
    ownedCount,
    checked,
    onSelect,
    pending = false,
    locked = false,
    texts: overrides,
}: GameAccountChipProps) {
    const texts = { ...GAME_ACCOUNT_CHIP_TEXT, ...overrides };
    return (
        <label
            className={styles.chip}
            data-active={isActive || undefined}
            data-locked={locked || undefined}
        >
            <input
                type="radio"
                name={group}
                className={`${hidden.visuallyHidden} ${styles.radio}`}
                checked={checked}
                onChange={onSelect}
            />
            <span className={styles.row}>
                <span className={styles.name}>{label}</span>
                {/* The space keeps the radio's name two words ("Main Locked"). */}
                {locked && ' '}
                {locked && (
                    <span className={styles.lock}>
                        <LockIcon className={styles.lockIcon} />
                        <span className={hidden.visuallyHidden}>{texts.locked}</span>
                    </span>
                )}
                {isActive && <span className={styles.activeTag}>{texts.active}</span>}
            </span>
            <span className={styles.meta}>
                {regionLabel(region)} · {uid}
            </span>
            <span className={styles.foot}>
                <span className={styles.rating} data-pending={pending || undefined}>
                    {texts.rating} <b>{rating.toLocaleString('en-US')}</b>
                </span>
                {ownedCount !== undefined && (
                    <span className={styles.owned}>{texts.owned(ownedCount)}</span>
                )}
            </span>
        </label>
    );
}

/** The dashed "New account" chip at the end of the row: a button (it opens the caller's create dialog). */
export function GameAccountAddChip({
    children,
    onClick,
    disabled = false,
    describedBy,
    buttonRef,
}: {
    children: ReactNode;
    onClick: () => void;
    buttonRef?: Ref<HTMLButtonElement>;
    /** Shown but not offered (`aria-disabled`, so it keeps focus and its reason): the account limit. */
    disabled?: boolean;
    /** The id of the line that says why it is disabled. */
    describedBy?: string;
}) {
    return (
        <button
            ref={buttonRef}
            type="button"
            className={styles.add}
            aria-haspopup="dialog"
            aria-disabled={disabled || undefined}
            aria-describedby={describedBy}
            onClick={() => {
                if (!disabled) onClick();
            }}
        >
            <PlusIcon className={styles.addIcon} />
            {children}
        </button>
    );
}
