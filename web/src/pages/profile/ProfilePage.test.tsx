import type {
    HsrCharacter,
    MyMmrRatingRow,
    MyPlayerStatRow,
    MyRosterAccountRow,
    PlayerCardRow,
    Season,
    UserByUsernameRow,
} from '@bindings/types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SenderError } from 'spacetimedb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '@/auth/signOut';
import { setConnectionStatus } from '@/stdb/connectionStatus';
import { LAYER0_QUERIES } from '@/stdb/layer0';
import { isReferenceSetRequested, REFERENCE_QUERIES } from '@/stdb/referenceSet';
import type { ProfileReducersLike } from '@/stdb/types';
import { usernameLookupQuery } from '@/stdb/useUsernameCheck';
import { MockTable, profileRow } from '@/test/mockConnection';
import { signInConnection } from '@/test/mockSignIn';
import { renderWithConnection } from '@/test/renderWithConnection';
import {
    ACTIVE_SEASON_QUERY,
    avatarQuery,
    MY_CARDS_QUERY,
    MY_MMR_QUERY,
    MY_ROSTER_QUERY,
    MY_STATS_QUERY,
} from './profileModel';

vi.mock('@/auth/signOut', () => ({ signOut: vi.fn() }));

/*
 * T-S14.5a: the profile page through the real route tree with the mock connection: the frame and home, their
 * subscriptions (views and filtered public rows only; never the reference set on the home), the display name and
 * username fields, the avatar picker (which starts the reference set), deleting the account, the sub-views. No
 * network.
 */

beforeEach(() => {
    setConnectionStatus({ state: 'connected' });
    vi.mocked(signOut).mockClear();
});

function character(name: string, displayName: string): HsrCharacter {
    return {
        name,
        displayName,
        aliases: [],
        rarity: 5,
        path: { tag: 'Nihility' },
        element: { tag: 'Lightning' },
        role: { tag: 'Dps' },
        imageUrl: `https://example.ufs.sh/f/${name}`,
        versionReleased: 1,
        treatAsVersion: 1,
        posX: 0,
        posY: 0,
        width: 0,
        createdById: 0,
        createdDate: { microsSinceUnixEpoch: 0n },
        lastModifiedById: 0,
        lastModifiedDate: { microsSinceUnixEpoch: 0n },
    } as unknown as HsrCharacter;
}

function setup(path = '/profile', over: Parameters<typeof profileRow>[0] = {}) {
    const conn = signInConnection();
    const tables = {
        viewMyMmrRatings: new MockTable<MyMmrRatingRow>(),
        viewMyPlayerStats: new MockTable<MyPlayerStatRow>(),
        viewMyRoster: new MockTable<MyRosterAccountRow>(),
        viewMyPlayerCards: new MockTable<PlayerCardRow>(),
        viewUserByUsername: new MockTable<UserByUsernameRow>(),
        season: new MockTable<Season>(),
    };
    Object.assign(conn.db, tables);
    const reducers: { [K in keyof ProfileReducersLike]: ReturnType<typeof vi.fn> } = {
        updateDisplayName: vi.fn(async () => {}),
        updateUsername: vi.fn(async () => {}),
        updateAvatar: vi.fn(async () => {}),
        deleteMyAccount: vi.fn(async () => {}),
    };
    Object.assign(conn.reducers, reducers);
    conn.db.viewMyProfile.seed(
        profileRow({
            id: 7,
            displayName: 'Kafka',
            username: 'kafka',
            hasDiscordLinked: true,
            ...over,
        }),
    );
    conn.db.hsrCharacter.seed(character('kafka', 'Kafka'));
    const rendered = renderWithConnection(path, conn);
    act(() => conn.apply(LAYER0_QUERIES.profile));
    return { conn, reducers, tables, ...rendered };
}

const h1 = () => screen.getByRole('heading', { level: 1 });

