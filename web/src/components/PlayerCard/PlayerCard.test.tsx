import type { PlayerCardRow } from '@bindings/types';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { PlayerCardButton, PlayerCardDialog } from './PlayerCard';
import {
    NO_DETAILS,
    type PlayerCardDetails,
    type PlayerCardModel,
    playerFromCardRow,
} from './playerCardModel';

/*
 * T-S14.5e: the shared player card: the adapter from `view_my_player_cards`, the compact card opening the peek, the
 * peek's content (heading, handle, title states, the one rating, the account count, the context slot), focus
 * returning to the card, and no link anywhere (A226 R5: there is no full profile).
 */

const PLAYER: PlayerCardModel = {
    userId: 41,
    displayName: 'Amaru',
    username: 'amaru',
    avatarCharacterName: 'robin',
    titleId: 7,
    activeAccountRating: 1685,
    accountCount: 2,
};

function Harness({
    player = PLAYER,
    details = NO_DETAILS,
}: {
    player?: PlayerCardModel;
    details?: PlayerCardDetails;
}) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLButtonElement>(null);
    return (
        <>
            <PlayerCardButton
                player={player}
                label="Best Ally"
                context="12 matches together · 8 wins"
                onOpen={() => setOpen(true)}
                buttonRef={ref}
            />
            <PlayerCardDialog
                open={open}
                onClose={() => setOpen(false)}
                player={player}
                details={details}
                kicker="Best Ally"
                tone="ally"
                context="12 matches together · 8 wins · 4 losses"
                returnFocus={ref}
            />
        </>
    );
}

describe('playerFromCardRow', () => {
    it('keeps the user id (the join key) and the one rating; a title id of 0 is no title', () => {
        const row = {
            relation: 'BestAlly',
            userId: 41,
            displayName: 'Amaru',
            username: 'amaru',
            avatarCharacterName: 'robin',
            displayedAchievementId: 0,
            activeAccountRating: undefined,
            accountCount: 0,
            matches: 3,
            wins: 2,
            losses: 1,
        } as PlayerCardRow;
        expect(playerFromCardRow(row)).toEqual({
            userId: 41,
            displayName: 'Amaru',
            username: 'amaru',
            avatarCharacterName: 'robin',
            titleId: undefined,
            // S14.5e fix (review M3): no rating from this view means no active game account.
            activeAccountRating: 'none',
            accountCount: 0,
        });
    });
});

