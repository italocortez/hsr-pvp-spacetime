import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EidolonStepper } from './EidolonStepper';

/* T-S14.5b3: the shared eidolon stepper: named per character, shown but not offered at E0 and E6, the value read out. */

describe('EidolonStepper', () => {
    it('steps by one, names its buttons for the character, and keeps the ends focusable', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        const { rerender } = render(<EidolonStepper name="Kafka" value={0} onChange={onChange} />);
        const lower = screen.getByRole('button', { name: 'Lower Kafka’s eidolon' });
        const raise = screen.getByRole('button', { name: 'Raise Kafka’s eidolon' });
        expect(screen.getByRole('group', { name: 'Kafka eidolon' })).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('E0');
        expect(lower).toHaveAttribute('aria-disabled', 'true');
        await user.click(lower);
        expect(onChange).not.toHaveBeenCalled();
        await user.click(raise);
        expect(onChange).toHaveBeenLastCalledWith(1);

        rerender(<EidolonStepper name="Kafka" value={6} onChange={onChange} />);
        expect(raise).toHaveAttribute('aria-disabled', 'true');
        raise.focus();
        await user.keyboard('{Enter}');
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(raise).toHaveFocus();
        await user.click(lower);
        expect(onChange).toHaveBeenLastCalledWith(5);
    });
});
