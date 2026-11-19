import type {
    HsrCharacter,
    MyMmrRatingRow,
    MyPlayerStatRow,
    MyRosterAccountRow,
    PlayerCardRow,
    Season,
    UsernameTakenRow,
} from '@bindings/types';
import { createBrowserHistory, createRouter } from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { SenderError } from 'spacetimedb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { setAuthSnapshot } from '@/auth/authStore';
import { signOut } from '@/auth/signOut';
import { LEAVE_SAVE_WAIT_MS } from '@/components/InlineEditField/useSaveBeforeLeaving';
import { router as appRouter } from '@/router';
import { ConnectionScope } from '@/stdb/ConnectionScope';
import { setConnectionStatus } from '@/stdb/connectionStatus';
import { LAYER0_QUERIES } from '@/stdb/layer0';
import { isReferenceSetRequested, REFERENCE_QUERIES } from '@/stdb/referenceSet';
import type { ProfileReducersLike } from '@/stdb/types';
import { NotConnectedError } from '@/stdb/useReducerCall';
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

/*
 * As `renderWithConnection`, but on the browser history (jsdom's `window.history`): the memory history runs no
 * blocker on back and forward, the browser one does on `popstate` (T-S14.5a2-fix2). The caller destroys the history.
 */
function renderWithBrowserHistory(path: string, conn: ReturnType<typeof signInConnection>) {
    setAuthSnapshot({ ready: false });
    window.history.replaceState(null, '', path);
    const router = createRouter({
        ...appRouter.options,
        history: createBrowserHistory(),
        context: { auth: { ready: false } },
    });
    const rendered = render(
        <StrictMode>
            <ConnectionScope connection={conn}>
                <App router={router} />
            </ConnectionScope>
        </StrictMode>,
    );
    return { router, ...rendered };
}

