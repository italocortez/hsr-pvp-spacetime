import type { AccountRatingConfig } from '@bindings/types';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AccountRatingInfo } from './AccountRatingInfo';

/* T-S14.5b1: the shared account rating explanation. */

const open = () =>
    fireEvent.click(screen.getByRole('button', { name: 'How is Account Rating calculated?' }));

describe('AccountRatingInfo', () => {
    it('explains the two factors with their weights, and that an E0 character can lower the rating (A231 item 12)', () => {
        const config = { verticalWeight: 0.4, horizontalWeight: 0.6 } as AccountRatingConfig;
        render(<AccountRatingInfo config={config} />);
        open();
        const panel = screen.getByRole('tooltip');
        expect(panel).toHaveTextContent('Account Rating');
        expect(panel).toHaveTextContent('Investment depth (40%)');
        expect(panel).toHaveTextContent('Roster breadth (60%)');
        expect(panel).toHaveTextContent(
            'Because it is an average, adding a character at E0 can lower the rating slightly.',
        );
        expect(panel).toHaveTextContent('1000 is the practical ceiling');
    });

    it('leaves the weights out without the settings', () => {
        render(<AccountRatingInfo config={undefined} />);
        open();
        const panel = screen.getByRole('tooltip');
        expect(panel).toHaveTextContent('Investment depth —');
        expect(panel).not.toHaveTextContent('%');
    });

    it('passes the trigger class through', () => {
        render(<AccountRatingInfo config={undefined} className="mine" />);
        expect(
            screen.getByRole('button', { name: 'How is Account Rating calculated?' }),
        ).toHaveClass('mine');
    });
});
