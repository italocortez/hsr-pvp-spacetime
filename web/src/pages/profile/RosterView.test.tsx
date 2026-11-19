import type { MyLobbyListRow, MyRosterAccountRow, Season } from '@bindings/types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SenderError } from 'spacetimedb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setConnectionStatus } from '@/stdb/connectionStatus';
import { LAYER0_QUERIES } from '@/stdb/layer0';
import { isReferenceSetRequested, REFERENCE_QUERIES } from '@/stdb/referenceSet';
import type { RosterReducersLike } from '@/stdb/types';
import { MockTable, profileRow } from '@/test/mockConnection';
import { signInConnection } from '@/test/mockSignIn';
import { renderWithConnection } from '@/test/renderWithConnection';
import { MY_ROSTER_QUERY } from './profileModel';

/*
 * T-S14.5b2: the roster view's game accounts panel through the real route tree with the mock connection: no
 * subscription of its own (the frame's `view_my_roster` read from the cache, no reference set), the states (guest,
 * no accounts, failed frame subscription, the limit), the chips and the shown account, and each action with its
 * reducer arguments and the module's refusals where they show. No network.
 */

beforeEach(() => {
    setConnectionStatus({ state: 'connected' });
});

type Reducers = { [K in keyof RosterReducersLike]: ReturnType<typeof vi.fn> };

function row(
    account: Partial<MyRosterAccountRow> & { accountId: number; displayLabel: string; uid: string },
    characterName?: string,
    eidolonLevel?: number,
): MyRosterAccountRow {
    return {
        region: 'Europe',
        isActive: false,
        isRosterPublic: false,
        isRatingPublic: false,
        isDuplicateUid: false,
        accountRating: 0,
        ...account,
        characterName,
        eidolonLevel,
    };
}

const MAIN = {
    accountId: 1,
    displayLabel: 'Main',
    uid: '700124588',
    region: 'Europe',
    isActive: true,
    accountRating: 642,
    // Kept but not offered (A226 R5): a rename sends them back as stored.
    isRosterPublic: true,
    isRatingPublic: false,
};
const ALT = {
    accountId: 2,
    displayLabel: 'Alt',
    uid: '810337921',
    region: 'Asia',
    accountRating: 388,
    isDuplicateUid: true,
};

const TWO_ACCOUNTS = [
    row(MAIN, 'kafka', 6),
    row(MAIN, 'firefly', 2),
    row(ALT, 'kafka', 2),
    row(ALT, 'robin', 0),
];

function setup(
    rows: MyRosterAccountRow[] = TWO_ACCOUNTS,
    over: Parameters<typeof profileRow>[0] = {},
) {
    const conn = signInConnection();
    const viewMyRoster = new MockTable<MyRosterAccountRow>();
    Object.assign(conn.db, {
        viewMyRoster,
        season: new MockTable<Season>(),
    });
    const reducers: Reducers = {
        createHsrAccount: vi.fn(async () => {}),
        updateHsrAccount: vi.fn(async () => {}),
        setActiveHsrAccount: vi.fn(async () => {}),
        deleteHsrAccount: vi.fn(async () => {}),
        batchUpsertCharacters: vi.fn(async () => {}),
        batchRemoveCharacters: vi.fn(async () => {}),
        migrateRoster: vi.fn(async () => {}),
    };
    Object.assign(conn.reducers, reducers);
    conn.db.viewMyProfile.seed(
        profileRow({ id: 7, displayName: 'Kafka', hasDiscordLinked: true, ...over }),
    );
    viewMyRoster.seed(...rows);
    const rendered = renderWithConnection('/profile/roster', conn);
    act(() => conn.apply(LAYER0_QUERIES.profile));
    return { conn, reducers, viewMyRoster, ...rendered };
}

/** The frame's roster subscription answers (its rows were seeded before). */
async function rosterApplied(conn: ReturnType<typeof setup>['conn']) {
    await waitFor(() => expect(conn.liveQueries()).toContain(MY_ROSTER_QUERY));
    act(() => conn.applyAll());
}

const detailsOf = (name: string) => screen.getByRole('region', { name: `Game account ${name}` });