function setup(
    path = '/profile',
    over: Parameters<typeof profileRow>[0] = {},
    renderer: (
        path: string,
        conn: ReturnType<typeof signInConnection>,
    ) => Pick<ReturnType<typeof renderWithConnection>, 'router'> = renderWithConnection,
) {
    const conn = signInConnection();
    const tables = {
        viewMyMmrRatings: new MockTable<MyMmrRatingRow>(),
        viewMyPlayerStats: new MockTable<MyPlayerStatRow>(),
        viewMyRoster: new MockTable<MyRosterAccountRow>(),
        viewMyPlayerCards: new MockTable<PlayerCardRow>(),
        viewUsernameTaken: new MockTable<UsernameTakenRow>(),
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
    const rendered = renderer(path, conn);
    act(() => conn.apply(LAYER0_QUERIES.profile));
    return { conn, reducers, tables, ...rendered };
}

const h1 = () => screen.getByRole('heading', { level: 1 });

/**
 * T-S14.5b3 second fix pass (second review M2): after a navigation the viewer made, the route announcer moves focus
 * to the page's `h1` once the title has settled (some 32 ms or more later). A field opened before that loses focus
 * mid-typing; wait for the move first. `title`: the new page's document title, which the announcer reads out.
 */
async function pageAnnounced(title: string) {
    await waitFor(() => {
        expect(document.querySelector('[data-route-announcer]')?.textContent).toBe(title);
        expect(document.activeElement).toBe(h1());
    });
}

describe('/profile home', () => {
    // S14.5a2 (A231 item 4): the small "Profile" label above the name is gone, so the case no longer looks for it.
    it('shows the name as h1, the username, and subscribes views and filtered rows only', async () => {
        const { conn } = setup();
        expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Kafka');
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
        // S14.5a2 (A231 item 5): the lookup is `view_username_taken`; one row means taken.
        tables.viewUsernameTaken.seed({ username: 'acheron', taken: true });
        act(() => conn.apply(usernameLookupQuery('acheron')));
        // S14.5a-fix (S5): the note is also in the field's status region, so it shows twice in the tree.
        expect(
            (await screen.findAllByText('Username "acheron" is already taken.')).length,
        ).toBeGreaterThan(0);
        expect(field).toHaveAttribute('aria-invalid', 'true');
        await user.keyboard('{Enter}');
        expect(reducers.updateUsername).not.toHaveBeenCalled();
    });

    // S14.5a2 (A231 item 3): leaving the field within the page now saves the username as it does the display name
    // (was S2: leaving never sent a username). A switch of window or tab still sends nothing (InlineEditField tests).
    it('leaving the field saves a valid username; typed letters become lowercase', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit username' }));
        const field = screen.getByRole('textbox', { name: 'Username' });
        await user.clear(field);
        await user.type(field, 'Kafka.V2');
        expect(field).toHaveValue('kafka.v2');
        await user.click(h1());
        expect(reducers.updateUsername).toHaveBeenCalledWith({ newUsername: 'kafka.v2' });
    });

    it('S14.5a2: leaving with a name the rule refuses sends nothing; the field stays open with the rule', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit username' }));
        const field = screen.getByRole('textbox', { name: 'Username' });
        await user.clear(field);
        await user.type(field, 'a');
        await user.tab();
        expect(reducers.updateUsername).not.toHaveBeenCalled();
        expect(screen.getByRole('textbox', { name: 'Username' })).toHaveValue('a');
        expect(
            screen.getAllByText('Username must be at least 2 characters').length,
        ).toBeGreaterThan(0);
    });

    it('no lookup for the own name or a name the rule refuses; the lookup ends with editing', async () => {
        const user = userEvent.setup();
        const { conn } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit username' }));
        const field = screen.getByRole('textbox', { name: 'Username' });
        await user.type(field, '!');
        await user.clear(field);
        await user.type(field, 'kafka');
        await act(async () => new Promise((r) => setTimeout(r, 700)));
        expect(conn.liveQueries().some((q) => q.includes('view_username_taken'))).toBe(false);
        await user.clear(field);
        await user.type(field, 'acheron');
        await waitFor(() => expect(conn.liveQueries()).toContain(usernameLookupQuery('acheron')));
        await user.keyboard('{Escape}');
        await waitFor(() =>
            expect(conn.liveQueries()).not.toContain(usernameLookupQuery('acheron')),
        );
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

/* T-S14.5a2: the user's rulings on the home view (A231 items 2 to 6, 9). */
describe('S14.5a2 rulings', () => {
    it('item 2: the display name’s once-per-hour refusal is shown as the module sends it', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        reducers.updateDisplayName.mockRejectedValueOnce(
            new SenderError('You can change your display name once per hour. Try again later.'),
        );
        await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
        await user.type(screen.getByRole('textbox', { name: 'Display name' }), 'x{Enter}');
        expect(
            (
                await screen.findAllByText(
                    'You can change your display name once per hour. Try again later.',
                )
            ).length,
        ).toBeGreaterThan(0);
        expect(screen.getByRole('textbox', { name: 'Display name' })).toBeInTheDocument();
    });

    it('item 3: a click elsewhere saves the display name; unchanged text never calls the reducer', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
        await user.click(screen.getByText('kafka'));
        expect(reducers.updateDisplayName).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Edit display name' }));
        await user.type(screen.getByRole('textbox', { name: 'Display name' }), ' II');
        await user.click(screen.getByText('kafka'));
        expect(reducers.updateDisplayName).toHaveBeenCalledWith({ newDisplayName: 'Kafka II' });
    });

    it('item 4: the label is "Username"; the rule is in the info popover, not under the box', async () => {
        const user = userEvent.setup();
        setup();
        expect(await screen.findByText('Username')).toBeInTheDocument();
        expect(screen.queryByText(/IPC Battleground UID/i)).toBeNull();
        expect(screen.queryByText(/One change per hour/)).toBeNull();
        await user.click(screen.getByRole('button', { name: 'About usernames' }));
        expect(
            await screen.findByText(
                'Lowercase letters, digits, _ and . (2 to 32). One change per hour.',
            ),
        ).toBeInTheDocument();
    });

    it('item 4: a guest’s info popover says to link Discord', async () => {
        const user = userEvent.setup();
        setup('/profile', { isGuest: true, hasDiscordLinked: false, username: 'guest_0a1b2c3d' });
        await user.click(await screen.findByRole('button', { name: 'About your username' }));
        expect(await screen.findByText('Link Discord to choose a username.')).toBeInTheDocument();
    });

    it('item 5: the lookup failing (view not published yet) falls back to the check on Save', async () => {
        const user = userEvent.setup();
        const { conn } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit username' }));
        const field = screen.getByRole('textbox', { name: 'Username' });
        await user.clear(field);
        await user.type(field, 'acheron');
        await waitFor(() => expect(conn.liveQueries()).toContain(usernameLookupQuery('acheron')));
        act(() => {
            conn.live()
                .find((s) => s.query === usernameLookupQuery('acheron'))
                ?.fail('no such view');
        });
        expect(
            (await screen.findAllByText('Availability is checked when you save.')).length,
        ).toBeGreaterThan(0);
        expect(field).toHaveAttribute('aria-invalid', 'false');
    });

    it('item 6: the ratings note has no "Active season."', async () => {
        setup();
        expect(
            await screen.findByText('A mode you have not played counts at the starting rating.'),
        ).toBeInTheDocument();
        expect(screen.queryByText(/Active season\./)).toBeNull();
    });

    it('item 9: the avatar row is subscribed once, shared by the bar’s chip and the header', async () => {
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_STATS_QUERY));
        act(() => conn.applyAll());
        expect(conn.liveQueries().filter((q) => q === avatarQuery('kafka'))).toHaveLength(1);
        const chip = screen.getByRole('button', { name: 'Kafka' });
        await waitFor(() =>
            expect(chip.querySelector('img')).toHaveAttribute(
                'src',
                'https://example.ufs.sh/f/kafka',
            ),
        );
        const avatar = screen.getByRole('button', { name: 'Change your avatar character' });
        expect(avatar.querySelector('img')).toHaveAttribute(
            'src',
            'https://example.ufs.sh/f/kafka',
        );
    });
});

