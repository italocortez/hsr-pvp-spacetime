import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { LockIcon, MedalIcon, StarIcon } from '@/components/Icons/Icons';
import { InfoPopover } from '@/components/InfoPopover/InfoPopover';
import { SectionLabel } from '@/components/SectionLabel/SectionLabel';
import { SegmentedControl } from '@/components/SegmentedControl/SegmentedControl';
import { ToggleCard, ToggleCardControl, ToggleCardMark } from '@/components/ToggleCard/ToggleCard';
import { useAnnouncement } from '@/lib/useAnnouncement';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './AchievementsPanel.module.css';
import {
    type AchievementFilter,
    type AchievementItem,
    countEarned,
    filterItems,
    formatEarnedDate,
    groupByRarity,
} from './achievementsModel';
import { PROFILE_TEXT } from './profileText';

const TEXT = PROFILE_TEXT.achievements;

/*
 * The achievements and titles list (S14.5e; design/mockups/profile.html `.titleList`, `.titleRow`). Presentational:
 * the route view (`AchievementsView`) and the dev fixture (`/dev/achievements`) feed it. Every achievement, earned
 * ones first; the mockup's row (medal in the rarity colour, name, description, rarity chip, "Unique" chip, "Earned
 * <date>", "Equipped"); locked rows dimmed with a padlock. A filter (All / Earned / Locked) narrows the list.
 *
 * Wearing a title (S14.5w, A233 item 19: no Equip or Unequip button on any screen): the card of an earned title is the
 * control (the shared `ToggleCard`). A press equips it (`onEquip(id)`), a press on the worn card takes it off
 * (`onEquip(undefined)`; the module's `set_displayed_achievement`). The card's name is a real toggle button (Enter and
 * Space, `aria-pressed`) whose hit area is the whole card; the "Unique" info button inside stays usable. The worn card
 * shows it by its look (the iris border with a soft glow and the "Equipped" check mark) and a short animation when it
 * changes (none under reduced motion); an earned card that is not worn has the hover and focus states and the pointer
 * of a control; a locked card has none of them, and neither has a guest's (a guest cannot wear a title). The worn title
 * is the profile row's (`equippedId`), never a copy kept here, so the home's title card follows the same row. One call
 * at a time: while one is in flight every card is `aria-disabled` and the pressed one's mark says "Equipping…" or
 * "Removing…". The result is one polite status line under the filter: the new title, or the module's refusal. A card's
 * button stays the same element when its state turns, so focus stays on it. No more announcement than that line (the
 * user: no special screen reader treatment for this part).
 *
 * Look question L1 (S14.5e): `layout` `list` (A, the mockup's one list) or `groups` (B, a section per rarity).
 *
 * A call that never answers (review L3): the SDK rejects every pending call when it sees the connection drop
 * (`UnknownCallResultError`, `#failInFlightCalls` in SDK 2.15.0, checked), but a socket that dies without closing is
 * not seen while the tab stays visible (the SDK has no keep-alive), so the wait also has a time limit, the pattern of
 * `useEnsureSignedIn` and `useSaveBeforeLeaving`: past ANSWER_WAIT_MS the buttons come back and the status line says
 * the result is unknown; a later answer is dropped (the worn mark follows the profile row anyway).
 */

/** How long a title change waits for the module's answer before the buttons come back (review L3). */
export const ANSWER_WAIT_MS = 15_000;

/** 'answered' when `promise` resolves (it rejects as it does), or 'late' after `ms` (a later answer is dropped). */
function withinTime(promise: Promise<void>, ms: number): Promise<'answered' | 'late'> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((resolve) => {
        timer = setTimeout(() => resolve('late'), ms);
    });
    return Promise.race([promise.then(() => 'answered' as const), late]).finally(() =>
        clearTimeout(timer),
    );
}

export type AchievementsState = 'loading' | 'failed' | 'ready';

