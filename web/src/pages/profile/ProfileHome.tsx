import type { AccountRatingConfig, PlayerCardRow } from '@bindings/types';
import { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '@/auth/authStore';
import { signOut } from '@/auth/signOut';
import { ActionCard } from '@/components/ActionCard/ActionCard';
import { ConfirmByTypingDialog } from '@/components/ConfirmByTypingDialog/ConfirmByTypingDialog';
import { DiscordIcon } from '@/components/DiscordIcon/DiscordIcon';
import { CheckCircleIcon, ChevronRightIcon, TrashIcon } from '@/components/Icons/Icons';
import { PersonIcon } from '@/components/PersonIcon/PersonIcon';
import { PlayerCardPeek } from '@/components/PlayerCard/PlayerCard';
import { playerFromCardRow } from '@/components/PlayerCard/playerCardModel';
import { SectionLabel } from '@/components/SectionLabel/SectionLabel';
import { reducerErrorText } from '@/lib/reducerError';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { openSignInDialog } from '@/pages/sign-in/signInDialogState';
import { NotConnectedError, useReducerCall } from '@/stdb/useReducerCall';
import styles from './ProfileHome.module.css';
import {
    BarsIcon,
    EyeIcon,
    HistoryIcon,
    MedalIcon,
    SwordsIcon,
    TrophyIcon,
    UsersIcon,
} from './ProfileIcons';
import { useProfileFrameContext } from './profileFrameContext';
import { formatCount, type Relation, type StatTotals } from './profileModel';
import { PROFILE_TEXT as TEXT } from './profileText';
import { type LoadState, useMyProfile, useProfileHome } from './useProfileData';

/*
 * The profile's home view (S14.5a, `/profile`): "Stats and Features" (the season's stats bar, Best Ally and Nemesis,
 * the equipped title, links to the sub-views) and "Account Settings" (the Discord link, deleting the account). It never
 * starts the reference set (A226 R1). Best Ally and Nemesis are the shared player card (S14.5e): the compact card opens
 * the peek, which reads the other player's portrait and title rows only while open (`usePlayerCardDetails`).
 */

export function ProfileHome() {
    useDocumentTitle(TEXT.title);
    const auth = useAuth();
    const profile = useMyProfile();
    // The season is the frame's (the layout subscribes it): no second subscription here.
    const frame = useProfileFrameContext();
    const home = useProfileHome(profile, frame);
    const statsId = useId();
    const settingsId = useId();

    return (
        <>
            <section className={styles.section} aria-labelledby={statsId}>
                <SectionLabel id={statsId}>{TEXT.statsSection}</SectionLabel>
                <StatsBar totals={home.totals} state={home.statsState} />
                {home.statsState === 'failed' && (
                    <p className={styles.statsNote}>{TEXT.statsFailed}</p>
                )}
                <div className={styles.featGrid}>
                    <RelationCard
                        relation="BestAlly"
                        card={home.bestAlly}
                        state={home.cardsState}
                        ratingConfig={frame.ratingConfig}
                    />
                    <RelationCard
                        relation="Nemesis"
                        card={home.nemesis}
                        state={home.cardsState}
                        ratingConfig={frame.ratingConfig}
                    />
                    <ActionCard
                        tone="gold"
                        icon={<MedalIcon />}
                        label={TEXT.achievementTitle}
                        value={home.title?.name ?? (home.titleLoading ? '…' : TEXT.noTitle)}
                        hint={TEXT.titlesHint}
                        to="/profile/achievements"
                    />
                    <ActionCard
                        icon={<UsersIcon />}
                        label={TEXT.roster}
                        value={TEXT.rosterValue}
                        to="/profile/roster"
                    />
                    <ActionCard
                        icon={<HistoryIcon />}
                        label={TEXT.history}
                        value={TEXT.historyValue}
                        to="/profile/history"
                    />
                    <ActionCard
                        icon={<BarsIcon />}
                        label={TEXT.moreStats}
                        value={TEXT.moreStatsValue}
                        to="/profile/stats"
                    />
                </div>
            </section>
            <section className={styles.section} aria-labelledby={settingsId}>
                <SectionLabel id={settingsId}>{TEXT.settingsSection}</SectionLabel>
                <Settings
                    // The layout's fallback (review M1): the auth store knows a guest before the row is in.
                    isGuest={profile?.isGuest ?? auth.user?.isGuest ?? false}
                    linked={profile?.hasDiscordLinked ?? false}
                    providerName={profile?.providerUsername}
                />
            </section>
        </>
    );
}

function StatsBar({ totals, state }: { totals: StatTotals; state: LoadState }) {
    const ready = state === 'ready';
    const cells = [
        { icon: <SwordsIcon />, name: TEXT.matchesPlayed, value: totals.played },
        { icon: <TrophyIcon />, name: TEXT.wins, value: totals.wins },
        { icon: <EyeIcon />, name: TEXT.spectated, value: totals.spectated },
    ];
    return (
        <dl className={styles.statsBar}>
            {cells.map((cell) => (
                <div key={cell.name} className={styles.statCell}>
                    <span className={styles.statIcon} aria-hidden="true">
                        {cell.icon}
                    </span>
                    <span className={styles.statMeta}>
                        <dt className={styles.statName}>{cell.name}</dt>
                        <dd className={styles.statValue}>
                            {ready ? formatCount(cell.value) : '—'}
                        </dd>
                    </span>
                </div>
            ))}
        </dl>
    );
}

function RelationCard({
    relation,
    card,
    state,
    ratingConfig,
}: {
    relation: Relation;
    card: PlayerCardRow | undefined;
    state: 'loading' | 'ready' | 'unavailable';
    ratingConfig: AccountRatingConfig | undefined;
}) {
    const label = relation === 'BestAlly' ? TEXT.bestAlly : TEXT.nemesis;
    if (card) {
        // S14.5e: the shared player card and its peek. A suspended player is shown as any other (the view's rule); a
        // deleted one never comes (the view takes the next candidate); a guest has no accounts and no rating.
        const matches = TEXT.cardMatches(card.matches, relation);
        // Keyed by the person (review L2): when a finished match makes someone else the Best Ally while the peek is
        // open, the open dialog closes instead of showing the new person under the old one's open card.
        return (
            <PlayerCardPeek
                key={card.userId}
                player={playerFromCardRow(card)}
                label={label}
                context={`${matches} · ${relation === 'BestAlly' ? TEXT.cardWins(card.wins) : TEXT.cardLosses(card.losses)}`}
                detailContext={`${matches} · ${TEXT.cardWins(card.wins)} · ${TEXT.cardLosses(card.losses)}`}
                tone={relation === 'BestAlly' ? 'ally' : 'nemesis'}
                ratingConfig={ratingConfig}
            />
        );
    }
    let value: string;
    let hint: string | undefined;
    if (state === 'loading') {
        value = '…';
    } else if (state === 'unavailable') {
        value = '—';
        hint = TEXT.cardsUnavailable;
    } else {
        value = '—';
        hint = TEXT.noCard;
    }
    return <ActionCard icon={<PersonIcon />} label={label} value={value} hint={hint} />;
}

function Settings({
    isGuest,
    linked,
    providerName,
}: {
    isGuest: boolean;
    linked: boolean;
    providerName: string | undefined;
}) {
    const deleteAccount = useReducerCall((r) => {
        if (!r.deleteMyAccount) throw new NotConnectedError();
        return r.deleteMyAccount({});
    });
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const deleteRef = useRef<HTMLButtonElement>(null);
    const discordRef = useRef<HTMLButtonElement>(null);
    const alive = useRef(true);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);

    const confirm = async () => {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
            await deleteAccount();
        } catch (e) {
            if (!alive.current) return;
            setBusy(false);
            setError(reducerErrorText(e, { notConnected: TEXT.notConnected, failed: TEXT.failed }));
            return;
        }
        // The account is gone; the stored token now points at nothing: sign out to the home page.
        signOut({ to: '/' });
    };

    return (
        <div className={styles.setGrid}>
            {isGuest ? (
                <ActionCard
                    variant="setting"
                    tone="discord"
                    icon={<DiscordIcon />}
                    label={TEXT.discordLink}
                    value={TEXT.notLinked}
                    end={<ChevronRightIcon />}
                    opensDialog
                    buttonRef={discordRef}
                    // The card itself is the return target: a click does not focus a button in every browser (M11).
                    onClick={() => openSignInDialog(discordRef.current)}
                />
            ) : (
                <ActionCard
                    variant="setting"
                    tone="discord"
                    icon={<DiscordIcon />}
                    label={TEXT.discordLink}
                    value={
                        !linked
                            ? TEXT.notLinkedValue
                            : providerName
                              ? TEXT.linkedAs(providerName)
                              : TEXT.linked
                    }
                    end={linked ? <CheckCircleIcon /> : undefined}
                    positive={linked}
                />
            )}
            <ActionCard
                variant="setting"
                tone="danger"
                icon={<TrashIcon />}
                label={TEXT.deleteAccount}
                value={TEXT.danger}
                end={<ChevronRightIcon />}
                opensDialog
                buttonRef={deleteRef}
                onClick={() => {
                    setError(null);
                    setOpen(true);
                }}
            />
            <ConfirmByTypingDialog
                open={open}
                onCancel={() => setOpen(false)}
                onConfirm={() => void confirm()}
                title={TEXT.deleteTitle}
                phrase={TEXT.deletePhrase}
                fieldLabel={TEXT.deleteField}
                confirmLabel={TEXT.deleteConfirm}
                busyLabel={TEXT.deleteBusy}
                cancelLabel={TEXT.deleteKeep}
                closeLabel={TEXT.deleteClose}
                busy={busy}
                error={error}
            >
                <p>{TEXT.deleteGoes}</p>
                <p>{TEXT.deleteStays}</p>
                {isGuest && <p>{TEXT.deleteGuest}</p>}
                <p>
                    <strong>{TEXT.deleteFinal}</strong>
                </p>
            </ConfirmByTypingDialog>
        </div>
    );
}