describe('frame failures (S14.5a-fix, S4)', () => {
    it('the stats bar shows dashes until the season is known, then the season’s totals', async () => {
        const { conn, tables } = setup();
        tables.season.seed({ id: 2, isActive: true } as Season);
        tables.viewMyPlayerStats.seed(
            { seasonId: 0, matchesPlayed: 9, wins: 9, matchesSpectated: 9 } as MyPlayerStatRow,
            { seasonId: 2, matchesPlayed: 4, wins: 1, matchesSpectated: 0 } as MyPlayerStatRow,
        );
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_STATS_QUERY));
        act(() => conn.apply(MY_STATS_QUERY));
        const bar = (await screen.findByText('Matches Played')).closest('dl') as HTMLElement;
        expect(within(bar).queryByText('9')).toBeNull();
        expect(within(bar).getAllByText('—')).toHaveLength(3);
        act(() => conn.apply(ACTIVE_SEASON_QUERY));
        expect(await within(bar).findByText('4')).toBeInTheDocument();
    });

    it('the season failing: the stats and MMR say so; the account card and header still work', async () => {
        const { conn, tables } = setup();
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
        await waitFor(() => expect(conn.liveQueries()).toContain(ACTIVE_SEASON_QUERY));
        act(() => {
            conn.live()
                .find((s) => s.query === ACTIVE_SEASON_QUERY)
                ?.fail('boom');
            conn.applyAll();
        });
        expect(
            await screen.findByText(
                'This season’s stats could not be loaded. Reload the page to try again.',
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByText('Could not be loaded. Reload the page to try again.'),
        ).toBeInTheDocument();
        expect(screen.getByText('Main')).toBeInTheDocument();
        expect(h1()).toHaveTextContent('Kafka');
    });

    it('the roster view failing: the account card says so instead of “…”', async () => {
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_ROSTER_QUERY));
        act(() => {
            conn.live()
                .find((s) => s.query === MY_ROSTER_QUERY)
                ?.fail('boom');
            conn.applyAll();
        });
        const card = screen.getByRole('region', { name: 'Active Account' });
        expect(
            await within(card).findByText('Could not be loaded. Reload the page to try again.'),
        ).toBeInTheDocument();
    });
});