describe('/profile home', () => {
    it('shows the name as h1, the kicker, the username, and subscribes views and filtered rows only', async () => {
        const { conn } = setup();
        expect(await screen.findByText('Profile')).toBeInTheDocument();
        expect(h1()).toHaveTextContent('Kafka');
        expect(screen.getByText('kafka')).toBeInTheDocument();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_STATS_QUERY));
        const live = conn.liveQueries();
        for (const q of [
            avatarQuery('kafka'),
            ACTIVE_SEASON_QUERY,
            MY_MMR_QUERY,
            MY_ROSTER_QUERY,
            MY_CARDS_QUERY,
        ])
            expect(live).toContain(q);
        for (const q of REFERENCE_QUERIES) expect(live).not.toContain(q);
        expect(live.some((q) => /"user"/i.test(q))).toBe(false);
        expect(isReferenceSetRequested()).toBe(false);
        await waitFor(() => expect(document.title).toBe('Profile — IPC Battlegrounds'));
    });

    it('sums the season’s stats and shows the active account', async () => {
        const { conn, tables } = setup();
        tables.season.seed({ id: 2, isActive: true } as Season);
        tables.viewMyPlayerStats.seed(
            { seasonId: 2, matchesPlayed: 1200, wins: 7, matchesSpectated: 3 } as MyPlayerStatRow,
            { seasonId: 1, matchesPlayed: 50, wins: 50, matchesSpectated: 50 } as MyPlayerStatRow,
        );
        tables.viewMyRoster.seed({
            accountId: 1,
            uid: '712345678',
            region: 'Europe',
            displayLabel: 'Main',
            isActive: true,
            isRosterPublic: false,
            isRatingPublic: false,
            isDuplicateUid: false,
            accountRating: 412,
            characterName: undefined,
            eidolonLevel: undefined,
        });
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_STATS_QUERY));
        act(() => conn.applyAll());
        const bar = await screen.findByText('Matches Played');
        expect(within(bar.closest('dl') as HTMLElement).getByText('1,200')).toBeInTheDocument();
        expect(screen.getByText('Main')).toBeInTheDocument();
        expect(screen.getByText('Europe · 712345678')).toBeInTheDocument();
        expect(screen.getByText('412')).toBeInTheDocument();
    });

    it('the player cards view failing (not published yet) leaves the rest of the page working', async () => {
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CARDS_QUERY));
        act(() => {
            conn.live()
                .find((s) => s.query === MY_CARDS_QUERY)
                ?.fail('no such view');
            conn.applyAll();
        });
        expect(await screen.findAllByText('Not available yet')).toHaveLength(2);
        expect(h1()).toHaveTextContent('Kafka');
    });

    it('a guest: no username field, a Link Discord card, no game account', async () => {
        setup('/profile', { isGuest: true, hasDiscordLinked: false, username: 'guest_0a1b2c3d' });
        expect(await screen.findByText('guest_0a1b2c3d')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Edit username' })).toBeNull();
        expect(screen.getByRole('button', { name: /Link Discord/ })).toHaveAttribute(
            'aria-haspopup',
            'dialog',
        );
        expect(screen.getByText(/Guests cannot add game accounts/)).toBeInTheDocument();
    });
});

describe('display name', () => {
    it('Enter saves through update_display_name; the field closes', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
        const field = screen.getByRole('textbox', { name: 'Display name' });
        await user.clear(field);
        await user.type(field, '  Kafka Prime {Enter}');
        expect(reducers.updateDisplayName).toHaveBeenCalledWith({ newDisplayName: 'Kafka Prime' });
        await waitFor(() =>
            expect(screen.queryByRole('textbox', { name: 'Display name' })).toBeNull(),
        );
        expect(screen.getByRole('button', { name: 'Edit display name' })).toHaveFocus();
    });

    it('an empty name is refused by the rule without a call; Escape puts the old one back', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
        const field = screen.getByRole('textbox', { name: 'Display name' });
        await user.clear(field);
        await user.keyboard('{Enter}');
        expect(reducers.updateDisplayName).not.toHaveBeenCalled();
        expect(screen.getAllByText('Display name cannot be empty').length).toBeGreaterThan(0);
        expect(field).toHaveAttribute('aria-invalid', 'true');
        await user.keyboard('{Escape}');
        expect(h1()).toHaveTextContent('Kafka');
        expect(reducers.updateDisplayName).not.toHaveBeenCalled();
    });

    it('shows the module’s refusal and keeps the field open', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        reducers.updateDisplayName.mockRejectedValueOnce(new SenderError('Maintenance.'));
        await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
        await user.type(screen.getByRole('textbox', { name: 'Display name' }), 'x{Enter}');
        expect((await screen.findAllByText('Maintenance.')).length).toBeGreaterThan(0);
        expect(screen.getByRole('textbox', { name: 'Display name' })).toBeInTheDocument();
    });
});

describe('username (verified)', () => {
    it('the shared rule refuses a bad name on Save, without a call', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit username' }));
        const field = screen.getByRole('textbox', { name: 'Username' });
        await user.clear(field);
        await user.type(field, 'Bad Name{Enter}');
        expect(reducers.updateUsername).not.toHaveBeenCalled();
        expect(
            screen.getAllByText(
                'Username can use only lowercase letters a to z, digits, underscore and period',
            ).length,
        ).toBeGreaterThan(0);
    });

    it('looks the name up after a pause and shows "taken"; Save is blocked', async () => {
        const user = userEvent.setup();
        const { conn, reducers, tables } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit username' }));
        const field = screen.getByRole('textbox', { name: 'Username' });
        await user.clear(field);
        await user.type(field, 'acheron');
        await waitFor(() => expect(conn.liveQueries()).toContain(usernameLookupQuery('acheron')));
        tables.viewUserByUsername.seed({
            userId: 99,
            username: 'acheron',
            displayName: 'Acheron',
            avatarCharacterName: 'acheron',
            displayedAchievementId: undefined,
        });
        act(() => conn.apply(usernameLookupQuery('acheron')));
        expect(await screen.findByText('Username "acheron" is already taken.')).toBeInTheDocument();
        await user.keyboard('{Enter}');
        expect(reducers.updateUsername).not.toHaveBeenCalled();
    });

    it('a free name saves through update_username; the once-per-hour refusal is shown as sent', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        reducers.updateUsername.mockRejectedValueOnce(
            new SenderError('You can change your username once per hour. Try again later.'),
        );
        await user.click(await screen.findByRole('button', { name: 'Edit username' }));
        const field = screen.getByRole('textbox', { name: 'Username' });
        await user.clear(field);
        await user.type(field, 'kafka.v2{Enter}');
        expect(reducers.updateUsername).toHaveBeenCalledWith({ newUsername: 'kafka.v2' });
        expect(
            (
                await screen.findAllByText(
                    'You can change your username once per hour. Try again later.',
                )
            ).length,
        ).toBeGreaterThan(0);
    });
});

