import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChartCard } from './ChartCard';

/* T-S14.5d1: the chart card is a region named by its title, with its subtitle, action and chart. */

describe('ChartCard', () => {
    it('is a section named by its heading, holding the action and the chart', () => {
        render(
            <ChartCard
                title="Top characters"
                subtitle="Matches played"
                action={<button type="button">Top 8</button>}
            >
                <p>chart</p>
            </ChartCard>,
        );
        const region = screen.getByRole('region', { name: 'Top characters' });
        expect(
            screen.getByRole('heading', { level: 3, name: 'Top characters' }),
        ).toBeInTheDocument();
        expect(region).toHaveTextContent('Matches played');
        expect(region).toContainElement(screen.getByRole('button', { name: 'Top 8' }));
        expect(region).toContainElement(screen.getByText('chart'));
    });

    it('takes another heading level', () => {
        render(
            <ChartCard title="Rating" level={2}>
                <p>chart</p>
            </ChartCard>,
        );
        expect(screen.getByRole('heading', { level: 2, name: 'Rating' })).toBeInTheDocument();
    });
});
