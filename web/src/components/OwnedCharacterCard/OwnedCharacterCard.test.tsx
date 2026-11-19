import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { type OwnedCardCharacter, OwnedCharacterCard } from './OwnedCharacterCard';

/* T-S14.5b3: the shared owned-character card: its button's words and name per state, the stepper only while owned. */

const KAFKA: OwnedCardCharacter = {
    name: 'kafka',
    displayName: 'Kafka',
    rarity: 5,
    element: 'lightning',
    path: 'nihility',
    imageUrl: 'https://example.ufs.sh/f/kafka',
};

function card(look: 'row' | 'tile', eidolon: number | undefined) {
    const onToggle = vi.fn();
    const onEidolon = vi.fn();
    const props = { character: KAFKA, eidolon, onToggle, onEidolon, look };
    return { props, onToggle, onEidolon };
}

describe('OwnedCharacterCard', () => {
    it.each(['row', 'tile'] as const)('look %s: Add when not owned', async (look) => {
        const user = userEvent.setup();
        const { props, onToggle } = card(look, undefined);
        render(<OwnedCharacterCard {...props} />);
        const add = screen.getByRole('button', { name: 'Add Kafka' });
        expect(add).toHaveTextContent('Add');
        expect(screen.queryByRole('group', { name: 'Kafka eidolon' })).toBeNull();
        expect(screen.getByText('5')).toBeInTheDocument();
        await user.click(add);
        expect(onToggle).toHaveBeenCalledWith('kafka');
    });

    it.each(['row', 'tile'] as const)('look %s: Owned, with the stepper', async (look) => {
        const user = userEvent.setup();
        const { props, onEidolon } = card(look, 2);
        render(<OwnedCharacterCard {...props} />);
        const owned = screen.getByRole('button', { name: 'Owned Kafka, remove' });
        expect(owned).toHaveTextContent('Owned');
        await user.click(screen.getByRole('button', { name: 'Raise Kafka’s eidolon' }));
        expect(onEidolon).toHaveBeenCalledWith('kafka', 3);
    });
});
