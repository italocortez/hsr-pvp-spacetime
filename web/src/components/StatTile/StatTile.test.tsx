import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatTile, StatTiles } from './StatTile';

/* T-S14.5d2: the summary tiles. */

describe('StatTiles', () => {
    it('is a named description list; each label names its value and note', () => {
        render(
            <StatTiles label="Win rates this season">
                <StatTile label="Global win rate" value="64%" note="41 wins of 64 matches" accent />
                <StatTile label="AA win rate" value="…" busy />
            </StatTiles>,
        );
        const list = screen.getByLabelText('Win rates this season');
        expect(list.tagName).toBe('DL');
        const term = screen.getByText('Global win rate');
        expect(term.tagName).toBe('DT');
        const [value, note] = [...(term.parentElement?.querySelectorAll('dd') ?? [])];
        expect(value).toHaveTextContent('64%');
        expect(value).toHaveAttribute('data-accent');
        expect(note).toHaveTextContent('41 wins of 64 matches');
        const busy = screen.getByText('…');
        expect(busy).toHaveAttribute('aria-busy', 'true');
        expect(busy.parentElement?.querySelectorAll('dd')).toHaveLength(1);
    });
});
