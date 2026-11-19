import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CharacterFilterBar } from '@/components/CharacterFilterBar/CharacterFilterBar';
import { Dialog } from '@/components/Dialog/Dialog';
import { OwnedCharacterCard } from '@/components/OwnedCharacterCard/OwnedCharacterCard';
import { SaveStateLine } from '@/components/SaveStateLine/SaveStateLine';
import { MagnifierIcon } from '@/components/SearchField/SearchField';
import { SectionLabel } from '@/components/SectionLabel/SectionLabel';
import { SegmentedControl } from '@/components/SegmentedControl/SegmentedControl';
import type { CharacterFilterGroup, CharacterFilterSelection } from '@/lib/characterFilters';
import type { GameAccount } from '@/lib/gameAccounts';
import type { RosterSaveStatus, Want } from '@/lib/rosterEdits';
import { activeFilterCount } from '@/lib/rosterModel';
// Look B only (the ring): a cross-page import, to be resolved with the user's pick of L4 (moved to `components/` if
// B wins, removed with the look if A wins).
import { accountView, SaveIndicator } from '@/pages/teambuilder/AutosaveRing';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './RosterCharacterGrid.module.css';
import {
    addAllChanges,
    type GridCharacter,
    type OwnedFilter,
    removeAllChanges,
    shownCharacters,
    toggleWant,
} from './rosterGridModel';
import { ROSTER_TEXT as TEXT } from './rosterText';
import type { RosterVariants } from './rosterVariants';

/*
 * The roster view's character grid (S14.5b3; design/mockups/profile.html `.rosterFilters`, `.rosterGrid`,
 * `.rosterChar`). Presentational: the route (`RosterView`) and the dev fixture (`dev/RosterDemo`) give it the
 * characters, the shown account (with its unsent edits already on top) and the save status, and take the changes.
 *
 * - The shared `CharacterFilterBar` with rarity, and the All / Owned / Not owned switch in its `extra` slot (A231
 *   item 16); the owned and shown counts; the empty-result state with Clear filters. Filters stay when another account
 *   is shown.
 * - One card per character (shared `OwnedCharacterCard`, look A row or B tile; its shared `EidolonStepper`). A click
 *   on Add / Owned changes ownership; a character added back gets the level the account still holds (an unsent
 *   removal undone), else E0 (review M4, `restoreLevelOf`).
 * - Fix pass S2: with "Owned" or "Not owned" selected, a card the person toggled stays in the list (marked "Added" or
 *   "Removed") until the switch, the search, a filter or the shown account changes, so the eidolon can be set after
 *   an Add, a click can be undone and focus stays on the card. The cards of "Add all shown" and "Remove all shown"
 *   stay the same way (second review low 7), so the list does not empty at once. The owned count is live; "shown"
 *   counts the cards in the list, the kept ones included.
 * - "Add all shown" and "Remove all shown" act on what the filters show (A231 item 11); removal asks first in the
 *   shared `Dialog`, naming the count. Each is one edit, which the queue sends at once as one save. Pressed while
 *   there is nothing to do, a visible line says why (review low 7; the reason is also the button's description).
 * - The save state (look A the shared `SaveStateLine`, look B the team builder's ring) sits in the grid's head, which
 *   is sticky under the app bar while the cards scroll, so a refusal, its rollback or a pause shows wherever the
 *   person is in the list (fix pass S5).
 * - Read-outs: one polite region for the group actions and the stepper ("Kafka E3"); the steppers' own values are not
 *   live, so a rollback or rows from another tab do not read out every changed card (review low 8).
 * - Performance: the cards are memoised and their callbacks stable, so a click renders one card; every card past the
 *   first screen skips layout and paint until it scrolls near (`content-visibility: auto` with a remembered size,
 *   web-guidance performance/defer-rendering-heavy-content.md).
 */

export type GridDataState = 'loading' | 'failed' | 'ready';

const NO_FILTERS: CharacterFilterSelection = { el: [], path: [], role: [], rarity: [], arch: [] };
const NO_NAMES: ReadonlySet<string> = new Set();

