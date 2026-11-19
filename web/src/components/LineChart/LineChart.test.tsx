import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { LineChart, type LinePoint, type LineSeries } from './LineChart';

/*
 * T-S14.5d1: the shared line chart through what a reader meets: the hidden table carries every value, the plot is one
 * slider whose arrow keys walk the points with the tooltip (P5 option a), Escape hides the tooltip, the empty text,
 * gaps and a single point.
 */

const SERIES: LineSeries[] = [
    { key: 'global', label: 'Global', color: 'var(--g)', emphasis: true, fill: true },
    { key: 'moc', label: 'MoC', color: 'var(--m)', dash: true },
];

const POINTS: LinePoint[] = [
    { key: 'a', label: '1', values: { global: 1000, moc: 1000 } },
    { key: 'b', label: '2', values: { global: 1012, moc: 1024 } },
    { key: 'c', label: '3', values: { global: 1006, moc: null } },
];

function draw(props: Partial<Parameters<typeof LineChart>[0]> = {}) {
    return render(
        <LineChart
            label="Rating history"
            xTitle="Match"
            series={SERIES}
            points={POINTS}
            empty="No ranked matches yet."
            {...props}
        />,
    );
}

/** The tooltip is hidden from assistive technology; found by its title text. */
const tooltipTitle = (text: string) => screen.queryByText(text, { selector: 'span' });

describe('LineChart', () => {
    it('the hidden table holds every value, a gap as a dash', () => {
        draw();
        const table = screen.getByRole('table', { name: 'Rating history' });
        const headers = within(table)
            .getAllByRole('columnheader')
            .map((h) => h.textContent);
        expect(headers).toEqual(['Match', 'Global', 'MoC']);
        const rows = within(table).getAllByRole('row').slice(1);
        expect(rows.map((r) => r.textContent)).toEqual(['11,0001,000', '21,0121,024', '31,006—']);
        expect(within(table).getByRole('rowheader', { name: '2' })).toBeInTheDocument();
    });

    it('the plot is one slider named by the chart; focus reads the newest point', async () => {
        const user = userEvent.setup();
        draw();
        await user.tab();
        const slider = screen.getByRole('slider', { name: 'Rating history' });
        expect(slider).toHaveFocus();
        expect(slider).toHaveAttribute('aria-valuenow', '3');
        expect(slider).toHaveAttribute('aria-valuetext', 'Match 3: Global 1,006');
        expect(tooltipTitle('Match 3')).toBeInTheDocument();
    });

    it('arrow keys, Home and End walk the points, and the tooltip follows', async () => {
        const user = userEvent.setup();
        draw();
        await user.tab();
        const slider = screen.getByRole('slider');
        await user.keyboard('{ArrowLeft}');
        expect(slider).toHaveAttribute('aria-valuetext', 'Match 2: Global 1,012, MoC 1,024');
        expect(tooltipTitle('Match 2')).toBeInTheDocument();
        await user.keyboard('{Home}');
        expect(slider).toHaveAttribute('aria-valuenow', '1');
        await user.keyboard('{ArrowLeft}');
        expect(slider).toHaveAttribute('aria-valuenow', '1');
        await user.keyboard('{End}');
        expect(slider).toHaveAttribute('aria-valuenow', '3');
        await user.keyboard('{ArrowRight}');
        expect(slider).toHaveAttribute('aria-valuenow', '3');
    });

    it('Escape hides the tooltip; the next key shows it again', async () => {
        const user = userEvent.setup();
        draw();
        await user.tab();
        expect(tooltipTitle('Match 3')).toBeInTheDocument();
        await user.keyboard('{Escape}');
        expect(tooltipTitle('Match 3')).not.toBeInTheDocument();
        await user.keyboard('{ArrowLeft}');
        expect(tooltipTitle('Match 2')).toBeInTheDocument();
    });

    it('leaving the plot with focus hides the tooltip', async () => {
        const user = userEvent.setup();
        draw();
        await user.tab();
        fireEvent.blur(screen.getByRole('slider'));
        expect(tooltipTitle('Match 3')).not.toBeInTheDocument();
    });

    it('a custom tooltip title names the point in the slider and the table', async () => {
        const user = userEvent.setup();
        draw({ tipTitle: (p) => (p.key === 'a' ? 'Start' : `Match ${p.label}`) });
        await user.tab();
        await user.keyboard('{Home}');
        expect(screen.getByRole('slider')).toHaveAttribute(
            'aria-valuetext',
            'Start: Global 1,000, MoC 1,000',
        );
        expect(screen.getByRole('rowheader', { name: 'Start' })).toBeInTheDocument();
    });

    it('without the keyboard option the plot is not a stop; the table stays', async () => {
        const user = userEvent.setup();
        draw({ keyboard: false });
        expect(screen.queryByRole('slider')).not.toBeInTheDocument();
        await user.tab();
        expect(document.body).toHaveFocus();
        expect(screen.getByRole('table')).toBeInTheDocument();
    });

    it('no point: the empty text, no slider and no table', () => {
        draw({ points: [] });
        expect(screen.getByText('No ranked matches yet.')).toBeInTheDocument();
        expect(screen.queryByRole('slider')).not.toBeInTheDocument();
        expect(screen.queryByRole('table')).not.toBeInTheDocument();
    });

    it('one point still reads and draws', () => {
        draw({ points: POINTS.slice(0, 1) });
        const slider = screen.getByRole('slider');
        expect(slider).toHaveAttribute('aria-valuemax', '1');
        expect(screen.getAllByRole('row')).toHaveLength(2);
    });

    it('the drawing is hidden from assistive technology', () => {
        const { container } = draw();
        expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
        expect(screen.getByText('Global', { selector: 'li' }).closest('ul')).toHaveAttribute(
            'aria-hidden',
            'true',
        );
    });
});
