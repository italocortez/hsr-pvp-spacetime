import { type ReactNode, type RefObject, useEffect, useState } from 'react';
import { FilterChips } from '@/components/FilterChips/FilterChips';
import { FilterSearch } from '@/components/FilterSearch/FilterSearch';
import { MultiSelectDropdown } from '@/components/MultiSelectDropdown/MultiSelectDropdown';
import {
    type CharacterFilterGroup,
    type CharacterFilterSelection,
    filterGroupsShown,
} from '@/lib/characterFilters';
import { ELEMENT_LABEL, PATH_LABEL, ROLE_LABEL } from '@/lib/rosterModel';
import {
    CHARACTER_RARITIES,
    ELEMENTS,
    PATHS,
    type RarityParam,
    ROLES,
    SEARCH_MAX,
} from '@/lib/rosterSearch';
import styles from './CharacterFilterBar.module.css';

/*
 * The character filter row (S14.5b1; extracted from the costs page's filter row, S14.2c to S14.2e, and the team
 * builder's pool, S14.3a, which both render it unchanged): a `<search>` landmark holding the search with its red
 * "Clear N" (`FilterSearch`), element (`fit` on phones), path, role, then Archetype and rarity as one unit that always
 * shares a line and wraps together. The line count depends on the width only, never on what is picked.
 *
 * - `groups` picks a subset in this fixed order (default: all). Without Archetype, rarity stands on its own and the
 *   search keeps the shared 200px basis (the costs page's Light Cones tab: search, path, rarity).
 * - `extra` is one more item at the end of the row (the roster's All / Owned / Not owned switch, S14.5b3).
 * - The field keeps what is typed (a leading space, say); `query` is the stored search, and a new stored value that
 *   differs from the field's trimmed text replaces it (a Clear, a back navigation).
 * - The caller owns the selection and the search's storage (an address, a page state) and moves focus after Clear.
 */

export type CharacterFilterBarProps = {
    /** The `<search>` landmark's name ("Filters", "Pool filters"). */
    label: string;
    /** The search field's name (default "Search"). */
    searchLabel?: string;
    placeholder: string;
    /** The stored search text. */
    query: string;
    onQuery: (text: string) => void;
    searchRef?: RefObject<HTMLInputElement>;
    /** Active filters (search included): Clear shows while above 0. */
    filterCount: number;
    onClear: () => void;
    selected: CharacterFilterSelection;
    onToggle: <K extends CharacterFilterGroup>(
        key: K,
        value: CharacterFilterSelection[K][number],
    ) => void;
    /** The filter groups shown, in the row's fixed order (default: every group). */
    groups?: readonly CharacterFilterGroup[];
    /** The rarity chips (default: the characters' 5★ and 4★). */
    rarities?: readonly RarityParam[];
    archetypeNames?: readonly string[];
    /** The archetype list has loaded (its empty text says "No archetypes yet." rather than "Loading archetypes…"). */
    archetypesReady?: boolean;
    /** One more control at the end of the row. */
    extra?: ReactNode;
    /** Phones: the row's side padding is 16px instead of 22px (the team builder's pool). */
    narrowPhoneInset?: boolean;
};

export function CharacterFilterBar(props: CharacterFilterBarProps) {
    const { selected, onToggle } = props;
    const shown = filterGroupsShown(props.groups);
    const [text, setText] = useState(props.query);
    useEffect(() => {
        setText((current) => (current.trim() === props.query.trim() ? current : props.query));
    }, [props.query]);

    const rarity = shown.rarity && (
        <FilterChips
            label="Filter by rarity"
            options={(props.rarities ?? CHARACTER_RARITIES).map((r) => ({
                value: r,
                label: `${r}★`,
                prestige: r === '5',
            }))}
            selected={selected.rarity}
            onToggle={(v) => onToggle('rarity', v)}
        />
    );

    return (
        <search
            className={styles.row}
            aria-label={props.label}
            data-narrow-phone-inset={props.narrowPhoneInset || undefined}
        >
            {/* The search and Clear share one box at every width (S14.2d): Clear takes its room from the search, so
                it never adds a line or moves another control. Clear comes right after the search in the source too,
                so focus order matches what is seen. */}
            <FilterSearch
                className={styles.searchGroup}
                label={props.searchLabel}
                inputRef={props.searchRef}
                value={text}
                maxLength={SEARCH_MAX}
                placeholder={props.placeholder}
                onChange={(value) => {
                    setText(value);
                    props.onQuery(value);
                }}
                filterCount={props.filterCount}
                onClear={props.onClear}
            />
            {shown.el && (
                <FilterChips
                    label="Filter by element"
                    wide
                    layout="fit"
                    options={ELEMENTS.map((e) => ({
                        value: e,
                        label: ELEMENT_LABEL[e],
                        icon: `/elements/${e}.webp`,
                    }))}
                    selected={selected.el}
                    onToggle={(v) => onToggle('el', v)}
                />
            )}
            {shown.path && (
                <FilterChips
                    label="Filter by path"
                    wide
                    options={PATHS.map((p) => ({
                        value: p,
                        label: PATH_LABEL[p],
                        icon: `/paths/${p}.webp`,
                    }))}
                    selected={selected.path}
                    onToggle={(v) => onToggle('path', v)}
                />
            )}
            {shown.role && (
                <FilterChips
                    label="Filter by role"
                    options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
                    selected={selected.role}
                    onToggle={(v) => onToggle('role', v)}
                />
            )}
            {shown.arch ? (
                // Archetype and rarity: one unit that always shares a line and wraps together (A189 item 1).
                <div className={styles.pair}>
                    <MultiSelectDropdown
                        label="Archetype"
                        listLabel="Filter by archetype"
                        emptyText={
                            props.archetypesReady ? 'No archetypes yet.' : 'Loading archetypes…'
                        }
                        options={(props.archetypeNames ?? []).map((name) => ({
                            value: name,
                            label: name,
                        }))}
                        selected={selected.arch}
                        onToggle={(v) => onToggle('arch', v)}
                    />
                    {rarity}
                </div>
            ) : (
                rarity
            )}
            {props.extra}
        </search>
    );
}