describe('header (S14.5a-fix)', () => {
    it('M6: a portrait that fails to load falls back to the initial', async () => {
        const { conn } = setup();
        act(() => conn.applyAll());
        const avatar = await screen.findByRole('button', { name: 'Change your avatar character' });
        const img = await waitFor(() => {
            const found = avatar.querySelector('img');
            expect(found).not.toBeNull();
            return found as HTMLImageElement;
        });
        fireEvent.error(img);
        expect(avatar.querySelector('img')).toBeNull();
        expect(within(avatar).getByText('K')).toBeInTheDocument();
    });

    it('M2: the page keeps an h1 while the display name is a field', async () => {
        const user = userEvent.setup();
        setup();
        await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
        expect(screen.getByRole('textbox', { name: 'Display name' })).toBeInTheDocument();
        expect(h1()).toHaveTextContent('Kafka');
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

    it('S6: the reference set failing shows the sentence and Try again subscribes it again', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const user = userEvent.setup();
        const { conn } = setup();
        await user.click(
            await screen.findByRole('button', { name: 'Change your avatar character' }),
        );
        const dialog = await screen.findByRole('dialog', { name: /Choose your/ });
        act(() => {
            conn.live()
                .find((s) => s.query === REFERENCE_QUERIES[0])
                ?.fail('boom');
        });
        expect(
            await within(dialog).findByText('The characters could not be loaded.'),
        ).toBeInTheDocument();
        const before = conn.subscriptions.length;
        await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
        expect(conn.subscriptions.length).toBeGreaterThan(before);
        expect(within(dialog).queryByText('The characters could not be loaded.')).toBeNull();
        expect(within(dialog).getByRole('searchbox')).toHaveFocus();
        vi.mocked(console.error).mockRestore();
    });

    it('pressing the current tile closes without a call', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        await user.click(
            await screen.findByRole('button', { name: 'Change your avatar character' }),
        );
        act(() => conn.applyAll());
        const dialog = await screen.findByRole('dialog', { name: /Choose your/ });
        await user.click(within(dialog).getByRole('button', { name: 'Kafka' }));
        expect(reducers.updateAvatar).not.toHaveBeenCalled();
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

    it('not connected: "Nothing was changed"; the text names cost sets and the freed username (M10)', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        reducers.deleteMyAccount.mockRejectedValueOnce(new NotConnectedError());
        await user.click(await screen.findByRole('button', { name: /Delete Account/ }));
        const dialog = await screen.findByRole('dialog', { name: 'Delete this account?' });
        expect(within(dialog).getByText(/unpublished custom cost sets/)).toBeInTheDocument();
        expect(within(dialog).getByText(/Your username becomes free/)).toBeInTheDocument();
        await user.type(
            within(dialog).getByRole('textbox', { name: 'Type delete to confirm' }),
            'delete',
        );
        await user.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));
        expect(
            await within(dialog).findByText('Not connected to the server. Nothing was changed.'),
        ).toBeInTheDocument();
        expect(signOut).not.toHaveBeenCalled();
    });
});

