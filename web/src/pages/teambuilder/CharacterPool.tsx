import { TEAM_SIZE } from '@shared/teambuilder';
import type { RefObject } from 'react';
import { CharacterFilterBar } from '@/components/CharacterFilterBar/CharacterFilterBar';
import { RemoteImage } from '@/components/RemoteImage/RemoteImage';
import { MagnifierIcon } from '@/components/SearchField/SearchField';
import { ROLE_LABEL } from '@/lib/rosterModel';
import styles from './CharacterPool.module.css';
import type { TeamBuilderView } from './teambuilderSearch';
import type { DataState, PoolCharacter } from './useTeamBuilderPage';

/*
 * The character pool (S14.3a; the mockup's `.poolBody`, `.filters`, `.poolGrid`, `.charCard`): the costs page's
 * filter row (search with Clear, element, path, role, then Archetype with rarity; A190 item 7; the shared
 * `CharacterFilterBar` since S14.5b1, with the pool's 16px phone sides) and a grid of cards.
 * A card is a toggle button (`aria-pressed` = on the team): a press adds the character to the slot last chosen on
 * the roster (or the first empty slot), a press on a picked card removes it. Portraits load lazily through
 * `RemoteImage` (the pool is below the fold at every width). The filter lines follow the costs page's rule: at a
 * given width they do not change when a filter is picked or Clear appears.
 *
 * S14.3i (the user's ruling of 2026-11-17, "option A"): while the team holds TEAM_SIZE characters the grid carries
 * `data-team-full` and every unpicked card `aria-disabled="true"`: dimmed, default cursor, no hover lift or glow. They
 * stay real, focusable buttons with their names; a press still does nothing but the page's full-team announcement.
 */

export type PoolProps = {
    view: TeamBuilderView;
    pool: readonly PoolCharacter[];
    picked: ReadonlySet<string>;
    dataState: DataState;
    filterCount: number;
    archetypeNames: readonly string[];
    archetypesReady: boolean;
    searchRef?: RefObject<HTMLInputElement>;
    onToggle: <K extends 'el' | 'path' | 'role' | 'rarity' | 'arch'>(
        key: K,
        value: TeamBuilderView[K][number],
    ) => void;
    onQuery: (text: string) => void;
    onClearFilters: () => void;
    onPick: (name: string) => void;
    onRetry: () => void;
};

const SKELETONS = Array.from({ length: 12 }, (_, i) => i);

export function CharacterPool(props: PoolProps) {
    const { view, pool, picked, dataState, filterCount } = props;
    const full = picked.size >= TEAM_SIZE;

    const clear = () => {
        props.onClearFilters();
        props.searchRef?.current?.focus();
    };

    return (
        <div className={styles.body}>
            <CharacterFilterBar
                label="Pool filters"
                searchLabel="Search characters"
                placeholder={'Search by name or alias…'}
                query={view.q}
                onQuery={props.onQuery}
                searchRef={props.searchRef}
                filterCount={filterCount}
                onClear={clear}
                selected={view}
                onToggle={props.onToggle}
                archetypeNames={props.archetypeNames}
                archetypesReady={props.archetypesReady}
                narrowPhoneInset
            />

            {/* S14.3h (the user's ruling of 2026-11-17): no visible line between the filters and the cards; the
                page's status region says what a pick did. */}
            {/* The grid's own size container (the mockup's @container pool), kept apart from the filter row: a
                container around the row as well (nested in the search box's own) collapsed the search field to
                0px in Edge after a window resize. */}
            <div className={styles.results}>
                {dataState === 'error' ? (
                    <div className={styles.state}>
                        <p>The characters could not be loaded.</p>
                        <button
                            type="button"
                            className={styles.stateButton}
                            onClick={() => {
                                props.onRetry();
                                // Retry goes away with the message: focus moves to the search field.
                                props.searchRef?.current?.focus();
                            }}
                        >
                            Retry
                        </button>
                    </div>
                ) : dataState === 'loading' ? (
                    <ul className={styles.grid} aria-busy="true" aria-label="Loading characters">
                        {SKELETONS.map((i) => (
                            <li key={i} className={styles.skeleton} aria-hidden="true" />
                        ))}
                    </ul>
                ) : pool.length === 0 ? (
                    <div className={styles.state} role="status">
                        <MagnifierIcon className={styles.stateIcon} strokeWidth={1.6} minus />
                        <p>No characters found matching your filters.</p>
                        {filterCount > 0 && (
                            <button type="button" className={styles.stateButton} onClick={clear}>
                                Clear filters
                            </button>
                        )}
                    </div>
                ) : (
                    <ul
                        className={styles.grid}
                        aria-label="Characters"
                        data-team-full={full || undefined}
                    >
                        {pool.map((c) => {
                            const on = picked.has(c.name);
                            const unavailable = full && !on;
                            return (
                                <li key={c.name} className={styles.gridItem}>
                                    <button
                                        type="button"
                                        className={styles.card}
                                        data-rarity={c.rarity}
                                        data-picked={on || undefined}
                                        aria-pressed={on}
                                        aria-disabled={unavailable || undefined}
                                        aria-label={`${c.displayName}, ${ROLE_LABEL[c.role]}, ${c.rarity} star`}
                                        onClick={() => props.onPick(c.name)}
                                    >
                                        <RemoteImage
                                            src={c.imageUrl}
                                            alt=""
                                            width={150}
                                            height={200}
                                            className={styles.portrait}
                                        />
                                        <img
                                            className={styles.element}
                                            src={`/elements/${c.element}.webp`}
                                            alt=""
                                            width={26}
                                            height={26}
                                        />
                                        <img
                                            className={styles.path}
                                            src={`/paths/${c.path}.webp`}
                                            alt=""
                                            width={26}
                                            height={26}
                                        />
                                        {on && (
                                            <span className={styles.pickedTag} aria-hidden="true">
                                                Picked
                                            </span>
                                        )}
                                        <span className={styles.meta}>
                                            <span className={styles.name}>{c.displayName}</span>
                                            <span className={styles.role}>
                                                {ROLE_LABEL[c.role]}
                                                <span className={styles.dot} aria-hidden="true" />
                                                {c.rarity}
                                                {'★'}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </div>
    );
}
