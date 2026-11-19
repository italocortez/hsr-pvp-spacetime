import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
    type CharacterFilterGroup,
    type CharacterFilterSelection,
    filterGroupsShown,
} from '@/lib/characterFilters';
import { activeFilterCount } from '@/lib/rosterModel';
import { CharacterFilterBar, type CharacterFilterBarProps } from './CharacterFilterBar';

/* T-S14.5b1: the shared character filter row (extracted from the costs page and the team builder's pool). */

const NONE: CharacterFilterSelection = { el: [], path: [], role: [], arch: [], rarity: [] };

function Bar(props: Partial<CharacterFilterBarProps> & { onQuerySpy?: (q: string) => void }) {
    const [selected, setSelected] = useState<CharacterFilterSelection>(NONE);
    const [query, setQuery] = useState('');
    return (
        <CharacterFilterBar
            label="Filters"
            placeholder="Search by name or alias…"
            query={query}
            onQuery={(q) => {
                props.onQuerySpy?.(q);
                setQuery(q.trim());
            }}
            filterCount={activeFilterCount({ ...selected, q: query })}
            onClear={() => {
                setSelected(NONE);
                setQuery('');
            }}
            selected={selected}
            onToggle={(key, value) =>
                setSelected((s) => {
                    const list = s[key] as readonly string[];
                    return {
                        ...s,
                        [key]: list.includes(value)
                            ? list.filter((v) => v !== value)
                            : [...list, value],
                    };
                })
            }
            archetypeNames={['FuA', 'DoT']}
            archetypesReady
            {...props}
        />
    );
}

const row = () => document.querySelector('search[aria-label="Filters"]');

describe('CharacterFilterBar', () => {
    it('a named search landmark: the search box first, then element, path, role, and Archetype with rarity as one unit', () => {
        render(<Bar />);
        const search = row();
        expect(search).not.toBeNull();
        const children = [...(search?.children ?? [])];
        expect(children).toHaveLength(5);
        expect(children[0]).toContainElement(screen.getByRole('searchbox', { name: 'Search' }));
        expect(children[1]).toBe(screen.getByRole('group', { name: 'Filter by element' }));
        expect(children[2]).toBe(screen.getByRole('group', { name: 'Filter by path' }));
        expect(children[3]).toBe(screen.getByRole('group', { name: 'Filter by role' }));
        expect(children[4]).toContainElement(screen.getByRole('button', { name: 'Archetype' }));
        expect(children[4]).toContainElement(
            screen.getByRole('group', { name: 'Filter by rarity' }),
        );
        expect(
            within(screen.getByRole('group', { name: 'Filter by rarity' }))
                .getAllByRole('button')
                .map((b) => b.textContent),
        ).toEqual(['5★', '4★']);
    });

    it('a subset: without Archetype, rarity stands alone; given rarities replace the default', () => {
        render(<Bar groups={['path', 'rarity']} rarities={['5', '4', '3']} />);
        const children = [...(row()?.children ?? [])];
        expect(children).toHaveLength(3);
        expect(screen.queryByRole('group', { name: 'Filter by element' })).toBeNull();
        expect(screen.queryByRole('group', { name: 'Filter by role' })).toBeNull();
        expect(screen.queryByRole('button', { name: /^Archetype/ })).toBeNull();
        const rarity = screen.getByRole('group', { name: 'Filter by rarity' });
        expect(rarity.parentElement).toBe(row());
        expect(within(rarity).getAllByRole('button')).toHaveLength(3);
    });

    it('an extra control goes last in the row', () => {
        render(<Bar extra={<button type="button">Owned</button>} />);
        expect(row()?.lastElementChild).toBe(screen.getByRole('button', { name: 'Owned' }));
    });

    it('chips toggle through onToggle; Clear N counts them with the search and clears all', async () => {
        const user = userEvent.setup();
        const spy = vi.fn();
        render(<Bar onQuerySpy={spy} searchLabel="Search characters" />);
        await user.click(screen.getByRole('button', { name: 'Fire' }));
        await user.click(screen.getByRole('button', { name: 'DPS' }));
        const fire = screen.getByRole('button', { name: 'Fire' });
        expect(fire).toHaveAttribute('aria-pressed', 'true');
        const field = screen.getByRole('searchbox', { name: 'Search characters' });
        await user.type(field, ' ka');
        expect(spy).toHaveBeenLastCalledWith(' ka');
        // The field keeps what was typed, the leading space included.
        expect(field).toHaveValue(' ka');
        await user.click(screen.getByRole('button', { name: 'Clear 3 filters' }));
        expect(field).toHaveValue('');
        expect(fire).toHaveAttribute('aria-pressed', 'false');
        expect(screen.queryByRole('button', { name: /^Clear/ })).toBeNull();
    });

    it('a narrow phone inset is a stable attribute on the row', () => {
        const { rerender } = render(<Bar />);
        expect(row()).not.toHaveAttribute('data-narrow-phone-inset');
        rerender(<Bar narrowPhoneInset />);
        expect(row()).toHaveAttribute('data-narrow-phone-inset');
    });
});

describe('filterGroupsShown', () => {
    it('every group by default; only the listed ones otherwise', () => {
        expect(filterGroupsShown(undefined)).toEqual({
            el: true,
            path: true,
            role: true,
            arch: true,
            rarity: true,
        });
        const some: CharacterFilterGroup[] = ['rarity', 'path'];
        expect(filterGroupsShown(some)).toEqual({
            el: false,
            path: true,
            role: false,
            arch: false,
            rarity: true,
        });
    });
});
