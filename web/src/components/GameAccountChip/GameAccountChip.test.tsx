import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { GameAccountAddChip, GameAccountChip } from './GameAccountChip';

/* T-S14.5b2: the shared game account chip (a choice card on a radio) and the "New account" chip. */

describe('GameAccountChip', () => {
    it('is a radio named by its text: name, Active, region and UID, rating, owned count', async () => {
        const user = userEvent.setup();
        const onA = vi.fn();
        const onB = vi.fn();
        render(
            <fieldset>
                <legend>Accounts</legend>
                <GameAccountChip
                    group="g"
                    label="Main"
                    uid="700124588"
                    region="TW_HK_MO"
                    rating={1204}
                    isActive
                    ownedCount={1}
                    checked
                    onSelect={onA}
                />
                <GameAccountChip
                    group="g"
                    label="Alt"
                    uid="810337921"
                    region="Asia"
                    rating={0}
                    isActive={false}
                    checked={false}
                    onSelect={onB}
                />
            </fieldset>,
        );
        const main = screen.getByRole('radio', { name: /Main/ });
        expect(main).toBeChecked();
        const label = main.closest('label') as HTMLElement;
        expect(label).toHaveTextContent('Active');
        expect(label).toHaveTextContent('TW / HK / MO · 700124588');
        expect(label).toHaveTextContent('Rating 1,204');
        expect(label).toHaveTextContent('1 character');
        const alt = screen.getByRole('radio', { name: /Alt/ });
        expect(alt.closest('label')).not.toHaveTextContent('Active');
        expect(alt.closest('label')).not.toHaveTextContent('character');
        await user.click(screen.getByText('Alt'));
        expect(onB).toHaveBeenCalledTimes(1);
    });

    // T-S14.5w (A233 item 6): a locked account's chip says so in its name; the padlock is decoration.
    it('locked: "Locked" in the radio’s name, the chip still a choice', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();
        render(
            <fieldset>
                <legend>Accounts</legend>
                <GameAccountChip
                    group="g"
                    label="Main"
                    uid="700124588"
                    region="Europe"
                    rating={12}
                    isActive
                    locked
                    checked={false}
                    onSelect={onSelect}
                />
            </fieldset>,
        );
        const main = screen.getByRole('radio', { name: /Main Locked/ });
        expect(main.closest('label')).toHaveAttribute('data-locked');
        await user.click(screen.getByText('Main'));
        expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it('GameAccountAddChip: a dialog button; disabled keeps focus and its reason and does nothing', async () => {
        const user = userEvent.setup();
        const onClick = vi.fn();
        const { rerender } = render(
            <GameAccountAddChip onClick={onClick} disabled describedBy="why">
                New account
            </GameAccountAddChip>,
        );
        const button = screen.getByRole('button', { name: 'New account' });
        expect(button).toHaveAttribute('aria-haspopup', 'dialog');
        expect(button).toHaveAttribute('aria-disabled', 'true');
        expect(button).toHaveAttribute('aria-describedby', 'why');
        await user.click(button);
        expect(onClick).not.toHaveBeenCalled();
        rerender(<GameAccountAddChip onClick={onClick}>New account</GameAccountAddChip>);
        await user.click(screen.getByRole('button', { name: 'New account' }));
        expect(onClick).toHaveBeenCalledTimes(1);
    });
});