describe('/profile/roster: data and states', () => {
    it('subscribes nothing of its own: one view_my_roster (the frame’s), no reference set', async () => {
        const { conn } = setup();
        await rosterApplied(conn);
        expect(await screen.findByRole('radio', { name: /Main/ })).toBeChecked();
        const live = conn.liveQueries();
        expect(live.filter((q) => q === MY_ROSTER_QUERY)).toHaveLength(1);
        for (const q of REFERENCE_QUERIES) expect(live).not.toContain(q);
        expect(isReferenceSetRequested()).toBe(false);
    });

    it('a guest: the Link Discord invitation, no roster subscription, no chips', async () => {
        const { conn } = setup([], { isGuest: true, hasDiscordLinked: false });
        expect(
            await screen.findByRole('heading', { name: 'Game accounts need a linked Discord' }),
        ).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Link Discord' })).toHaveAttribute(
            'aria-haspopup',
            'dialog',
        );
        expect(conn.liveQueries()).not.toContain(MY_ROSTER_QUERY);
        expect(screen.queryByRole('radio')).toBeNull();
    });

    it('no accounts yet: the empty state opens the create dialog', async () => {
        const user = userEvent.setup();
        const { conn } = setup([]);
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'Add game account' }));
        expect(screen.getByRole('dialog', { name: 'New game account' })).toBeInTheDocument();
    });

    it('loading until the frame’s subscription answers; its failure says so', async () => {
        const { conn } = setup();
        expect(await screen.findByText('Loading your game accounts…')).toBeInTheDocument();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_ROSTER_QUERY));
        act(() => {
            conn.live()
                .find((s) => s.query === MY_ROSTER_QUERY)
                ?.fail('no such view');
        });
        expect(
            await screen.findByText(
                'Your game accounts could not be loaded. Reload the page to try again.',
            ),
        ).toBeInTheDocument();
    });

    it('the chips and the shown account: active first, UID with copy, region, rating, owned count', async () => {
        const user = userEvent.setup();
        const { conn } = setup();
        await rosterApplied(conn);
        const main = await screen.findByRole('radio', { name: /Main/ });
        expect(main).toBeChecked();
        expect(main.closest('label')).toHaveTextContent('Active');
        const details = detailsOf('Main');
        expect(within(details).getByText('700124588')).toBeInTheDocument();
        expect(within(details).getByRole('button', { name: 'Copy UID' })).toBeInTheDocument();
        expect(within(details).getByText('Europe')).toBeInTheDocument();
        expect(within(details).getByText('642')).toBeInTheDocument();
        expect(within(details).getByText('2 characters owned')).toBeInTheDocument();
        expect(within(details).getByText('Active account')).toBeInTheDocument();
        expect(within(details).queryByText(/Another account uses this UID/)).toBeNull();
        // Choosing a chip shows that account; it does not make it active.
        await user.click(screen.getByRole('radio', { name: /Alt/ }));
        const alt = detailsOf('Alt');
        expect(within(alt).getByRole('button', { name: 'Set as active' })).toBeInTheDocument();
        expect(within(alt).getByText('Asia')).toBeInTheDocument();
        // A231 item 14: the quiet note on a UID another account also uses.
        expect(
            within(alt).getByText(
                'Another account uses this UID too. If this UID is yours, a moderator can sort it out.',
            ),
        ).toBeInTheDocument();
    });

    it('at the limit of 5 the New account chip is not offered and says why', async () => {
        const user = userEvent.setup();
        const rows = [1, 2, 3, 4, 5].map((n) =>
            row({ accountId: n, displayLabel: `Acc ${n}`, uid: `70000000${n}`, isActive: n === 1 }),
        );
        const { conn } = setup(rows);
        await rosterApplied(conn);
        const add = await screen.findByRole('button', { name: 'New account' });
        expect(add).toHaveAttribute('aria-disabled', 'true');
        expect(
            screen.getByText(
                'You have 5 game accounts, the most allowed. Delete one to add another.',
            ),
        ).toBeInTheDocument();
        await user.click(add);
        expect(screen.queryByRole('dialog', { name: 'New game account' })).toBeNull();
    });

    it('A231 item 13: in a lobby, the notice with the way there', async () => {
        const { conn } = setup();
        conn.db.viewMyLobbies.seed({
            id: 9,
            joinCode: 'K7QX2',
            name: 'Scrim',
            stage: { tag: 'Waiting' },
            isAway: false,
        } as MyLobbyListRow);
        act(() => conn.apply(LAYER0_QUERIES.lobbies));
        await rosterApplied(conn);
        expect(await screen.findByText(/You are in lobby K7QX2\./)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Go to lobby' })).toHaveAttribute(
            'href',
            '/lobby/9',
        );
    });
});

