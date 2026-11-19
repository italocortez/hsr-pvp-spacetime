import type {
    Achievement,
    HsrCharacter,
    MyMmrRatingRow,
    MyPlayerStatRow,
    MyRosterAccountRow,
    PlayerCardRow,
    Season,
} from '@bindings/types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { avatarCharacterQuery } from '@/stdb/avatarCharacter';
import { setConnectionStatus } from '@/stdb/connectionStatus';
import { LAYER0_QUERIES } from '@/stdb/layer0';
import { isReferenceSetRequested } from '@/stdb/referenceSet';
import { achievementByIdQuery } from '@/stdb/usePlayerCardDetails';
import { MockTable, profileRow } from '@/test/mockConnection';
import { signInConnection } from '@/test/mockSignIn';
import { renderWithConnection } from '@/test/renderWithConnection';
import { MY_CARDS_QUERY } from './profileModel';

/*
 * T-S14.5e: the profile home's Best Ally and Nemesis on the shared player card: the compact card from
 * `view_my_player_cards`, the peek it opens, and the peek's own two one-row subscriptions (the portrait, the title),
 * taken only while it is open and dropped when it closes. The home's subscriptions are unchanged and the reference set
 * is never started. No network.
 */

beforeEach(() => {
    setConnectionStatus({ state: 'connected' });
});

function character(name: string, displayName: string): HsrCharacter {
    return {
        name,
        displayName,
        imageUrl: `https://example.ufs.sh/f/${name}`,
    } as unknown as HsrCharacter;
}

const ALLY: PlayerCardRow = {
    relation: 'BestAlly',
    userId: 41,
    displayName: 'Amaru',
    username: 'amaru',
    avatarCharacterName: 'robin',
    displayedAchievementId: 5,
    activeAccountRating: 685,
    accountCount: 2,
    matches: 12,
    wins: 8,
    losses: 4,
};

function setup() {
    const conn = signInConnection();
    const tables = {
        viewMyMmrRatings: new MockTable<MyMmrRatingRow>(),
        viewMyPlayerStats: new MockTable<MyPlayerStatRow>(),
        viewMyRoster: new MockTable<MyRosterAccountRow>(),
        viewMyPlayerCards: new MockTable<PlayerCardRow>(),
        season: new MockTable<Season>(),
        achievement: new MockTable<Achievement>(),
    };
    Object.assign(conn.db, tables);
    conn.db.viewMyProfile.seed(
        profileRow({ id: 7, displayName: 'Kafka', username: 'kafka', hasDiscordLinked: true }),
    );
    conn.db.hsrCharacter.seed(character('kafka', 'Kafka'), character('robin', 'Robin'));
    tables.achievement.seed({ id: 5, name: 'Bracket Breaker' } as unknown as Achievement);
    tables.viewMyPlayerCards.seed(ALLY);
    const rendered = renderWithConnection('/profile', conn);
    act(() => conn.apply(LAYER0_QUERIES.profile));
    return { conn, tables, ...rendered };
}

describe('/profile home: Best Ally and Nemesis', () => {
    it('the compact card shows the name and the shared matches; no card yet says so', async () => {
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CARDS_QUERY));
        act(() => conn.applyAll());
        const ally = await screen.findByRole('button', { name: /Best Ally/ });
        expect(ally).toHaveTextContent('Amaru');
        expect(ally).toHaveTextContent('12 matches together · 8 wins');
        expect(ally).toHaveAttribute('aria-haspopup', 'dialog');
        expect(screen.getByText('Not enough shared matches yet')).toBeInTheDocument();
    });

    it('the peek subscribes the portrait and title rows only while open; never the reference set', async () => {
        const user = userEvent.setup();
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CARDS_QUERY));
        act(() => conn.applyAll());
        expect(conn.liveQueries()).not.toContain(avatarCharacterQuery('robin'));
        expect(conn.liveQueries()).not.toContain(achievementByIdQuery(5));

        await user.click(await screen.findByRole('button', { name: /Best Ally/ }));
        const dialog = screen.getByRole('dialog', { name: 'Amaru' });
        await waitFor(() => expect(conn.liveQueries()).toContain(avatarCharacterQuery('robin')));
        expect(conn.liveQueries()).toContain(achievementByIdQuery(5));
        act(() => {
            conn.apply(avatarCharacterQuery('robin'));
            conn.apply(achievementByIdQuery(5));
        });
        expect(await within(dialog).findByText('Bracket Breaker')).toBeInTheDocument();
        expect(within(dialog).getByText('685')).toBeInTheDocument();
        expect(
            within(dialog).getByText('12 matches together · 8 wins · 4 losses'),
        ).toBeInTheDocument();
        expect(within(dialog).getByRole('img', { name: 'Amaru’s avatar' })).toHaveAttribute(
            'src',
            'https://example.ufs.sh/f/robin',
        );

        await user.click(within(dialog).getByRole('button', { name: 'Close player card' }));
        await waitFor(() =>
            expect(conn.liveQueries()).not.toContain(avatarCharacterQuery('robin')),
        );
        expect(conn.liveQueries()).not.toContain(achievementByIdQuery(5));
        expect(isReferenceSetRequested()).toBe(false);
    });

    // T-S14.5e fix (review L2, test gap 7): another person becoming the Best Ally closes the open peek.
    it('a new Best Ally while the peek is open closes it instead of swapping the person inside', async () => {
        const user = userEvent.setup();
        const { conn, tables } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CARDS_QUERY));
        act(() => conn.applyAll());
        await user.click(await screen.findByRole('button', { name: /Best Ally/ }));
        expect(screen.getByRole('dialog', { name: 'Amaru' })).toBeInTheDocument();
        act(() =>
            tables.viewMyPlayerCards.update(ALLY, {
                ...ALLY,
                userId: 42,
                displayName: 'Bronya',
                username: 'bronya',
            }),
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(await screen.findByRole('button', { name: /Best Ally/ })).toHaveTextContent(
            'Bronya',
        );
    });
});