/* T-S14.5a2-fix (review A2: S3, S5, M4, M6 and the test gaps of item 2). */
describe('S14.5a2-fix', () => {
    it('the other name’s pencil saves the first name and opens the second, focused', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
        await user.type(screen.getByRole('textbox', { name: 'Display name' }), ' II');
        await user.click(screen.getByRole('button', { name: 'Edit username' }));
        expect(reducers.updateDisplayName).toHaveBeenCalledWith({ newDisplayName: 'Kafka II' });
        expect(screen.getByRole('textbox', { name: 'Username' })).toHaveFocus();
    });

    it('the username’s hourly refusal on leaving stays in the field', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        reducers.updateUsername.mockRejectedValueOnce(
            new SenderError('You can change your username once per hour. Try again later.'),
        );
        await user.click(await screen.findByRole('button', { name: 'Edit username' }));
        const field = screen.getByRole('textbox', { name: 'Username' });
        await user.clear(field);
        await user.type(field, 'kafka.v2');
        await user.click(h1());
        expect(
            (
                await screen.findAllByText(
                    'You can change your username once per hour. Try again later.',
                )
            ).length,
        ).toBeGreaterThan(0);
        expect(screen.getByRole('textbox', { name: 'Username' })).toHaveValue('kafka.v2');
        expect(screen.getByRole('button', { name: 'Cancel editing' })).toBeInTheDocument();
    });

    it('S3: opening the username’s info icon while editing neither saves nor closes the field', async () => {
        const user = userEvent.setup();
        const { reducers } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit username' }));
        const field = screen.getByRole('textbox', { name: 'Username' });
        await user.clear(field);
        await user.type(field, 'kafka.v2');
        await user.click(screen.getByRole('button', { name: 'About usernames' }));
        expect(reducers.updateUsername).not.toHaveBeenCalled();
        expect(screen.getByRole('textbox', { name: 'Username' })).toHaveValue('kafka.v2');
    });

    it('M4: the display name’s field says the once-per-hour limit while open', async () => {
        const user = userEvent.setup();
        setup();
        expect(
            await screen.findByRole('button', { name: 'Edit display name' }),
        ).toBeInTheDocument();
        expect(screen.queryByText('One change per hour.')).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Edit display name' }));
        expect(screen.getByText('One change per hour.')).toBeInTheDocument();
    });

    it('S5: a link click whose save the module refuses stays on the page with the refusal; a second click leaves', async () => {
        const user = userEvent.setup();
        const { reducers, router } = setup();
        reducers.updateDisplayName.mockRejectedValueOnce(
            new SenderError('You can change your display name once per hour. Try again later.'),
        );
        await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
        await user.type(screen.getByRole('textbox', { name: 'Display name' }), ' II');
        await user.click(screen.getByRole('link', { name: /Roster Management/ }));
        expect(
            (
                await screen.findAllByText(
                    'You can change your display name once per hour. Try again later.',
                )
            ).length,
        ).toBeGreaterThan(0);
        expect(router.state.location.pathname).toBe('/profile');
        await user.click(screen.getByRole('link', { name: /Roster Management/ }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile/roster'));
        expect(reducers.updateDisplayName).toHaveBeenCalledTimes(1);
    });

    it('S5: a navigation without a blur (back button, shortcut) saves an open draft first', async () => {
        const user = userEvent.setup();
        const { reducers, router } = setup();
        await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
        await user.type(screen.getByRole('textbox', { name: 'Display name' }), ' II');
        act(() => {
            void router.navigate({ to: '/profile/roster' });
        });
        await waitFor(() =>
            expect(reducers.updateDisplayName).toHaveBeenCalledWith({
                newDisplayName: 'Kafka II',
            }),
        );
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile/roster'));
    });

    it('M6: a failed avatar row query ends the portrait card’s loading state', async () => {
        const { conn } = setup('/profile', { avatarCharacterName: 'acheron' });
        const card = (await screen.findByText('Equipped')).closest('figure') as HTMLElement;
        expect(within(card).getByText('…')).toBeInTheDocument();
        await waitFor(() => expect(conn.liveQueries()).toContain(avatarQuery('acheron')));
        act(() => {
            conn.live()
                .find((s) => s.query === avatarQuery('acheron'))
                ?.fail('no such row');
        });
        expect(await within(card).findByText('No avatar')).toBeInTheDocument();
    });
});

