import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { type BarItem, BarList } from './BarList';

/*
 * T-S14.5d1: the shared bar list: one button per item named by its sentence, one Tab stop with arrow keys inside
 * (research risk 5), the tooltip on focus with Escape, the diverging form keeps the sign in the names, the empty text.
 * Fix pass (review-d1): whole-count steps, a diverging 0, a non-symmetric diverging range, non-finite values, a press
 * outside, the scroll flag, the loading box. The scroll case (a key move that scrolls the box keeps its tooltip) needs
 * layout: checked in a browser, not here.
 */

const item = (key: string, value: number, description = `${key}: ${value}`): BarItem => ({
    key,
    name: key,
    value,
    valueText: String(value),
    description,
});

const ITEMS = [item('Firefly', 88), item('Kafka', 72), item('Acheron', 72), item('Robin', 0)];

const tooltipTitle = (text: string) =>
    screen.queryByText(text, { selector: 'span[class*="title"]' });

describe('BarList', () => {
    it('one named button per item, in order, inside a named list', () => {
        render(<BarList label="Top characters" items={ITEMS} empty="None" />);
        const list = screen.getByRole('list', { name: 'Top characters' });
        expect(
            within(list)
                .getAllByRole('button')
                .map((b) => b.getAttribute('aria-label')),
        ).toEqual(['Firefly: 88', 'Kafka: 72', 'Acheron: 72', 'Robin: 0']);
    });

    it('the list is one Tab stop; arrows, Home and End move inside it', async () => {
        const user = userEvent.setup();
        render(<BarList label="Top" items={ITEMS} empty="None" />);
        await user.tab();
        expect(screen.getByRole('button', { name: 'Firefly: 88' })).toHaveFocus();
        await user.keyboard('{ArrowDown}');
        expect(screen.getByRole('button', { name: 'Kafka: 72' })).toHaveFocus();
        await user.keyboard('{End}');
        expect(screen.getByRole('button', { name: 'Robin: 0' })).toHaveFocus();
        await user.keyboard('{ArrowDown}');
        expect(screen.getByRole('button', { name: 'Robin: 0' })).toHaveFocus();
        await user.keyboard('{Home}{ArrowUp}');
        expect(screen.getByRole('button', { name: 'Firefly: 88' })).toHaveFocus();
        // Tab leaves the list (and a second Tab stop never existed).
        await user.tab();
        expect(document.body).toHaveFocus();
        const stops = screen.getAllByRole('button').filter((b) => b.tabIndex === 0);
        expect(stops).toHaveLength(1);
    });

    it('Tab returns to the row last focused', async () => {
        const user = userEvent.setup();
        render(<BarList label="Top" items={ITEMS} empty="None" />);
        await user.tab();
        await user.keyboard('{ArrowDown}{ArrowDown}');
        await user.tab();
        await user.tab({ shift: true });
        expect(screen.getByRole('button', { name: 'Acheron: 72' })).toHaveFocus();
    });

    it('focus shows the tooltip; Escape hides it', async () => {
        const user = userEvent.setup();
        render(
            <BarList
                label="Top"
                items={[
                    {
                        ...item('Firefly', 88),
                        tip: { title: 'Firefly', footer: '88 matches · 64% win' },
                    },
                ]}
                empty="None"
            />,
        );
        await user.tab();
        expect(screen.getByText('88 matches · 64% win')).toBeInTheDocument();
        expect(tooltipTitle('Firefly')?.closest('[aria-hidden="true"]')).not.toBeNull();
        await user.keyboard('{Escape}');
        expect(screen.queryByText('88 matches · 64% win')).not.toBeInTheDocument();
    });

    it('diverging rows keep their sign in their names and the drawing stays hidden', () => {
        render(
            <BarList
                label="Matchups"
                diverging
                items={[
                    item('Gallagher', 21, 'Against Gallagher: 71% win rate'),
                    item('Acheron', -12, 'Against Acheron: 38% win rate'),
                    item('Robin', 0, 'Against Robin: 50% win rate'),
                ]}
                empty="None"
                formatTick={(v) => `${50 + v}%`}
            />,
        );
        expect(
            screen.getByRole('button', { name: 'Against Acheron: 38% win rate' }),
        ).toBeInTheDocument();
        expect(screen.getByText('25%').closest('[aria-hidden="true"]')).not.toBeNull();
        expect(screen.getByText('75%')).toBeInTheDocument();
    });

    it('whole counts never get a step under 1', () => {
        render(<BarList label="Top" items={[item('Firefly', 2), item('Kafka', 1)]} empty="None" />);
        expect(screen.getByText('2', { selector: 'span[class*="tick"]' })).toBeInTheDocument();
        expect(screen.queryByText('0.5')).not.toBeInTheDocument();
        expect(screen.queryByText('1.5')).not.toBeInTheDocument();
    });

    it('a diverging 0 draws the neutral tick, no bar', () => {
        const { container } = render(
            <BarList
                label="Matchups"
                diverging
                items={[item('Robin', 0), item('Kafka', 10)]}
                empty="None"
            />,
        );
        expect(container.querySelectorAll('[class*="zero"]')).toHaveLength(1);
        expect(container.querySelectorAll('[class*="bar"][data-sign]')).toHaveLength(1);
    });

    it('a diverging range that is not symmetric puts the centre line at 0 and sizes both sides from it', () => {
        const { container } = render(
            <BarList
                label="Matchups"
                diverging
                range={{ min: -25, max: 75, step: 25, ticks: [-25, 0, 25, 50, 75] }}
                items={[item('Gallagher', 50), item('Acheron', -25)]}
                empty="None"
            />,
        );
        const root = container.firstElementChild as HTMLElement;
        expect(root.style.getPropertyValue('--zero')).toBe('25');
        const shares = [...container.querySelectorAll<HTMLElement>('[data-bar][data-sign]')].map(
            (b) => b.style.getPropertyValue('--share'),
        );
        // 50 of a 100-wide scale is half the track; -25 fills the whole left side (a quarter).
        expect(shares).toEqual(['0.5', '0.25']);
    });

    it('a value that is not a finite number draws as 0', () => {
        const { container } = render(
            <BarList
                label="Top"
                items={[item('Firefly', 4), item('Kafka', Number.NaN)]}
                empty="None"
            />,
        );
        const bars = container.querySelectorAll<HTMLElement>('[data-bar]');
        expect(bars).toHaveLength(1);
        expect(bars[0]?.style.getPropertyValue('--share')).not.toContain('NaN');
    });

    it('a press outside the chart closes the tooltip', async () => {
        const user = userEvent.setup();
        render(
            <>
                <BarList label="Top" items={ITEMS} empty="None" />
                <button type="button">Elsewhere</button>
            </>,
        );
        await user.click(screen.getByRole('button', { name: 'Firefly: 88' }));
        expect(tooltipTitle('Firefly')).toBeInTheDocument();
        await user.pointer({ keys: '[MouseLeft]', target: screen.getByText('Elsewhere') });
        expect(tooltipTitle('Firefly')).not.toBeInTheDocument();
    });

    it('rows beyond maxVisibleRows scroll in a box; fewer rows do not', () => {
        const { container, rerender } = render(
            <BarList label="Top" items={ITEMS} empty="None" maxVisibleRows={3} />,
        );
        expect(container.querySelector('[data-scrolls]')).not.toBeNull();
        rerender(<BarList label="Top" items={ITEMS} empty="None" maxVisibleRows={4} />);
        expect(container.querySelector('[data-scrolls]')).toBeNull();
    });

    it('loading: the placeholder box with the loading text, busy, no list', () => {
        const { container } = render(
            <BarList label="Top" items={ITEMS} empty="None" loading maxVisibleRows={8} />,
        );
        expect(screen.getByText('Loading…')).toBeInTheDocument();
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
        const root = container.firstElementChild as HTMLElement;
        expect(root).toHaveAttribute('aria-busy', 'true');
        expect(root.style.getPropertyValue('--placeholder-rows')).toBe('8');
    });

    it('no item: the empty text and no list', () => {
        render(<BarList label="Top" items={[]} empty="No matches for these filters." />);
        expect(screen.getByText('No matches for these filters.')).toBeInTheDocument();
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
    });
});
