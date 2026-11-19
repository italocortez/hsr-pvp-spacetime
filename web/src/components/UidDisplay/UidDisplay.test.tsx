import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { UidDisplay } from './UidDisplay';

/* T-S14.5b2: the shared read-only UID with its copy button. */

describe('UidDisplay', () => {
    it('shows the UID and region, copies the UID and says so in its status line', async () => {
        const user = userEvent.setup();
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText },
            configurable: true,
        });
        render(<UidDisplay uid="700124588" region="Europe" />);
        expect(screen.getByText('700124588')).toBeInTheDocument();
        expect(screen.getByText('· Europe')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Copy UID' }));
        expect(writeText).toHaveBeenCalledWith('700124588');
        expect(await screen.findByRole('status')).toHaveTextContent('UID copied');
    });

    it('a refused clipboard is shown and said as a failure', async () => {
        const user = userEvent.setup();
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) },
            configurable: true,
        });
        render(<UidDisplay uid="810337921" texts={{ failed: 'No copy' }} />);
        await user.click(screen.getByRole('button', { name: 'Copy UID' }));
        expect(await screen.findByRole('status')).toHaveTextContent('No copy');
        expect(screen.queryByText(/·/)).toBeNull();
    });
});