/* T-S14.5a2-fix2 (review `review-a2-fix.md`: S1, S2 and the page-level gaps of M7). */
describe('S14.5a2-fix2: leaving the page', () => {
    it('no draft open: a link leaves at once and calls nothing; an unchanged open field neither', async () => {
        const user = userEvent.setup();
        const { reducers, router } = setup();
        await user.click(await screen.findByRole('link', { name: /Roster Management/ }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile/roster'));
        // Changed by the second fix pass (M2): the field is opened after the announcer's focus move.
        await pageAnnounced('Roster — Profile — IPC Battlegrounds');
        await user.click(screen.getByRole('button', { name: 'Edit display name' }));
        await user.click(screen.getByRole('link', { name: 'Back to profile' }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
        expect(reducers.updateDisplayName).not.toHaveBeenCalled();
        expect(reducers.updateUsername).not.toHaveBeenCalled();
    });

    it('S1: after a refusal on Enter, the first link click leaves and the draft is not sent again', async () => {
        const user = userEvent.setup();
        const { reducers, router } = setup();
        reducers.updateDisplayName.mockRejectedValueOnce(
            new SenderError('You can change your display name once per hour. Try again later.'),
        );
        await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
        await user.type(screen.getByRole('textbox', { name: 'Display name' }), ' II{Enter}');
        expect(
            (
                await screen.findAllByText(
                    'You can change your display name once per hour. Try again later.',
                )
            ).length,
        ).toBeGreaterThan(0);
        await user.click(screen.getByRole('link', { name: /Roster Management/ }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile/roster'));
        expect(reducers.updateDisplayName).toHaveBeenCalledTimes(1);
    });

    it(
        'S2: a save that never answers holds the navigation at most LEAVE_SAVE_WAIT_MS',
        async () => {
            const user = userEvent.setup();
            const { reducers, router } = setup();
            reducers.updateDisplayName.mockImplementationOnce(() => new Promise(() => {}));
            await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
            await user.type(screen.getByRole('textbox', { name: 'Display name' }), ' II');
            const started = performance.now();
            act(() => {
                void router.navigate({ to: '/profile/roster' });
            });
            await waitFor(() => expect(reducers.updateDisplayName).toHaveBeenCalledTimes(1));
            expect(router.state.location.pathname).toBe('/profile');
            await waitFor(() => expect(router.state.location.pathname).toBe('/profile/roster'), {
                timeout: LEAVE_SAVE_WAIT_MS + 2000,
            });
            expect(performance.now() - started).toBeGreaterThanOrEqual(LEAVE_SAVE_WAIT_MS - 50);
        },
        LEAVE_SAVE_WAIT_MS + 5000,
    );

    it('back and forward (browser history): an open draft saves first; a refusal keeps the page once', async () => {
        const user = userEvent.setup();
        const { reducers, router } = setup('/profile', {}, renderWithBrowserHistory);
        try {
            await user.click(await screen.findByRole('link', { name: /Roster Management/ }));
            await waitFor(() => expect(window.location.pathname).toBe('/profile/roster'));
            // Changed by the second fix pass (M2): the field is opened after the announcer's focus move.
            await pageAnnounced('Roster — Profile — IPC Battlegrounds');
            // Back with a draft open: saved, then the page goes.
            await user.click(screen.getByRole('button', { name: 'Edit display name' }));
            await user.type(screen.getByRole('textbox', { name: 'Display name' }), ' II');
            act(() => router.history.back());
            await waitFor(() =>
                expect(reducers.updateDisplayName).toHaveBeenCalledWith({
                    newDisplayName: 'Kafka II',
                }),
            );
            await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
            await pageAnnounced('Profile — IPC Battlegrounds');
            // Forward with a draft the module refuses: the page stays with the refusal; forward again leaves.
            reducers.updateDisplayName.mockRejectedValueOnce(
                new SenderError('You can change your display name once per hour. Try again later.'),
            );
            await user.click(screen.getByRole('button', { name: 'Edit display name' }));
            await user.type(screen.getByRole('textbox', { name: 'Display name' }), ' III');
            act(() => router.history.forward());
            expect(
                (
                    await screen.findAllByText(
                        'You can change your display name once per hour. Try again later.',
                    )
                ).length,
            ).toBeGreaterThan(0);
            await waitFor(() => expect(window.location.pathname).toBe('/profile'));
            expect(router.state.location.pathname).toBe('/profile');
            act(() => router.history.forward());
            await waitFor(() => expect(router.state.location.pathname).toBe('/profile/roster'));
            expect(reducers.updateDisplayName).toHaveBeenCalledTimes(2);
        } finally {
            router.history.destroy();
            window.history.replaceState(null, '', '/');
        }
    });
});

describe('sub-views', () => {
    it.each([
        ['/profile/achievements', 'Profile · Titles', 'Titles — Profile — IPC Battlegrounds'],
        ['/profile/roster', 'Profile · HSR Accounts', 'Roster — Profile — IPC Battlegrounds'],
        // S14.5d2: `/profile/stats` left this list: the stats view replaced its stub, subscribes
        // `view_my_player_stats` and starts the reference set (A226 R1); its cases are in StatsView.test.tsx.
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