describe('PlayerCardButton and PlayerCardDialog', () => {
    it('the compact card opens the peek: name as heading, handle, title, rating, accounts, context', async () => {
        const user = userEvent.setup();
        render(
            <Harness
                details={{
                    imageUrl: undefined,
                    titleName: 'Astral Express Regular',
                    titleState: 'ready',
                }}
            />,
        );
        const card = screen.getByRole('button', { name: /Amaru/ });
        expect(card).toHaveAttribute('aria-haspopup', 'dialog');
        expect(card).toHaveTextContent('12 matches together · 8 wins');
        await user.click(card);
        // The relation label above the name is decorative: the dialog is named by the person.
        const dialog = screen.getByRole('dialog', { name: 'Amaru' });
        expect(dialog).toHaveAccessibleDescription('@amaru');
        expect(within(dialog).getByText('Astral Express Regular')).toBeInTheDocument();
        expect(within(dialog).getByText('1,685')).toBeInTheDocument();
        expect(within(dialog).getByText('Active Account Rating')).toBeInTheDocument();
        expect(within(dialog).getByText('2')).toBeInTheDocument();
        expect(
            within(dialog).getByText('12 matches together · 8 wins · 4 losses'),
        ).toBeInTheDocument();
        expect(within(dialog).queryByText(/Global MMR/)).toBeNull();
        expect(within(dialog).queryByRole('link')).toBeNull();
        // The initial stands in for the portrait (no image yet).
        expect(within(dialog).getByText('A')).toBeInTheDocument();
    });

    it('a guest counterpart: no rating, no accounts, no title', async () => {
        const user = userEvent.setup();
        render(
            <Harness
                player={{
                    ...PLAYER,
                    displayName: 'guest_0a1b2c3d',
                    username: 'guest_0a1b2c3d',
                    titleId: undefined,
                    activeAccountRating: 'none',
                    accountCount: 0,
                }}
            />,
        );
        await user.click(screen.getByRole('button', { name: /guest_0a1b2c3d/ }));
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText('No title')).toBeInTheDocument();
        expect(within(dialog).getByText('No active game account')).toBeInTheDocument();
        expect(within(dialog).getByText('0')).toBeInTheDocument();
    });

    // T-S14.5e fix (review M3): what a lobby seat or a leaderboard row may not know or may not show.
    it('no username, a hidden rating, no account count: no handle line, "Hidden here", no accounts stat', async () => {
        const user = userEvent.setup();
        const { username: _u, accountCount: _a, ...rest } = PLAYER;
        render(<Harness player={{ ...rest, activeAccountRating: 'hidden' }} />);
        await user.click(screen.getByRole('button', { name: /Amaru/ }));
        const dialog = screen.getByRole('dialog', { name: 'Amaru' });
        expect(dialog).not.toHaveAttribute('aria-describedby');
        expect(within(dialog).queryByText(/@/)).toBeNull();
        expect(within(dialog).getByText('—')).toBeInTheDocument();
        expect(within(dialog).getByText('Hidden here')).toBeInTheDocument();
        expect(within(dialog).queryByText('No active game account')).toBeNull();
        expect(within(dialog).queryByText('HSR Accounts')).toBeNull();
    });

    it('a rating the view does not carry: "Not available", never "No active game account"', async () => {
        const user = userEvent.setup();
        render(<Harness player={{ ...PLAYER, activeAccountRating: 'unknown' }} />);
        await user.click(screen.getByRole('button', { name: /Amaru/ }));
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText('Not available')).toBeInTheDocument();
        expect(within(dialog).queryByText('No active game account')).toBeNull();
        expect(within(dialog).getByText('HSR Accounts')).toBeInTheDocument();
    });

    // T-S14.5e fix (review M2): the rating explanation inside another player's card does not say "your".
    it('the rating explanation speaks of this player, not the viewer', async () => {
        const user = userEvent.setup();
        render(<Harness />);
        await user.click(screen.getByRole('button', { name: /Amaru/ }));
        const dialog = screen.getByRole('dialog');
        await user.click(
            within(dialog).getByRole('button', { name: 'How is Account Rating calculated?' }),
        );
        const panel = screen.getByRole('tooltip');
        expect(panel).toHaveTextContent('this player’s character collection');
        expect(panel.textContent).not.toMatch(/\byour?\b/i);
    });

    // T-S14.5e fix (review test gap 6): Escape closes the peek and focus returns to the card. jsdom has no modal
    // dialog behaviour, so the platform's Escape is played as it runs: `cancel` (not cancelled), then the close.
    it('Escape closes the peek and returns focus to the card', async () => {
        const user = userEvent.setup();
        render(<Harness />);
        const card = screen.getByRole('button', { name: /Amaru/ });
        await user.click(card);
        const dialog = screen.getByRole('dialog') as HTMLDialogElement;
        act(() => {
            const allowed = fireEvent(dialog, new Event('cancel', { cancelable: true }));
            expect(allowed).toBe(true);
            dialog.removeAttribute('open');
            fireEvent(dialog, new Event('close'));
        });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(card).toHaveFocus();
    });

    it.each([
        ['loading', 'Loading title…'],
        ['failed', 'Title could not be loaded'],
    ] as const)('the title %s', async (titleState, text) => {
        const user = userEvent.setup();
        render(<Harness details={{ imageUrl: undefined, titleName: undefined, titleState }} />);
        await user.click(screen.getByRole('button', { name: /Amaru/ }));
        expect(within(screen.getByRole('dialog')).getByText(text)).toBeInTheDocument();
    });

    it('the portrait shows once its address is known; closing returns focus to the card', async () => {
        const user = userEvent.setup();
        render(
            <Harness
                details={{
                    imageUrl: 'https://example.ufs.sh/f/robin',
                    titleName: undefined,
                    titleState: 'none',
                }}
            />,
        );
        const card = screen.getByRole('button', { name: /Amaru/ });
        await user.click(card);
        expect(screen.getByRole('img', { name: 'Amaru’s avatar' })).toHaveAttribute(
            'src',
            'https://example.ufs.sh/f/robin',
        );
        await user.click(screen.getByRole('button', { name: 'Close player card' }));
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(card).toHaveFocus();
    });
});
