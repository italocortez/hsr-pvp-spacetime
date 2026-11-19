import type { HsrCharacter } from '@bindings/types';
import { describe, expect, it } from 'vitest';
import type { RosterFilters } from '@/lib/rosterModel';
import {
    addAllChanges,
    gridCharacters,
    removeAllChanges,
    shownCharacters,
    toggleWant,
} from './rosterGridModel';

/* T-S14.5b3: the roster grid's rules: the reference rows as cards, the Owned switch with the shared filters, a click, and the two group actions. */

const row = (name: string, displayName: string, rarity: number, element: string, role: string) =>
    ({
        name,
        displayName,
        rarity,
        imageUrl: '',
        element: { tag: element },
        path: { tag: 'Nihility' },
        role: { tag: role },
        aliases: [name, `${displayName} alias`],
    }) as unknown as HsrCharacter;

const ALL = gridCharacters(
    [
        row('kafka', 'Kafka', 5, 'Lightning', 'Support'),
        row('pela', 'Pela', 4, 'Ice', 'Support'),
        row('acheron', 'Acheron', 5, 'Lightning', 'Dps'),
    ],
    new Map([['kafka', ['DoT']]]),
);
const NONE: RosterFilters = { el: [], path: [], role: [], rarity: [], arch: [], q: '' };
const owned = new Map([['kafka', 3]]);

describe('roster grid model', () => {
    it('lists the characters by shown name with lower-case tags and their archetypes', () => {
        expect(ALL.map((c) => c.name)).toEqual(['acheron', 'kafka', 'pela']);
        expect(ALL[1]).toMatchObject({
            element: 'lightning',
            role: 'support',
            archetypes: ['DoT'],
        });
    });

    it('the Owned switch combines with the other filters', () => {
        const names = (o: 'all' | 'owned' | 'unowned', f = NONE) =>
            shownCharacters(ALL, f, o, owned).map((c) => c.name);
        expect(names('all')).toEqual(['acheron', 'kafka', 'pela']);
        expect(names('owned')).toEqual(['kafka']);
        expect(names('unowned')).toEqual(['acheron', 'pela']);
        expect(names('unowned', { ...NONE, rarity: ['5'] })).toEqual(['acheron']);
        expect(names('all', { ...NONE, q: 'pela alias' })).toEqual(['pela']);
    });

    it('a click removes an owned character and adds one not owned at E0', () => {
        expect(toggleWant(owned, 'kafka')).toBe('removed');
        expect(toggleWant(owned, 'pela')).toBe(0);
    });

    it('Add all shown adds the shown ones not owned at E0; Remove all shown removes the shown owned ones', () => {
        expect(addAllChanges(ALL, owned)).toEqual([
            ['acheron', 0],
            ['pela', 0],
        ]);
        expect(removeAllChanges(ALL, owned)).toEqual([['kafka', 'removed']]);
    });
});
