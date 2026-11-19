import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { CheckIcon, LockIcon, MedalIcon, StarIcon } from '@/components/Icons/Icons';
import { SectionLabel } from '@/components/SectionLabel/SectionLabel';
import { SegmentedControl } from '@/components/SegmentedControl/SegmentedControl';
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
 * <date>", "Equip" / "Equipped"); locked rows dimmed with a padlock. A filter (All / Earned / Locked) narrows the list.
 *
 * Wearing a title: `onEquip(id)` equips, `onEquip(undefined)` takes it off (the module's `set_displayed_achievement`).
 * The worn title is the profile row's (`equippedId`), never a copy kept here, so the home's title card follows the
 * same row. One call at a time: while one is in flight every button is `aria-disabled`. The result is one polite
 * status line under the filter: the new title, or the module's refusal. A row's button stays the same element when
 * it turns from Equip to Unequip, so focus stays on it.
 *
 * Look question L1 (S14.5e): `layout` `list` (A, the mockup's one list) or `groups` (B, a section per rarity).
 */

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

    const act = async (item: AchievementItem, equip: boolean) => {
        if (busy) return;
        setBusy({ id: item.id, equip });
        setStatus(null);
        try {
            await onEquip(equip ? item.id : undefined);
            if (!alive.current) return;
            setStatus({ kind: 'ok', text: equip ? TEXT.nowWorn(item.name) : TEXT.removed });
        } catch (error) {
            if (!alive.current) return;
            setStatus({ kind: 'error', text: errorText(error) });
        } finally {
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

    const rows = (list: readonly AchievementItem[]) => (
        <ul className={styles.list}>
            {list.map((item) => (
                <Row
                    key={item.id}
                    item={item}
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
    equipped,
    canEquip,
    busy,
    onAct,
}: {
    item: AchievementItem;
    equipped: boolean;
    canEquip: boolean;
    busy: { id: number; equip: boolean } | null;
    onAct: (equip: boolean) => void;
}) {
    const isEarned = item.earnedAt !== undefined;
    const mine = busy?.id === item.id;
    const word = mine
        ? busy?.equip
            ? TEXT.equipping
            : TEXT.unequipping
        : equipped
          ? TEXT.unequip
          : TEXT.equip;
    return (
        <li
            className={styles.row}
            data-rarity={item.rarity.toLowerCase()}
            data-earned={isEarned ? '' : undefined}
            data-equipped={equipped ? '' : undefined}
        >
            <span className={styles.medal} aria-hidden="true">
                {isEarned ? <MedalIcon /> : <LockIcon />}
            </span>
            <div className={styles.main}>
                <h3 className={styles.name}>{item.name}</h3>
                <p className={styles.desc}>{item.description}</p>
                <div className={styles.meta}>
                    <span className={styles.rarityChip}>{TEXT.rarity[item.rarity]}</span>
                    {item.unique && (
                        <span className={styles.uniqueChip} title={TEXT.uniqueHint}>
                            <StarIcon className={styles.chipIcon} />
                            {TEXT.unique}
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
            {isEarned && (
                <div className={styles.actions}>
                    {equipped ? (
                        <span className={styles.equippedMark}>
                            <CheckIcon className={styles.chipIcon} />
                            {TEXT.equipped}
                        </span>
                    ) : null}
                    {canEquip && (
                        <button
                            type="button"
                            className={styles.equip}
                            data-kind={equipped ? 'unequip' : 'equip'}
                            aria-disabled={busy !== null}
                            onClick={() => {
                                if (busy === null) onAct(!equipped);
                            }}
                        >
                            {word} <span className={hidden.visuallyHidden}>{item.name}</span>
                        </button>
                    )}
                </div>
            )}
        </li>
    );
}
