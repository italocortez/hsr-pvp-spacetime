import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { type OwnedCardCharacter, OwnedCharacterCard } from './OwnedCharacterCard';

/*
 * T-S14.5b3: the shared owned-character card: its button's words and name per state, the stepper only while owned.
 * T-S14.5w (A233 item 10): the tile look is gone, so its cases are (the row card only); the locked card is new.
 */

const KAFKA: OwnedCardCharacter = {
    name: 'kafka',
    displayName: 'Kafka',
    rarity: 5,
    element: 'lightning',
    path: 'nihility',
    imageUrl: 'https://example.ufs.sh/f/kafka',
};

function card(eidolon: number | undefined) {
    const onToggle = vi.fn();
    const onEidolon = vi.fn();
    const props = { character: KAFKA, eidolon, onToggle, onEidolon };
    return { props, onToggle, onEidolon };
}

describe('OwnedCharacterCard', () => {
    it('Add when not owned', async () => {
        const user = userEvent.setup();
        const { props, onToggle } = card(undefined);
        render(<OwnedCharacterCard {...props} />);
        const add = screen.getByRole('button', { name: 'Add Kafka' });
        expect(add).toHaveTextContent('Add');
        expect(screen.queryByRole('group', { name: 'Kafka eidolon' })).toBeNull();
        expect(screen.getByText('5')).toBeInTheDocument();
        await user.click(add);
        expect(onToggle).toHaveBeenCalledWith('kafka');
    });

    // T-S14.5b3 fix pass: review test gap 8, lows 5 and 8, S2's mark.
    it('when the stepper goes while it has focus (a rollback), focus moves to the button', async () => {
        const user = userEvent.setup();
        const { props } = card(0);
        const { rerender } = render(<OwnedCharacterCard {...props} />);
        await user.click(screen.getByRole('button', { name: 'Raise Kafka’s eidolon' }));
        expect(screen.getByRole('button', { name: 'Raise Kafka’s eidolon' })).toHaveFocus();
        rerender(<OwnedCharacterCard {...props} eidolon={undefined} />);
        expect(screen.getByRole('button', { name: 'Add Kafka' })).toHaveFocus();
    });

    it('the marks carry their names; the value is not live (the caller reads changes out); a change note shows', () => {
        const { props } = card(2);
        render(<OwnedCharacterCard {...props} changeNote="Added" />);
        expect(screen.getByRole('img', { name: 'Lightning' })).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'Nihility' })).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'off');
        expect(screen.getByText('Added')).toBeInTheDocument();
    });

    it('Owned, with the stepper', async () => {
        const user = userEvent.setup();
        const { props, onEidolon } = card(2);
        render(<OwnedCharacterCard {...props} />);
        const owned = screen.getByRole('button', { name: 'Owned Kafka, remove' });
        expect(owned).toHaveTextContent('Owned');
        await user.click(screen.getByRole('button', { name: 'Raise Kafka’s eidolon' }));
        expect(onEidolon).toHaveBeenCalledWith('kafka', 3);
    });

    // T-S14.5w (A233 item 6): a locked account's card offers nothing and points at the reason.
    it('locked: the button and the stepper stay focusable, do nothing, and are described by the reason', async () => {
        const user = userEvent.setup();
        const { props, onToggle, onEidolon } = card(2);
        render(
            <>
                <p id="why">In lobby K7QX2</p>
                <OwnedCharacterCard {...props} locked lockedBy="why" />
            </>,
        );
        const owned = screen.getByRole('button', { name: 'Owned Kafka, remove' });
        expect(owned).toHaveAttribute('aria-disabled', 'true');
        expect(owned).toHaveAccessibleDescription('In lobby K7QX2');
        await user.click(owned);
        const raise = screen.getByRole('button', { name: 'Raise Kafka’s eidolon' });
        expect(raise).toHaveAttribute('aria-disabled', 'true');
        expect(raise).toHaveAccessibleDescription('In lobby K7QX2');
        await user.click(raise);
        expect(onToggle).not.toHaveBeenCalled();
        expect(onEidolon).not.toHaveBeenCalled();
    });
});
