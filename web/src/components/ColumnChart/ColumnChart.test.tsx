import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { signed } from '@/lib/chartTicks';
import { ColumnChart, type ColumnItem } from './ColumnChart';

/*
 * T-S14.5d1: the shared signed column chart: one named button per column (the sign is in the name), one Tab stop with
 * arrow keys, the tooltip on focus with Escape, signed ticks around 0, the empty text. Fix pass (review-d1): only
 * zeros, only positives, a given range, non-finite values, the loading frame.
 */

const col = (n: number, value: number): ColumnItem => ({
    key: `m${n}`,
    value,
    description: `Match ${n}: ${signed(value)} MMR`,
    tip: { title: `Match ${n}`, footer: `${signed(value)} MMR` },
});

const COLUMNS = [col(1, 14), col(2, -7), col(3, 0), col(4, 22)];

describe('ColumnChart', () => {
    it('names each column with its signed change, oldest first', () => {
        render(
            <ColumnChart label="Recent form" columns={COLUMNS} empty="None" formatTick={signed} />,
        );
        const list = screen.getByRole('list', { name: 'Recent form' });
        expect(
            within(list)
                .getAllByRole('button')
                .map((b) => b.getAttribute('aria-label')),
        ).toEqual(['Match 1: +14 MMR', 'Match 2: −7 MMR', 'Match 3: 0 MMR', 'Match 4: +22 MMR']);
    });

    it('a negative value makes the axis symmetric around 0', () => {
        render(
            <ColumnChart label="Recent form" columns={COLUMNS} empty="None" formatTick={signed} />,
        );
        expect(screen.getByText('+40')).toBeInTheDocument();
        expect(screen.getByText('−40')).toBeInTheDocument();
        expect(screen.getByText('0', { selector: 'span' })).toBeInTheDocument();
    });

    it('one Tab stop; Left and Right move between columns; focus shows the tooltip, Escape hides it', async () => {
        const user = userEvent.setup();
        render(<ColumnChart label="Recent form" columns={COLUMNS} empty="None" />);
        await user.tab();
        expect(screen.getByRole('button', { name: 'Match 1: +14 MMR' })).toHaveFocus();
        expect(screen.getByText('Match 1')).toBeInTheDocument();
        await user.keyboard('{ArrowRight}');
        expect(screen.getByRole('button', { name: 'Match 2: −7 MMR' })).toHaveFocus();
        expect(screen.getByText('−7 MMR')).toBeInTheDocument();
        await user.keyboard('{End}');
        expect(screen.getByRole('button', { name: 'Match 4: +22 MMR' })).toHaveFocus();
        await user.keyboard('{Escape}');
        expect(screen.queryByText('Match 4')).not.toBeInTheDocument();
        await user.keyboard('{ArrowLeft}');
        expect(screen.getByRole('button', { name: 'Match 3: 0 MMR' })).toHaveFocus();
        expect(screen.getAllByRole('button').filter((b) => b.tabIndex === 0)).toHaveLength(1);
    });

    it('only zeros: the baseline in the middle and neutral ticks', () => {
        const { container } = render(
            <ColumnChart
                label="Recent form"
                columns={[col(1, 0), col(2, 0)]}
                empty="None"
                formatTick={signed}
            />,
        );
        expect(screen.getByText('+1')).toBeInTheDocument();
        expect(screen.getByText('−1')).toBeInTheDocument();
        expect(container.querySelectorAll('[data-sign="zero"]')).toHaveLength(2);
    });

    it('only positives: plain columns from 0, whole steps', () => {
        const { container } = render(
            <ColumnChart label="Wins" columns={[col(1, 3), col(2, 1)]} empty="None" />,
        );
        expect(screen.queryByText('−3')).not.toBeInTheDocument();
        const ticks = [...container.querySelectorAll('[class*="yTick"]')].map((t) => t.textContent);
        expect(ticks).toEqual(['0', '1', '2', '3']);
        expect(container.querySelectorAll('[data-sign="positive"]')).toHaveLength(2);
    });

    it('a given range sets the axis', () => {
        render(
            <ColumnChart
                label="Recent form"
                columns={COLUMNS}
                empty="None"
                formatTick={signed}
                range={{ min: -50, max: 50, step: 50, ticks: [-50, 0, 50] }}
            />,
        );
        expect(screen.getByText('+50')).toBeInTheDocument();
        expect(screen.queryByText('+40')).not.toBeInTheDocument();
    });

    it('a value that is not a finite number draws as 0, never NaN in a style', () => {
        const { container } = render(
            <ColumnChart
                label="Recent form"
                columns={[col(1, 5), { ...col(2, 0), value: Number.NaN }]}
                empty="None"
            />,
        );
        for (const bar of container.querySelectorAll<HTMLElement>('[data-sign]')) {
            expect(bar.getAttribute('style')).not.toContain('NaN');
        }
        expect(container.querySelectorAll('[data-sign="zero"]')).toHaveLength(1);
    });

    it('loading keeps the frame with the loading text; no list', () => {
        const { container } = render(
            <ColumnChart label="Recent form" columns={COLUMNS} empty="None" loading />,
        );
        expect(screen.getByText('Loading…')).toBeInTheDocument();
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
        expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
    });

    it('no column: the empty text and no list', () => {
        render(
            <ColumnChart
                label="Recent form"
                columns={[]}
                empty="No ranked matches this season yet."
            />,
        );
        expect(screen.getByText('No ranked matches this season yet.')).toBeInTheDocument();
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
    });
});
