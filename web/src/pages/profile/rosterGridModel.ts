import type { HsrCharacter } from '@bindings/types';
import type { OwnedCardCharacter } from '@/components/OwnedCharacterCard/OwnedCharacterCard';
import type { Characters, Want } from '@/lib/rosterEdits';
import { compareText, matchesCharacterFilters, type RosterFilters } from '@/lib/rosterModel';
import type { ElementParam, PathParam, RoleParam } from '@/lib/rosterSearch';

/*
 * The roster grid's rules (S14.5b3; pure): the characters of the reference set as the grid shows them, the filters
 * with the Owned switch (A231 item 16), and what a click and the two group actions change (A231 item 11). A removed
 * character added again starts at E0 (the brief); the group add adds at E0 too.
 */

export type GridCharacter = OwnedCardCharacter & {
    role: RoleParam;
    archetypes: readonly string[];
    aliases: readonly string[];
};

export type OwnedFilter = 'all' | 'owned' | 'unowned';
export const OWNED_FILTERS: readonly OwnedFilter[] = ['all', 'owned', 'unowned'];

const NONE: readonly string[] = [];
const lower = (tag: string) => tag.toLowerCase();

/** Every character of the reference set, by shown name. */
export function gridCharacters(
    rows: readonly HsrCharacter[],
    archetypesOf: ReadonlyMap<string, readonly string[]>,
): GridCharacter[] {
    return [...rows]
        .sort((a, b) => compareText(a.displayName, b.displayName))
        .map((c) => ({
            name: c.name,
            displayName: c.displayName,
            rarity: c.rarity,
            imageUrl: c.imageUrl,
            element: lower(c.element.tag) as ElementParam,
            path: lower(c.path.tag) as PathParam,
            role: lower(c.role.tag) as RoleParam,
            archetypes: archetypesOf.get(c.name) ?? NONE,
            aliases: c.aliases ?? NONE,
        }));
}

/** The characters the filters and the Owned switch let through, in the list's order. */
export function shownCharacters(
    all: readonly GridCharacter[],
    filters: RosterFilters,
    owned: OwnedFilter,
    ownership: Characters,
): GridCharacter[] {
    return all.filter(
        (c) =>
            (owned === 'all' || (owned === 'owned') === ownership.has(c.name)) &&
            matchesCharacterFilters(c, filters, c.aliases),
    );
}

/** A click on the Add / Owned button: an owned character goes; one not owned comes at E0. */
export function toggleWant(ownership: Characters, name: string): Want {
    return ownership.has(name) ? 'removed' : 0;
}

/** "Add all shown": every shown character not owned, at E0. */
export function addAllChanges(
    shown: readonly GridCharacter[],
    ownership: Characters,
): [string, Want][] {
    return shown.filter((c) => !ownership.has(c.name)).map((c) => [c.name, 0]);
}

/** "Remove all shown": every shown character that is owned. */
export function removeAllChanges(
    shown: readonly GridCharacter[],
    ownership: Characters,
): [string, Want][] {
    return shown.filter((c) => ownership.has(c.name)).map((c) => [c.name, 'removed']);
}
