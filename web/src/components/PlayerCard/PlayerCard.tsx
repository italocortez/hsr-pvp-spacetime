import type { AccountRatingConfig } from '@bindings/types';
import { type ReactNode, type Ref, type RefObject, useRef, useState } from 'react';
import { AccountRatingInfo } from '@/components/AccountRatingInfo/AccountRatingInfo';
import { ActionCard } from '@/components/ActionCard/ActionCard';
import { initialOf } from '@/components/AvatarImage/AvatarImage';
import { Dialog } from '@/components/Dialog/Dialog';
import { MedalIcon } from '@/components/Icons/Icons';
import { PersonIcon } from '@/components/PersonIcon/PersonIcon';
import { RemoteImage } from '@/components/RemoteImage/RemoteImage';
import { usePlayerCardDetails } from '@/stdb/usePlayerCardDetails';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './PlayerCard.module.css';
import {
    type PlayerCardDetails,
    type PlayerCardModel,
    ratingHint,
    ratingText,
    PLAYER_CARD_TEXT as TEXT,
} from './playerCardModel';

/*
 * The shared player card (S14.5e; design/mockups/profile.html "player peek", the same card in lobbyroom.html). How a
 * person appears to others (A226 R5): never a link to a full profile, which does not exist. Two forms:
 *
 * - `PlayerCardButton`, the compact card: the profile home's feature card (relation, name, a context line), a button
 *   that opens the peek.
 * - `PlayerCardDialog`, the peek: the shared modal `Dialog` (web-guidance dialog.md; not a hover card, which may only
 *   repeat what is reachable elsewhere, hovercard.md) with the portrait, the name as the dialog's heading, the
 *   handle, the worn title, the active game account's rating with the shared rating explanation, the number of game
 *   accounts, and an optional context slot ("12 matches together · 8 wins").
 *
 * `PlayerCardPeek` puts the two together with the data the open card reads (`usePlayerCardDetails`: the portrait's
 * and the title's one row each, only while open). Pages with their own trigger (a leaderboard row, a lobby seat) use
 * `PlayerCardDialog` with that hook. Every form takes the view-independent `PlayerCardModel`.
 */

export type PlayerCardTone = 'ally' | 'nemesis' | 'neutral';

export type PlayerCardButtonProps = {
    player: PlayerCardModel;
    /** The small label above the name ("Best Ally"). */
    label: string;
    /** A line under the name ("12 matches together · 8 wins"); "View card" when left out. */
    context?: string;
    onOpen: () => void;
    buttonRef?: Ref<HTMLButtonElement>;
};

/** The compact card: a feature card that opens the peek. */
export function PlayerCardButton({
    player,
    label,
    context,
    onOpen,
    buttonRef,
}: PlayerCardButtonProps) {
    return (
        <ActionCard
            icon={<PersonIcon />}
            label={label}
            value={player.displayName}
            hint={context ?? TEXT.viewCard}
            onClick={onOpen}
            opensDialog
            buttonRef={buttonRef}
        />
    );
}

export type PlayerCardDialogProps = {
    open: boolean;
    onClose: () => void;
    player: PlayerCardModel;
    details: PlayerCardDetails;
    /** The small label above the name ("Best Ally"); decorative (the dialog's name is the person's). */
    kicker?: string;
    tone?: PlayerCardTone;
    /** Extra lines for the place the card is shown from (shared matches, a lobby seat). */
    context?: ReactNode;
    /** The account rating weights for the explanation; left out, the weights are not shown. */
    ratingConfig?: AccountRatingConfig;
    returnFocus?: RefObject<HTMLElement | null>;
};