export type AchievementsPanelProps = {
    state: AchievementsState;
    items: readonly AchievementItem[];
    /** The worn title (the profile row's `displayedAchievementId`). */
    equippedId: number | undefined;
    /** False for a guest: titles are earned but cannot be worn (the module refuses). */
    canEquip: boolean;
    /** Resolves when the module accepted; rejects with its refusal. */
    onEquip: (id: number | undefined) => Promise<void>;
    /** The sentence for a failed call (`reducerErrorText` with the page's texts). */
    errorText: (error: unknown) => string;
    /** A guest's "Link Discord" (opens the shell's sign-in dialog). */
    onLinkDiscord?: (trigger: HTMLElement | null) => void;
    layout?: 'list' | 'groups';
    /** The time limit on one call's answer (ANSWER_WAIT_MS; shorter in tests). */
    answerWaitMs?: number;
};

type Status = { kind: 'ok' | 'error'; text: string } | null;

export function AchievementsPanel({
    state,
    items,
    equippedId,
    canEquip,
    onEquip,
    errorText,
    onLinkDiscord,
    layout = 'list',
    answerWaitMs = ANSWER_WAIT_MS,
}: AchievementsPanelProps) {
    const [filter, setFilter] = useState<AchievementFilter>('all');
    const [busy, setBusy] = useState<{ id: number; equip: boolean } | null>(null);
    const [status, setStatus] = useState<Status>(null);
    const linkRef = useRef<HTMLButtonElement>(null);
    const alive = useRef(true);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);

    const earned = countEarned(items);
    const shown = filterItems(items, filter);
    const ready = state === 'ready';
    const announced = useAnnouncement(TEXT.shown(shown.length), ready);

    // The guard is a ref as well as the state: two presses inside one event batch both see the old state.
    const inFlight = useRef(false);
    const act = async (item: AchievementItem, equip: boolean) => {
        if (busy || inFlight.current) return;
        inFlight.current = true;
        setBusy({ id: item.id, equip });
        setStatus(null);
        try {
            const answer = await withinTime(onEquip(equip ? item.id : undefined), answerWaitMs);
            if (!alive.current) return;
            if (answer === 'late') {
                setStatus({ kind: 'error', text: TEXT.noAnswer });
                return;
            }
            setStatus({ kind: 'ok', text: equip ? TEXT.nowWorn(item.name) : TEXT.removed });
        } catch (error) {
            if (!alive.current) return;
            setStatus({ kind: 'error', text: errorText(error) });
        } finally {
            inFlight.current = false;
            if (alive.current) setBusy(null);
        }
    };

    if (state === 'loading') {
        return (
            <p className={styles.note} role="status">
                {TEXT.loading}
            </p>
        );
    }
    if (state === 'failed') {
        return (
            <p className={styles.note} data-tone="error" role="status">
                {TEXT.failed}
            </p>
        );
    }
    if (items.length === 0) {
        return <p className={styles.note}>{TEXT.noneDefined}</p>;
    }

    // Layout B puts the rows under an `h3` group label, so its row names are `h4` (review L5).
    const rows = (list: readonly AchievementItem[]) => (
        <ul className={styles.list}>
            {list.map((item) => (
                <Row
                    key={item.id}
                    item={item}
                    nameLevel={layout === 'groups' ? 4 : 3}
                    equipped={item.id === equippedId}
                    canEquip={canEquip}
                    busy={busy}
                    onAct={(equip) => void act(item, equip)}
                />
            ))}
        </ul>
    );

    return (
        <div className={styles.panel}>
            {!canEquip && (
                <div className={styles.banner}>
                    <p className={styles.bannerText}>{TEXT.guestNote}</p>
                    {onLinkDiscord && (
                        <button
                            ref={linkRef}
                            type="button"
                            className={styles.linkButton}
                            aria-haspopup="dialog"
                            onClick={() => onLinkDiscord(linkRef.current)}
                        >
                            {TEXT.linkDiscord}
                        </button>
                    )}
                </div>
            )}
            {earned === 0 && filter !== 'earned' && (
                <div className={styles.invite}>
                    <MedalIcon className={styles.inviteIcon} />
                    <div>
                        <p className={styles.inviteTitle}>{TEXT.noneEarnedTitle}</p>
                        <p className={styles.inviteText}>{TEXT.noneEarnedText}</p>
                    </div>
                </div>
            )}
            <div className={styles.controls}>
                <SegmentedControl<AchievementFilter>
                    label={TEXT.filterLabel}
                    value={filter}
                    onChange={setFilter}
                    options={[
                        { value: 'all', label: TEXT.filter.all(items.length) },
                        { value: 'earned', label: TEXT.filter.earned(earned) },
                        { value: 'locked', label: TEXT.filter.locked(items.length - earned) },
                    ]}
                />
            </div>
            <p
                className={styles.status}
                data-tone={status?.kind}
                role="status"
                data-achievements-status=""
            >
                {status?.text}
            </p>
            <p className={hidden.visuallyHidden} role="status">
                {announced}
            </p>
            {shown.length === 0 ? (
                <p className={styles.note}>
                    {filter === 'earned' ? TEXT.noneEarnedFiltered : TEXT.noneLocked}
                </p>
            ) : layout === 'groups' ? (
                groupByRarity(shown).map((group) => (
                    <GroupSection key={group.rarity} rarity={group.rarity}>
                        {rows(group.items)}
                    </GroupSection>
                ))
            ) : (
                rows(shown)
            )}
        </div>
    );
}

