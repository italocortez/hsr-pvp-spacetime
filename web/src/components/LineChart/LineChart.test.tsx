import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CHART_MOTION_WINDOW_MS } from '@/lib/useChartMotion';
import { LineChart, type LinePoint, type LineSeries } from './LineChart';

/*
 * T-S14.5d1: the shared line chart through what a reader meets: the hidden table carries every value, the plot is one
 * slider whose arrow keys walk the points with the tooltip (P5 option a), Escape hides the tooltip, the empty text,
 * gaps and a single point. Fix pass (review-d1): the pointer path (nearest point, side flip, mouse leave, touch
 * cancel, Escape until leave), Page Up and Down, the loading frame, whole-number ticks, a given range, non-finite
 * values, end labels and the x label sets.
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

    it('PageUp and PageDown jump a tenth of the points', async () => {
        const user = userEvent.setup();
        const many: LinePoint[] = Array.from({ length: 40 }, (_, i) => ({
            key: `p${i}`,
            label: String(i + 1),
            values: { global: 1000 + i },
        }));
        draw({ points: many });
        await user.tab();
        const slider = screen.getByRole('slider');
        await user.keyboard('{PageDown}');
        expect(slider).toHaveAttribute('aria-valuenow', '36');
        await user.keyboard('{PageUp}{PageUp}');
        expect(slider).toHaveAttribute('aria-valuenow', '40');
    });

    it('loading keeps the frame: the loading text, busy, no slider and no table', () => {
        const { container } = draw({ loading: true });
        expect(screen.getByText('Loading…')).toBeInTheDocument();
        expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
        expect(screen.queryByRole('slider')).not.toBeInTheDocument();
        expect(screen.queryByRole('table')).not.toBeInTheDocument();
        expect(screen.queryByText('No ranked matches yet.')).not.toBeInTheDocument();
    });

    it('whole-number data never gets a fractional grid line', () => {
        draw({
            series: [SERIES[0] as LineSeries],
            points: [
                { key: 'a', label: '1', values: { global: 1000 } },
                { key: 'b', label: '2', values: { global: 1002 } },
            ],
        });
        const ticks = screen
            .getAllByText(/^1,00\d/, { selector: 'span' })
            .map((t) => t.textContent);
        expect(ticks.some((t) => t?.includes('.'))).toBe(false);
        expect(ticks).toContain('1,001');
    });

    it('a given range sets the grid', () => {
        draw({ range: { min: 900, max: 1100, step: 100, ticks: [900, 1000, 1100] } });
        expect(screen.getByText('900', { selector: 'span' })).toBeInTheDocument();
        expect(screen.getByText('1,100', { selector: 'span' })).toBeInTheDocument();
    });

    it('a non-finite value is a gap, in the table and in the slider sentence', async () => {
        const user = userEvent.setup();
        draw({
            points: [
                { key: 'a', label: '1', values: { global: 1000, moc: Number.NaN } },
                { key: 'b', label: '2', values: { global: Number.POSITIVE_INFINITY, moc: 1010 } },
            ],
        });
        const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
        expect(rows.map((r) => r.textContent)).toEqual(['11,000—', '2—1,010']);
        await user.tab();
        expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', 'Match 2: MoC 1,010');
    });

    it('end labels name the lines that reach the last point only', () => {
        const { container } = draw();
        const labels = [...container.querySelectorAll('[class*="endLabel"]')].map(
            (l) => l.textContent,
        );
        // MoC has no value at the last point: no end label for it.
        expect(labels).toEqual(['Global 1,006']);
    });

    it('the wide and the narrow x label sets are both drawn, marked for CSS; the last is marked', () => {
        const many: LinePoint[] = Array.from({ length: 31 }, (_, i) => ({
            key: `p${i}`,
            label: String(i),
            values: { global: 1000 + i },
        }));
        const { container } = draw({ points: many, xLabels: 8, xLabelsNarrow: 5 });
        const ticks = [...container.querySelectorAll('[class*="xTick"]')];
        const wide = ticks.filter((t) => t.hasAttribute('data-wide')).map((t) => t.textContent);
        const narrow = ticks.filter((t) => t.hasAttribute('data-narrow')).map((t) => t.textContent);
        expect(wide.length).toBeLessThanOrEqual(8);
        expect(narrow.length).toBeLessThanOrEqual(5);
        expect(wide.at(-1)).toBe('30');
        expect(narrow.at(-1)).toBe('30');
        expect(ticks.filter((t) => t.hasAttribute('data-last')).map((t) => t.textContent)).toEqual([
            '30',
        ]);
    });

    describe('pointer path', () => {
        /** The plot 200px wide at the page's left edge: the three points sit at 0, 100 and 200px. */
        function plot() {
            const slider = screen.getByRole('slider');
            vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(
                DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 100 }),
            );
            return slider;
        }
        const move = (el: Element, clientX: number) =>
            fireEvent.pointerMove(el, { clientX, clientY: 50, pointerType: 'mouse' });
        const placementOf = (title: string) =>
            tooltipTitle(title)?.closest('[data-placement]')?.getAttribute('data-placement');

        it('a move picks the nearest point and draws its tooltip and crosshair', () => {
            const { container } = draw();
            const slider = plot();
            move(slider, 40);
            expect(tooltipTitle('Match 1')).toBeInTheDocument();
            move(slider, 60);
            expect(tooltipTitle('Match 1')).not.toBeInTheDocument();
            expect(tooltipTitle('Match 2')).toBeInTheDocument();
            expect(slider).toHaveAttribute('aria-valuenow', '2');
            const crosshair = container.querySelector<HTMLElement>('[class*="crosshair"]');
            expect(crosshair?.style.getPropertyValue('--x')).toBe('50');
        });

        it('the tooltip sits right of the crosshair, and left of it past 55%', () => {
            draw();
            const slider = plot();
            move(slider, 100);
            expect(placementOf('Match 2')).toBe('right');
            move(slider, 199);
            expect(placementOf('Match 3')).toBe('left');
        });

        it('the mouse leaving clears the tooltip; a touch leaving does not', () => {
            draw();
            const slider = plot();
            move(slider, 100);
            fireEvent.pointerLeave(slider, { pointerType: 'touch' });
            expect(tooltipTitle('Match 2')).toBeInTheDocument();
            fireEvent.pointerLeave(slider, { pointerType: 'mouse' });
            expect(tooltipTitle('Match 2')).not.toBeInTheDocument();
        });

        it('a touch that turns into a scroll (pointercancel) leaves no tooltip behind', () => {
            draw();
            const slider = plot();
            fireEvent.pointerDown(slider, { clientX: 100, clientY: 50, pointerType: 'touch' });
            expect(tooltipTitle('Match 2')).toBeInTheDocument();
            fireEvent.pointerCancel(slider, { pointerType: 'touch' });
            expect(tooltipTitle('Match 2')).not.toBeInTheDocument();
        });

        it('after Escape, hovering on does not bring the tooltip back; leaving and entering does', async () => {
            const user = userEvent.setup();
            draw();
            const slider = plot();
            move(slider, 100);
            await user.keyboard('{Escape}');
            expect(tooltipTitle('Match 2')).not.toBeInTheDocument();
            move(slider, 101);
            move(slider, 199);
            expect(tooltipTitle('Match 2')).not.toBeInTheDocument();
            expect(tooltipTitle('Match 3')).not.toBeInTheDocument();
            fireEvent.pointerLeave(slider, { pointerType: 'mouse' });
            move(slider, 199);
            expect(tooltipTitle('Match 3')).toBeInTheDocument();
        });

        it('with focus on the plot, the mouse leaving returns the slider to the keys’ point', async () => {
            const user = userEvent.setup();
            draw();
            await user.tab();
            const slider = plot();
            await user.keyboard('{Home}');
            move(slider, 199);
            expect(slider).toHaveAttribute('aria-valuenow', '3');
            fireEvent.pointerLeave(slider, { pointerType: 'mouse' });
            expect(slider).toHaveAttribute('aria-valuenow', '1');
            expect(tooltipTitle('Match 1')).toBeInTheDocument();
            await user.keyboard('{ArrowRight}');
            expect(slider).toHaveAttribute('aria-valuenow', '2');
        });
    });

    it('motion runs once: the flag is set when the data first shows and dropped after the window', () => {
        vi.useFakeTimers();
        try {
            const { container, rerender } = draw({ loading: true });
            const root = container.firstElementChild as HTMLElement;
            // Loading: the window has not started.
            act(() => vi.advanceTimersByTime(CHART_MOTION_WINDOW_MS * 2));
            expect(root).toHaveAttribute('data-motion');
            rerender(
                <LineChart
                    label="Rating history"
                    xTitle="Match"
                    series={SERIES}
                    points={POINTS}
                    empty="No ranked matches yet."
                />,
            );
            expect(root).toHaveAttribute('data-motion');
            act(() => vi.advanceTimersByTime(CHART_MOTION_WINDOW_MS));
            expect(root).not.toHaveAttribute('data-motion');
        } finally {
            vi.useRealTimers();
        }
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