describe('avatar picker', () => {
    it('opens on the avatar, starts the reference set, and a pick calls update_avatar', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        await user.click(
            await screen.findByRole('button', { name: 'Change your avatar character' }),
        );
        expect(isReferenceSetRequested()).toBe(true);
        conn.db.hsrCharacter.seed(character('acheron', 'Acheron'));
        act(() => conn.applyAll());
        const dialog = await screen.findByRole('dialog', { name: /Choose your/ });
        expect(within(dialog).getByRole('button', { name: 'Kafka' })).toHaveAttribute(
            'aria-pressed',
            'true',
        );
        await user.click(within(dialog).getByRole('button', { name: 'Acheron' }));
        expect(reducers.updateAvatar).toHaveBeenCalledWith({ characterName: 'acheron' });
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: /Choose your/ })).toBeNull(),
        );
    });
});

describe('delete account', () => {
    it('acts only once "delete" is typed, then signs out to /', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        await user.click(await screen.findByRole('button', { name: /Delete Account/ }));
        const dialog = await screen.findByRole('dialog', { name: 'Delete this account?' });
        expect(
            within(dialog).getByText(/Your rating, stats and match history stay/),
        ).toBeInTheDocument();
        const confirm = within(dialog).getByRole('button', { name: 'Delete permanently' });
        expect(confirm).toHaveAttribute('aria-disabled', 'true');
        await user.click(confirm);
        expect(reducers.deleteMyAccount).not.toHaveBeenCalled();
        await user.type(
            within(dialog).getByRole('textbox', { name: 'Type delete to confirm' }),
            'DELETE',
        );
        expect(confirm).not.toHaveAttribute('aria-disabled');
        await user.click(confirm);
        expect(reducers.deleteMyAccount).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(signOut).toHaveBeenCalledWith({ to: '/' }));
    });

    it('shows the module’s refusal and stays signed in', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        reducers.deleteMyAccount.mockRejectedValueOnce(
            new SenderError('Leave your lobby before deleting your account.'),
        );
        await user.click(await screen.findByRole('button', { name: /Delete Account/ }));
        const dialog = await screen.findByRole('dialog', { name: 'Delete this account?' });
        await user.type(
            within(dialog).getByRole('textbox', { name: 'Type delete to confirm' }),
            'delete',
        );
        await user.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));
        expect(
            await within(dialog).findByText('Leave your lobby before deleting your account.'),
        ).toBeInTheDocument();
        expect(signOut).not.toHaveBeenCalled();
    });
});

describe('sub-views', () => {
    it.each([
        ['/profile/achievements', 'Profile · Titles', 'Titles — Profile — IPC Battlegrounds'],
        ['/profile/roster', 'Profile · HSR Accounts', 'Roster — Profile — IPC Battlegrounds'],
        ['/profile/stats', 'Profile · Analytics', 'Stats — Profile — IPC Battlegrounds'],
        ['/profile/history', 'Profile · History', 'History — Profile — IPC Battlegrounds'],
    ])(
        '%s: the frame, the sub-view bar and its stub; no home subscriptions',
        async (path, kicker, title) => {
            const { conn } = setup(path);
            expect(await screen.findByText(kicker)).toBeInTheDocument();
            expect(h1()).toHaveTextContent('Kafka');
            expect(screen.getByRole('link', { name: 'Back to profile' })).toHaveAttribute(
                'href',
                '/profile',
            );
            await waitFor(() => expect(document.title).toBe(title));
            await waitFor(() => expect(conn.liveQueries()).toContain(MY_MMR_QUERY));
            expect(conn.liveQueries()).not.toContain(MY_STATS_QUERY);
            expect(isReferenceSetRequested()).toBe(false);
        },
    );

    it('the home’s cards lead to the sub-views', async () => {
        const user = userEvent.setup();
        const { router } = setup();
        await user.click(await screen.findByRole('link', { name: /Roster Management/ }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile/roster'));
        await user.click(screen.getByRole('link', { name: 'Back to profile' }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
    });
});