export type RosterCharacterGridProps = {
    account: GameAccount;
    characters: readonly GridCharacter[];
    dataState: GridDataState;
    archetypeNames: readonly string[];
    archetypesReady: boolean;
    status: RosterSaveStatus;
    /** The queue's clock (the save line's countdown). */
    now: () => number;
    onChange: (accountId: number, name: string, want: Want) => void;
    onChangeMany: (accountId: number, changes: readonly (readonly [string, Want])[]) => void;
    /** The level a character added back gets (else E0). */
    restoreLevelOf?: (accountId: number, name: string) => number;
    /** "Try again" after a server failure. */
    onRetrySave?: (accountId: number) => void;
    onRetry: () => void;
    variants: Pick<RosterVariants, 'card' | 'save'>;
};

export function RosterCharacterGrid(props: RosterCharacterGridProps) {
    const { account, characters, dataState, status, variants } = props;
    const titleId = useId();
    const hintId = useId();
    const searchRef = useRef<HTMLInputElement>(null);
    const removeRef = useRef<HTMLButtonElement>(null);
    const [selected, setSelected] = useState<CharacterFilterSelection>(NO_FILTERS);
    const [query, setQuery] = useState('');
    const [ownedFilter, setOwnedFilter] = useState<OwnedFilter>('all');
    const [confirmRemove, setConfirmRemove] = useState(false);
    const [said, setSaid] = useState('');

    // What the list is a view of: the cards kept after a click and a group action's hint last until it changes.
    const viewKey = `${account.id}|${ownedFilter}|${query}|${JSON.stringify(selected)}`;
    const [kept, setKept] = useState<{ key: string; names: ReadonlySet<string> }>({
        key: viewKey,
        names: NO_NAMES,
    });
    const [hint, setHint] = useState<{ key: string; text: string } | null>(null);
    // A changed view starts clean (also when it changes back: All, then Not owned again).
    if (kept.key !== viewKey) {
        setKept({ key: viewKey, names: NO_NAMES });
        if (hint) setHint(null);
    }
    const keptNames = kept.key === viewKey ? kept.names : NO_NAMES;
    const hintText = hint?.key === viewKey ? hint.text : '';

    const filters = useMemo(() => ({ ...selected, q: query }), [selected, query]);
    const ownership = account.characters;
    const shown = useMemo(
        () => shownCharacters(characters, filters, ownedFilter, ownership, keptNames),
        [characters, filters, ownedFilter, ownership, keptNames],
    );
    const toAdd = useMemo(() => addAllChanges(shown, ownership), [shown, ownership]);
    const toRemove = useMemo(() => removeAllChanges(shown, ownership), [shown, ownership]);
    const filterCount = activeFilterCount(filters) + (ownedFilter === 'all' ? 0 : 1);
    const displayNames = useMemo(
        () => new Map(characters.map((c) => [c.name, c.displayName])),
        [characters],
    );

    // Stable callbacks for the memoised cards: they read the latest props through a ref.
    const latest = useRef({ account, props, viewKey, displayNames });
    latest.current = { account, props, viewKey, displayNames };
    const onToggle = useCallback((name: string) => {
        const { account: a, props: p, viewKey: key } = latest.current;
        setKept((k) => ({
            key,
            names: new Set([...(k.key === key ? k.names : NO_NAMES), name]),
        }));
        p.onChange(a.id, name, toggleWant(a.characters, name, p.restoreLevelOf?.(a.id, name)));
    }, []);
    const onEidolon = useCallback((name: string, level: number) => {
        const { account: a, props: p, displayNames: names } = latest.current;
        p.onChange(a.id, name, level);
        setSaid(TEXT.eidolonSaid(names.get(name) ?? name, level));
    }, []);

    // The sticky head's height (one row, or several when a refusal wraps) for the cards' scroll margin (low 9).
    const gridRef = useRef<HTMLElement>(null);
    const headRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const grid = gridRef.current;
        const head = headRef.current;
        if (!grid || !head || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(() =>
            grid.style.setProperty('--roster-head', `${head.offsetHeight}px`),
        );
        observer.observe(head);
        return () => observer.disconnect();
    }, []);

    // A dialog opened for one account closes if another is shown.
    const dialogAccount = useRef(account.id);
    useEffect(() => {
        if (dialogAccount.current !== account.id) setConfirmRemove(false);
        dialogAccount.current = account.id;
    }, [account.id]);

    const clear = () => {
        setSelected(NO_FILTERS);
        setQuery('');
        setOwnedFilter('all');
        searchRef.current?.focus();
    };

    // A group action keeps its cards in place as a single toggle does (second review low 7): under Owned or Not owned
    // the list does not empty at once.
    const keep = (names: readonly string[]) =>
        setKept((k) => ({
            key: viewKey,
            names: new Set([...(k.key === viewKey ? k.names : NO_NAMES), ...names]),
        }));
    const addAll = () => {
        if (toAdd.length === 0) {
            setHint({ key: viewKey, text: TEXT.addAllNone });
            return;
        }
        setHint(null);
        keep(toAdd.map(([name]) => name));
        props.onChangeMany(account.id, toAdd);
        setSaid(TEXT.addedMany(toAdd.length, account.label));
    };
    const removeAll = () => {
        setConfirmRemove(false);
        if (toRemove.length === 0) return;
        keep(toRemove.map(([name]) => name));
        props.onChangeMany(account.id, toRemove);
        setSaid(TEXT.removedMany(toRemove.length, account.label));
    };

    return (
        <section
            ref={gridRef}
            className={styles.grid}
            aria-labelledby={titleId}
            data-look={variants.card}
        >
            <div ref={headRef} className={styles.head}>
                <SectionLabel id={titleId} level={3}>
                    {TEXT.gridTitle}
                </SectionLabel>
                {variants.save === 'ring' ? (
                    <RingStatus status={status} accountId={account.id} />
                ) : (
                    <SaveStateLine
                        state={status}
                        now={props.now}
                        onRetry={
                            props.onRetrySave ? () => props.onRetrySave?.(account.id) : undefined
                        }
                    />
                )}
            </div>

            <CharacterFilterBar
                label={TEXT.filtersLabel}
                searchLabel={TEXT.searchLabel}
                placeholder={TEXT.searchPlaceholder}
                query={query}
                onQuery={setQuery}
                searchRef={searchRef}
                filterCount={filterCount}
                onClear={clear}
                selected={selected}
                onToggle={<K extends CharacterFilterGroup>(
                    key: K,
                    value: CharacterFilterSelection[K][number],
                ) =>
                    setSelected((s) => {
                        const list = s[key] as readonly string[];
                        const v = value as string;
                        return {
                            ...s,
                            [key]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v],
                        };
                    })
                }
                archetypeNames={props.archetypeNames}
                archetypesReady={props.archetypesReady}
                extra={
                    <span className={styles.ownedSwitch}>
                        <SegmentedControl
                            label={TEXT.ownedFilter}
                            showLabel={false}
                            options={[
                                { value: 'all', label: TEXT.ownedAll },
                                { value: 'owned', label: TEXT.ownedOwned },
                                { value: 'unowned', label: TEXT.ownedNot },
                            ]}
                            value={ownedFilter}
                            onChange={setOwnedFilter}
                        />
                    </span>
                }
            />

            {dataState === 'failed' ? (
                <div className={styles.state} role="alert">
                    <p>{TEXT.charactersFailed}</p>
                    <button type="button" className={styles.stateButton} onClick={props.onRetry}>
                        {TEXT.retry}
                    </button>
                </div>
            ) : dataState === 'loading' ? (
                <p className={styles.state} aria-busy="true">
                    {TEXT.charactersLoading}
                </p>
            ) : (
                <div className={styles.results}>
                    <div className={styles.bar}>
                        <p className={styles.count}>
                            {TEXT.gridCount(ownership.size, characters.length, shown.length)}
                        </p>
                        <div className={styles.groupActions}>
                            <button
                                type="button"
                                className={styles.groupButton}
                                aria-disabled={toAdd.length === 0 || undefined}
                                aria-describedby={toAdd.length === 0 ? `${hintId}-add` : undefined}
                                title={toAdd.length === 0 ? TEXT.addAllNone : undefined}
                                onClick={addAll}
                            >
                                {TEXT.addAllShown(toAdd.length)}
                            </button>
                            <button
                                ref={removeRef}
                                type="button"
                                className={`${styles.groupButton} ${styles.groupRemove}`}
                                aria-haspopup="dialog"
                                aria-disabled={toRemove.length === 0 || undefined}
                                aria-describedby={
                                    toRemove.length === 0 ? `${hintId}-remove` : undefined
                                }
                                title={toRemove.length === 0 ? TEXT.removeAllNone : undefined}
                                onClick={() => {
                                    if (toRemove.length > 0) {
                                        setHint(null);
                                        setConfirmRemove(true);
                                    } else setHint({ key: viewKey, text: TEXT.removeAllNone });
                                }}
                            >
                                {TEXT.removeAllShown(toRemove.length)}
                            </button>
                            <span hidden id={`${hintId}-add`}>
                                {TEXT.addAllNone}
                            </span>
                            <span hidden id={`${hintId}-remove`}>
                                {TEXT.removeAllNone}
                            </span>
                        </div>
                        {hintText && <p className={styles.hint}>{hintText}</p>}
                    </div>
                    {shown.length === 0 ? (
                        <div className={styles.state} role="status">
                            <MagnifierIcon className={styles.stateIcon} strokeWidth={1.6} minus />
                            <p>{TEXT.noMatch}</p>
                            {filterCount > 0 && (
                                <button
                                    type="button"
                                    className={styles.stateButton}
                                    onClick={clear}
                                >
                                    {TEXT.clearFilters}
                                </button>
                            )}
                        </div>
                    ) : (
                        <ul className={styles.list} aria-label={TEXT.gridListLabel(account.label)}>
                            {shown.map((c, i) => {
                                const owned = ownership.has(c.name);
                                const off =
                                    ownedFilter !== 'all' && (ownedFilter === 'owned') !== owned;
                                return (
                                    <li
                                        key={c.name}
                                        className={styles.item}
                                        data-deferred={i >= FIRST_SCREEN || undefined}
                                        data-owned={owned || undefined}
                                    >
                                        <OwnedCharacterCard
                                            character={c}
                                            eidolon={ownership.get(c.name)}
                                            onToggle={onToggle}
                                            onEidolon={onEidolon}
                                            look={variants.card}
                                            changeNote={
                                                off
                                                    ? owned
                                                        ? TEXT.keptAdded
                                                        : TEXT.keptRemoved
                                                    : undefined
                                            }
                                        />
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            )}

            <Dialog
                open={confirmRemove}
                onClose={() => setConfirmRemove(false)}
                title={TEXT.removeAllTitle(toRemove.length)}
                description={
                    <>
                        {TEXT.removeAllBody(toRemove.length, account.label)} {TEXT.removeAllSaved}
                    </>
                }
                closeLabel={TEXT.close}
                returnFocus={removeRef}
                actions={
                    <>
                        <button
                            type="button"
                            className={styles.dialogButton}
                            onClick={() => setConfirmRemove(false)}
                        >
                            {TEXT.removeAllKeep}
                        </button>
                        <button
                            type="button"
                            className={`${styles.dialogButton} ${styles.dialogDanger}`}
                            onClick={removeAll}
                        >
                            {TEXT.removeAllConfirm}
                        </button>
                    </>
                }
            />
            <p className={hidden.visuallyHidden} role="status">
                {said}
            </p>
        </section>
    );
}

/**
 * Cards from this index on are below the first screen at every width (two rows of four at the widest, eight rows of
 * one on a phone sit under the account panel), so they may skip rendering until they scroll near.
 */
const FIRST_SCREEN = 8;

/** Look B of the save state (research L4): the team builder's ring, fed the roster's status. */
function RingStatus({ status, accountId }: { status: RosterSaveStatus; accountId: number }) {
    const id = useId();
    const [saves, setSaves] = useState({ last: status.kind, n: 0 });
    if (status.kind !== saves.last)
        setSaves({ last: status.kind, n: saves.n + (status.kind === 'saved' ? 1 : 0) });
    const view = accountView(
        status.kind === 'waiting'
            ? { kind: 'waiting', from: status.due - 5000, due: status.due }
            : status.kind === 'saving'
              ? { kind: 'saving' }
              : status.kind === 'paused'
                ? { kind: 'blocked', reason: 'too-fast', message: null }
                : status.kind === 'offline'
                  ? { kind: 'blocked', reason: 'offline', message: null }
                  : status.kind === 'failed'
                    ? { kind: 'blocked', reason: 'server-stopped', message: null }
                    : status.kind === 'refused'
                      ? { kind: 'blocked', reason: 'refused', message: status.message }
                      : { kind: 'saved', everSaved: status.kind === 'saved' },
        `${id}-reason`,
    );
    return (
        <span className={styles.ring}>
            <SaveIndicator
                view={view}
                wordsId={`${id}-words`}
                loadoutId={String(accountId)}
                saves={saves.n}
            />
        </span>
    );
}
