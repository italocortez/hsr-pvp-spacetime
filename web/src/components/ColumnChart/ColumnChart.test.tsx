import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { signed } from '@/lib/chartTicks';
import { ColumnChart, type ColumnItem } from './ColumnChart';

/*
 * T-S14.5d1: the shared signed column chart: one named button per column (the sign is in the name), one Tab stop with
 * arrow keys, the tooltip on focus with Escape, signed ticks around 0, the empty text.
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