function GroupSection({
    rarity,
    children,
}: {
    rarity: AchievementItem['rarity'];
    children: ReactNode;
}) {
    const id = useId();
    return (
        <section className={styles.group} aria-labelledby={id}>
            <SectionLabel id={id} level={3}>
                {TEXT.rarity[rarity]}
            </SectionLabel>
            {children}
        </section>
    );
}

function Row({
    item,
    nameLevel,
    equipped,
    canEquip,
    busy,
    onAct,
}: {
    item: AchievementItem;
    nameLevel: 3 | 4;
    equipped: boolean;
    canEquip: boolean;
    busy: { id: number; equip: boolean } | null;
    onAct: (equip: boolean) => void;
}) {
    const isEarned = item.earnedAt !== undefined;
    const pressable = isEarned && canEquip;
    const mine = busy?.id === item.id;
    const Name = nameLevel === 4 ? 'h4' : 'h3';
    return (
        <ToggleCard
            as="li"
            className={styles.row}
            pressed={equipped}
            interactive={pressable}
            busy={busy !== null}
            data-rarity={item.rarity.toLowerCase()}
            data-earned={isEarned ? '' : undefined}
            data-equipped={equipped ? '' : undefined}
        >
            <span className={styles.medal} aria-hidden="true">
                {isEarned ? <MedalIcon /> : <LockIcon />}
            </span>
            <div className={styles.main}>
                <Name className={styles.name}>
                    {pressable ? (
                        <ToggleCardControl
                            pressed={equipped}
                            disabled={busy !== null}
                            onToggle={() => onAct(!equipped)}
                        >
                            {item.name}
                        </ToggleCardControl>
                    ) : (
                        item.name
                    )}
                </Name>
                <p className={styles.desc}>{item.description}</p>
                <div className={styles.meta}>
                    <span className={styles.rarityChip}>{TEXT.rarity[item.rarity]}</span>
                    {item.unique && (
                        <span className={styles.unique}>
                            <span className={styles.uniqueChip}>
                                <StarIcon className={styles.chipIcon} />
                                {TEXT.unique}
                            </span>
                            <InfoPopover
                                label={TEXT.uniqueInfo}
                                form="pill"
                                className={styles.uniqueInfo}
                            >
                                {TEXT.uniqueHint}
                            </InfoPopover>
                        </span>
                    )}
                    {item.manualOnly && <span className={styles.metaText}>{TEXT.manual}</span>}
                    <span className={styles.metaText}>
                        {isEarned
                            ? TEXT.earned(formatEarnedDate(item.earnedAt as number))
                            : TEXT.locked}
                    </span>
                </div>
            </div>
            {isEarned && (mine || equipped) && (
                <div className={styles.actions}>
                    {mine ? (
                        <ToggleCardMark busy>
                            {busy?.equip ? TEXT.equipping : TEXT.unequipping}
                        </ToggleCardMark>
                    ) : (
                        <ToggleCardMark>{TEXT.equipped}</ToggleCardMark>
                    )}
                </div>
            )}
        </ToggleCard>
    );
}
