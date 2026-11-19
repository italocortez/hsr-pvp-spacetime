import type { RosterFilters } from './rosterModel';

/*
 * The character filter row's groups (S14.5b1, `components/CharacterFilterBar`). The rules that match a character
 * against a selection stay in `rosterModel.ts` (`matchesCharacterFilters`, `activeFilterCount`); this file only says
 * which groups a row shows.
 */

/** The chip and dropdown groups of the row, in the order they appear. */
export const CHARACTER_FILTER_GROUPS = ['el', 'path', 'role', 'arch', 'rarity'] as const;
export type CharacterFilterGroup = (typeof CHARACTER_FILTER_GROUPS)[number];

/** What is picked in each group (the filters without the search). */
export type CharacterFilterSelection = Omit<RosterFilters, 'q'>;

/** Which groups a row shows: the listed ones (order ignored), or every group when none is given. */
export function filterGroupsShown(
    groups: readonly CharacterFilterGroup[] | undefined,
): Record<CharacterFilterGroup, boolean> {
    const list = groups ?? CHARACTER_FILTER_GROUPS;
    return {
        el: list.includes('el'),
        path: list.includes('path'),
        role: list.includes('role'),
        arch: list.includes('arch'),
        rarity: list.includes('rarity'),
    };
}