/** The peek: the full card in the shared modal dialog. */
export function PlayerCardDialog({
    open,
    onClose,
    player,
    details,
    kicker,
    tone = 'neutral',
    context,
    ratingConfig,
    returnFocus,
}: PlayerCardDialogProps) {
    // The first focus goes to the start of the card, not its first control (the rating's info button, which would
    // show its ring and, for a screen reader, start reading in the middle).
    const startRef = useRef<HTMLDivElement>(null);
    const hint = ratingHint(player.activeAccountRating);
    return (
        <Dialog
            open={open}
            onClose={onClose}
            initialFocus={startRef}
            size="medium"
            className={styles.dialog}
            closeLabel={TEXT.close}
            closeOnBackdrop
            returnFocus={returnFocus}
            data-player-card=""
            data-tone={tone}
            title={
                <span className={styles.heading}>
                    {/* Decorative: the card that opened the peek says the relation; the dialog's name is the person. */}
                    {kicker && (
                        <span className={styles.kicker} data-tone={tone} aria-hidden="true">
                            {kicker}
                        </span>
                    )}
                    <span className={styles.name} title={player.displayName}>
                        {player.displayName}
                    </span>
                </span>
            }
            description={
                // No handle line for a place that hides it (an anonymized lobby seat): never a lone "@".
                player.username ? (
                    <span className={styles.handle}>{TEXT.handle(player.username)}</span>
                ) : undefined
            }
        >
            <div className={styles.card} data-tone={tone} ref={startRef} tabIndex={-1}>
                <Portrait player={player} imageUrl={details.imageUrl} />
                <div className={styles.info}>
                    <TitleLine details={details} />
                    <dl className={styles.stats}>
                        <div className={styles.stat}>
                            <dt className={styles.statLabel}>
                                {TEXT.rating}
                                <AccountRatingInfo
                                    config={ratingConfig}
                                    subject="player"
                                    className={styles.infoIcon}
                                />
                            </dt>
                            <dd className={styles.statValue}>
                                {ratingText(player.activeAccountRating)}
                                {hint && <span className={styles.statHint}>{hint}</span>}
                            </dd>
                        </div>
                        {player.accountCount !== undefined && (
                            <div className={styles.stat}>
                                <dt className={styles.statLabel}>{TEXT.accounts}</dt>
                                <dd className={styles.statValue}>
                                    {player.accountCount.toLocaleString('en-US')}
                                </dd>
                            </div>
                        )}
                    </dl>
                    {context && <div className={styles.context}>{context}</div>}
                </div>
            </div>
        </Dialog>
    );
}

function Portrait({ player, imageUrl }: { player: PlayerCardModel; imageUrl: string | undefined }) {
    const initial = (
        <span className={styles.initial} aria-hidden="true">
            {initialOf(player.displayName)}
        </span>
    );
    return (
        <div className={styles.portrait}>
            {imageUrl ? (
                <RemoteImage
                    src={imageUrl}
                    alt={TEXT.portraitAlt(player.displayName)}
                    width={210}
                    height={280}
                    aboveFold
                    className={styles.image}
                    fallback={initial}
                />
            ) : (
                initial
            )}
        </div>
    );
}

function TitleLine({ details }: { details: PlayerCardDetails }) {
    const text =
        details.titleState === 'ready'
            ? details.titleName
            : details.titleState === 'loading'
              ? TEXT.titleLoading
              : details.titleState === 'failed'
                ? TEXT.titleFailed
                : TEXT.noTitle;
    return (
        <p className={styles.title} data-state={details.titleState}>
            <MedalIcon className={styles.medal} />
            <span className={hidden.visuallyHidden}>{TEXT.titleLabel}:</span>{' '}
            <span className={styles.titleText}>{text}</span>
        </p>
    );
}

export type PlayerCardPeekProps = Omit<PlayerCardButtonProps, 'onOpen' | 'buttonRef'> & {
    tone?: PlayerCardTone;
    /** Extra lines in the open card. */
    detailContext?: ReactNode;
    ratingConfig?: AccountRatingConfig;
};

/** The compact card and its peek together, with the open card's own data (`usePlayerCardDetails`). */
export function PlayerCardPeek({
    player,
    label,
    context,
    tone,
    detailContext,
    ratingConfig,
}: PlayerCardPeekProps) {
    const [open, setOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const details = usePlayerCardDetails(player, open);
    return (
        <>
            <PlayerCardButton
                player={player}
                label={label}
                context={context}
                onOpen={() => setOpen(true)}
                buttonRef={buttonRef}
            />
            <PlayerCardDialog
                open={open}
                onClose={() => setOpen(false)}
                player={player}
                details={details}
                kicker={label}
                tone={tone}
                context={detailContext}
                ratingConfig={ratingConfig}
                returnFocus={buttonRef}
            />
        </>
    );
}