describe('/profile/roster: actions', () => {
    it('create: the UID rule before sending (the module’s sentence), then the call with the region shown', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'New account' }));
        const dialog = screen.getByRole('dialog', { name: 'New game account' });
        expect(
            within(dialog).getByText(
                'The UID cannot be changed after you add the account. A moderator can correct a UID.',
            ),
        ).toBeInTheDocument();
        const uid = within(dialog).getByRole('textbox', { name: 'HSR UID' });
        await user.type(uid, '512345678');
        await user.click(within(dialog).getByRole('button', { name: 'Add account' }));
        expect(
            within(dialog).getByText('Invalid UID: first digit must be 6, 7, 8, or 9'),
        ).toBeInTheDocument();
        expect(uid).toHaveFocus();
        await user.clear(uid);
        await user.type(uid, '1234');
        expect(within(dialog).getByText('UID must be exactly 9 digits')).toBeInTheDocument();
        // One of the person's own accounts holds it already (page rule; the module only marks duplicates).
        await user.clear(uid);
        await user.type(uid, '810337921');
        expect(
            within(dialog).getByText('You already have a game account with this UID.'),
        ).toBeInTheDocument();
        await user.clear(uid);
        await user.type(uid, '712-345 678');
        expect(uid).toHaveValue('712345678');
        expect(within(dialog).getByText('Region: Europe')).toBeInTheDocument();
        await user.type(within(dialog).getByRole('textbox', { name: 'Account name' }), ' EU two ');
        expect(reducers.createHsrAccount).not.toHaveBeenCalled();
        await user.click(within(dialog).getByRole('button', { name: 'Add account' }));
        expect(reducers.createHsrAccount).toHaveBeenCalledWith({
            uid: '712345678',
            displayLabel: 'EU two',
        });
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'New game account' })).toBeNull(),
        );
    });

    it('create: the module’s refusal shows in the dialog, which stays open', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        reducers.createHsrAccount.mockRejectedValueOnce(
            new SenderError('Maximum 5 HSR accounts per user'),
        );
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'New account' }));
        const dialog = screen.getByRole('dialog', { name: 'New game account' });
        await user.type(within(dialog).getByRole('textbox', { name: 'HSR UID' }), '612345678');
        await user.click(within(dialog).getByRole('button', { name: 'Add account' }));
        expect(
            await within(dialog).findByText('Maximum 5 HSR accounts per user'),
        ).toBeInTheDocument();
        expect(screen.getByRole('dialog', { name: 'New game account' })).toBeInTheDocument();
    });

    it('rename: Enter sends the name with the stored privacy flags unchanged', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'Edit account name' }));
        const field = screen.getByRole('textbox', { name: 'Account name' });
        await user.clear(field);
        await user.type(field, 'Main EU{Enter}');
        expect(reducers.updateHsrAccount).toHaveBeenCalledWith({
            hsrAccountId: 1,
            displayLabel: 'Main EU',
            isRosterPublic: true,
            isRatingPublic: false,
        });
    });

    it('set as active: the call, and the module’s lobby refusal where it was asked', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        const refusal =
            'Cannot change your active account while you have an account selected in lobby K7QX2. Leave the lobby first.';
        reducers.setActiveHsrAccount.mockRejectedValueOnce(new SenderError(refusal));
        await rosterApplied(conn);
        await user.click(await screen.findByRole('radio', { name: /Alt/ }));
        await user.click(screen.getByRole('button', { name: 'Set as active' }));
        expect(reducers.setActiveHsrAccount).toHaveBeenCalledWith({ hsrAccountId: 2 });
        expect(await within(detailsOf('Alt')).findByText(refusal)).toBeInTheDocument();
    });

    it('delete: a dialog naming what goes; the tournament refusal shows there; then the call', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        const refusal =
            'Cannot delete an account locked in an active tournament. Wait for the tournament to complete or be cancelled.';
        reducers.deleteHsrAccount.mockRejectedValueOnce(new SenderError(refusal));
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'Delete account' }));
        const dialog = screen.getByRole('dialog', { name: 'Delete this game account?' });
        expect(
            within(dialog).getByText(
                'Main (UID 700124588) and its 2 characters are deleted, with its account rating.',
            ),
        ).toBeInTheDocument();
        expect(
            within(dialog).getByText(
                'It is your active account: your oldest remaining account becomes active.',
            ),
        ).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Keep account' })).toHaveFocus();
        await user.click(within(dialog).getByRole('button', { name: 'Delete account' }));
        expect(await within(dialog).findByText(refusal)).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Delete account' }));
        expect(reducers.deleteHsrAccount).toHaveBeenLastCalledWith({ hsrAccountId: 1 });
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'Delete this game account?' })).toBeNull(),
        );
    });

    it('copy: the numbers of copyOutcome, then migrate_roster in copy mode into the shown account', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'Copy roster from…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        expect(within(dialog).getByText('Into Main')).toBeInTheDocument();
        // Alt into Main: Robin added, Kafka E6 to E2 changed, Firefly kept.
        expect(within(dialog).getByText('Adds 1, changes 1, keeps 1.')).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Copy roster' }));
        expect(reducers.migrateRoster).toHaveBeenCalledWith({
            sourceAccountId: 2,
            targetAccountId: 1,
            mode: 'copy',
        });
    });

    it('copy: a source with no characters leaves nothing to send', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup([
            ...TWO_ACCOUNTS.slice(0, 2),
            row({ accountId: 3, displayLabel: 'Empty', uid: '612345678' }),
        ]);
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'Copy roster from…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Copy from' }), '3');
        expect(
            within(dialog).getByText('Empty has no characters: there is nothing to copy.'),
        ).toBeInTheDocument();
        const confirm = within(dialog).getByRole('button', { name: 'Copy roster' });
        expect(confirm).toHaveAttribute('aria-disabled', 'true');
        await user.click(confirm);
        expect(reducers.migrateRoster).not.toHaveBeenCalled();
    });

    it('a dropped connection: the profile’s sentence', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        reducers.setActiveHsrAccount.mockRejectedValueOnce(new Error('socket closed'));
        await rosterApplied(conn);
        await user.click(await screen.findByRole('radio', { name: /Alt/ }));
        await user.click(screen.getByRole('button', { name: 'Set as active' }));
        expect(
            await screen.findByText(
                'The connection dropped. The result is unknown: reload and check.',
            ),
        ).toBeInTheDocument();
    });
});
