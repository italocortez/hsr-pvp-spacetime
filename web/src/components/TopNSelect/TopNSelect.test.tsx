import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TopNSelect } from './TopNSelect';

/* T-S14.5d2: the "Top N" select. */

describe('TopNSelect', () => {
    it('offers "Top n" and "All", shows the value and reports numbers or "all"', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(
            <TopNSelect
                label="Top characters to show"
                value={8}
                options={[5, 8]}
                onChange={onChange}
            />,
        );
        const select = screen.getByRole('combobox', { name: 'Top characters to show' });
        expect(select).toHaveValue('8');
        expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
            'Top 5',
            'Top 8',
            'All',
        ]);
        await user.selectOptions(select, 'All');
        expect(onChange).toHaveBeenLastCalledWith('all');
        await user.selectOptions(select, 'Top 5');
        expect(onChange).toHaveBeenLastCalledWith(5);
    });
});
