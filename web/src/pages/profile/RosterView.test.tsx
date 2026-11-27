import type {
    MyLobbyListRow,
    MyLockedAccountRow,
    MyRosterAccountRow,
    Season,
} from '@bindings/types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InternalError, SenderError } from 'spacetimedb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConnectionStatus } from '@/stdb/connectionStatus';
import { LAYER0_QUERIES } from '@/stdb/layer0';
import {
    DEFAULT_COST_QUERIES,
    isReferenceSetRequested,
    REFERENCE_QUERIES,
    resetReferenceSetForTests,
} from '@/stdb/referenceSet';
import { resetRosterEditQueueForTests } from '@/stdb/rosterEditQueue';
import type { RosterReducersLike } from '@/stdb/types';
import { LOCKS_WAIT_MS, MY_LOCKED_ACCOUNTS_QUERY } from '@/stdb/useAccountLocks';
import { CHARACTERS } from '@/test/costFixtures';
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
    // S14.5b3: the grid starts the session's reference set and uses the session's save queue; each test starts
    // without either.
    resetReferenceSetForTests();
    resetRosterEditQueueForTests();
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
    // S14.5b3 (forced by the grid replacing its placeholder): the grid starts the reference set's base group (A226 R1).
    it('one view_my_roster (the frame’s); the grid adds the reference set’s base group, no cost set', async () => {
        const { conn } = setup();
        await rosterApplied(conn);
        expect(await screen.findByRole('radio', { name: /Main/ })).toBeChecked();
        await waitFor(() => expect(isReferenceSetRequested()).toBe(true));
        const live = conn.liveQueries();
        expect(live.filter((q) => q === MY_ROSTER_QUERY)).toHaveLength(1);
        for (const q of REFERENCE_QUERIES) expect(live.filter((x) => x === q)).toHaveLength(1);
        for (const q of DEFAULT_COST_QUERIES) expect(live).not.toContain(q);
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
            within(dialog).getByText(
                'You already have a game account with this UID. Pick it from the list above.',
            ),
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

    // T-S14.5w (A233 item 9): the name is an always-open field (no pencil to press first).
    it('rename: Enter sends the name with the stored privacy flags unchanged', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        await rosterApplied(conn);
        const field = await screen.findByRole('textbox', { name: 'Account name' });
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

    // T-S14.5w (A233 item 13): "Copy roster to…", out of the shown account; the numbers describe the account copied into.
    it('copy: the numbers of copyOutcome for the target, then migrate_roster in copy mode out of the shown account', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        expect(within(dialog).getByText('From Main')).toBeInTheDocument();
        expect(within(dialog).getByRole('combobox', { name: 'Copy to' })).toHaveValue('2');
        // Main into Alt: Firefly added, Kafka E2 to E6 changed, Robin kept.
        expect(
            within(dialog).getByText('This adds 1 character to Alt, changes 1, and keeps 1.'),
        ).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Copy roster' }));
        expect(reducers.migrateRoster).toHaveBeenCalledWith({
            sourceAccountId: 1,
            targetAccountId: 2,
            mode: 'copy',
        });
    });

    it('copy: a shown account with no characters leaves nothing to send', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup([
            ...TWO_ACCOUNTS.slice(0, 2),
            row({ accountId: 3, displayLabel: 'Empty', uid: '612345678' }),
        ]);
        await rosterApplied(conn);
        await user.click(await screen.findByRole('radio', { name: /Empty/ }));
        await user.click(screen.getByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        expect(within(dialog).getByRole('combobox', { name: 'Copy to' })).toBeInTheDocument();
        expect(
            within(dialog).getByText('Empty has no characters: there is nothing to copy.'),
        ).toBeInTheDocument();
        const confirm = within(dialog).getByRole('button', { name: 'Copy roster' });
        expect(confirm).toHaveAttribute('aria-disabled', 'true');
        await user.click(confirm);
        expect(reducers.migrateRoster).not.toHaveBeenCalled();
    });

    it('no open connection (NotConnectedError): the profile’s sentence', async () => {
        const user = userEvent.setup();
        const { conn } = setup();
        delete (conn.reducers as Partial<RosterReducersLike>).setActiveHsrAccount;
        await rosterApplied(conn);
        await user.click(await screen.findByRole('radio', { name: /Alt/ }));
        await user.click(screen.getByRole('button', { name: 'Set as active' }));
        expect(
            await screen.findByText('Not connected to the server. Nothing was changed.'),
        ).toBeInTheDocument();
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

/* T-S14.5b2 fix pass: the review's findings S1 to S4, M1, S2's interim notice, and the test gaps it listed. */

/** A promise the test resolves by hand: a call still on its way. */
function deferred() {
    let resolve: () => void = () => {};
    const promise = new Promise<void>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

const lobbyRow = (over: Partial<MyLobbyListRow> & { id: number; joinCode: string }) =>
    ({ name: '', stage: { tag: 'Waiting' }, isAway: false, ...over }) as MyLobbyListRow;

function rowsOf(table: { rows: MyRosterAccountRow[] }, accountId: number) {
    return table.rows.filter((r) => r.accountId === accountId);
}

describe('/profile/roster: the fix pass', () => {
    it('S1: the create dialog reopens clean after a create and after Cancel (no error on untouched fields)', async () => {
        const user = userEvent.setup();
        const { conn } = setup();
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'New account' }));
        let dialog = screen.getByRole('dialog', { name: 'New game account' });
        await user.type(within(dialog).getByRole('textbox', { name: 'HSR UID' }), '612345678');
        await user.click(within(dialog).getByRole('button', { name: 'Add account' }));
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'New game account' })).toBeNull(),
        );

        await user.click(screen.getByRole('button', { name: 'New account' }));
        dialog = screen.getByRole('dialog', { name: 'New game account' });
        let uid = within(dialog).getByRole('textbox', { name: 'HSR UID' });
        expect(uid).toHaveValue('');
        expect(uid).toHaveAttribute('aria-invalid', 'false');
        expect(within(dialog).queryByText('UID must be exactly 9 digits')).toBeNull();

        // Left with an error, then Cancel: the next opening is clean too.
        await user.type(uid, '12');
        await user.tab();
        expect(within(dialog).getByText('UID must be exactly 9 digits')).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        await user.click(screen.getByRole('button', { name: 'New account' }));
        dialog = screen.getByRole('dialog', { name: 'New game account' });
        uid = within(dialog).getByRole('textbox', { name: 'HSR UID' });
        expect(uid).toHaveValue('');
        expect(uid).toHaveAttribute('aria-invalid', 'false');
        expect(within(dialog).queryByText('UID must be exactly 9 digits')).toBeNull();
    });

    it('M1: the new account is shown when its row arrives before the call resolves; L1: a blank name is read as "Account N"', async () => {
        const user = userEvent.setup();
        const { conn, reducers, viewMyRoster } = setup();
        reducers.createHsrAccount.mockImplementationOnce(async () => {
            viewMyRoster.insert(row({ accountId: 9, displayLabel: 'Account 3', uid: '612345678' }));
        });
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'New account' }));
        const dialog = screen.getByRole('dialog', { name: 'New game account' });
        await user.type(within(dialog).getByRole('textbox', { name: 'HSR UID' }), '612345678');
        await user.click(within(dialog).getByRole('button', { name: 'Add account' }));
        await waitFor(() => expect(screen.getByRole('radio', { name: /Account 3/ })).toBeChecked());
        expect(detailsOf('Account 3')).toBeInTheDocument();
        expect(screen.getByText('Account 3 was added.')).toBeInTheDocument();
    });

    it('M1: the new account is shown when its row arrives after the call resolved; a later change does not move the choice', async () => {
        const user = userEvent.setup();
        const { conn, viewMyRoster } = setup();
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'New account' }));
        const dialog = screen.getByRole('dialog', { name: 'New game account' });
        await user.type(within(dialog).getByRole('textbox', { name: 'HSR UID' }), '612345678');
        await user.type(within(dialog).getByRole('textbox', { name: 'Account name' }), 'Fresh');
        await user.click(within(dialog).getByRole('button', { name: 'Add account' }));
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'New game account' })).toBeNull(),
        );
        expect(screen.getByRole('radio', { name: /Main/ })).toBeChecked();
        act(() =>
            viewMyRoster.insert(row({ accountId: 9, displayLabel: 'Fresh', uid: '612345678' })),
        );
        expect(await screen.findByRole('radio', { name: /Fresh/ })).toBeChecked();
        // The person picks another; a later row change leaves their pick alone.
        await user.click(screen.getByRole('radio', { name: /Main/ }));
        const [old] = rowsOf(viewMyRoster, 9) as [MyRosterAccountRow];
        act(() => viewMyRoster.update(old, { ...old, displayLabel: 'Fresh EU' }));
        expect(await screen.findByRole('radio', { name: /Fresh EU/ })).not.toBeChecked();
        expect(screen.getByRole('radio', { name: /Main/ })).toBeChecked();
    });

    it('S3: a deletion closes the dialog, shows the active account, says so and puts focus on its chip', async () => {
        const user = userEvent.setup();
        const { conn, reducers, viewMyRoster } = setup();
        // As the SDK does: the rows go before the call's promise resolves.
        reducers.deleteHsrAccount.mockImplementationOnce(async () => {
            for (const r of rowsOf(viewMyRoster, 2)) viewMyRoster.delete(r);
        });
        await rosterApplied(conn);
        await user.click(await screen.findByRole('radio', { name: /Alt/ }));
        await user.click(within(detailsOf('Alt')).getByRole('button', { name: 'Delete account' }));
        const dialog = screen.getByRole('dialog', { name: 'Delete this game account?' });
        await user.click(within(dialog).getByRole('button', { name: 'Delete account' }));
        expect(reducers.deleteHsrAccount).toHaveBeenCalledWith({ hsrAccountId: 2 });
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'Delete this game account?' })).toBeNull(),
        );
        const main = screen.getByRole('radio', { name: /Main/ });
        expect(main).toBeChecked();
        expect(main).toHaveFocus();
        expect(screen.queryByRole('radio', { name: /Alt/ })).toBeNull();
        expect(screen.getByText('Alt was deleted.')).toBeInTheDocument();
        expect(screen.queryByText(/is no longer among your game accounts/)).toBeNull();
    });

    it('S4: the delete dialog closes with a note when its account goes elsewhere; nothing is sent for another account', async () => {
        const user = userEvent.setup();
        const { conn, reducers, viewMyRoster } = setup();
        await rosterApplied(conn);
        await user.click(await screen.findByRole('radio', { name: /Alt/ }));
        await user.click(within(detailsOf('Alt')).getByRole('button', { name: 'Delete account' }));
        expect(
            screen.getByRole('dialog', { name: 'Delete this game account?' }),
        ).toBeInTheDocument();
        act(() => {
            for (const r of rowsOf(viewMyRoster, 2)) viewMyRoster.delete(r);
        });
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'Delete this game account?' })).toBeNull(),
        );
        expect(
            screen.getAllByText(
                'Alt is no longer among your game accounts, so the dialog was closed. Nothing was changed.',
            ).length,
        ).toBeGreaterThan(0);
        expect(reducers.deleteHsrAccount).not.toHaveBeenCalled();
        expect(screen.getByRole('radio', { name: /Main/ })).toBeChecked();
    });

    // T-S14.5w (A233 item 13): the roles swapped: the shown account is the source, the chosen one the target.
    it('S4: the copy dialog closes when its source goes, and when the chosen target goes (no fall-back to another)', async () => {
        const user = userEvent.setup();
        const THIRD = { accountId: 3, displayLabel: 'Third', uid: '612345678' };
        const { conn, reducers, viewMyRoster } = setup([...TWO_ACCOUNTS, row(THIRD, 'seele', 1)]);
        await rosterApplied(conn);

        // The chosen target goes.
        await user.click(await screen.findByRole('button', { name: 'Copy roster to…' }));
        let dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Copy to' }), '3');
        act(() => {
            for (const r of rowsOf(viewMyRoster, 3)) viewMyRoster.delete(r);
        });
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'Copy a roster' })).toBeNull(),
        );
        expect(
            screen.getAllByText(
                'Third is no longer among your game accounts, so the dialog was closed. Nothing was changed.',
            ).length,
        ).toBeGreaterThan(0);

        // The source (the shown account when opened) goes.
        await user.click(screen.getByRole('radio', { name: /Alt/ }));
        await user.click(within(detailsOf('Alt')).getByRole('button', { name: 'Copy roster to…' }));
        dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        expect(within(dialog).getByText('From Alt')).toBeInTheDocument();
        act(() => {
            for (const r of rowsOf(viewMyRoster, 2)) viewMyRoster.delete(r);
        });
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'Copy a roster' })).toBeNull(),
        );
        expect(
            screen.getAllByText(
                'Alt is no longer among your game accounts, so the dialog was closed. Nothing was changed.',
            ).length,
        ).toBeGreaterThan(0);
        expect(reducers.migrateRoster).not.toHaveBeenCalled();
    });

    it('copy: the module’s lobby refusal shows in the copy dialog, which stays open', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        const refusal =
            'Cannot migrate characters to this account while you have an account selected in lobby K7QX2. Leave the lobby first.';
        reducers.migrateRoster.mockRejectedValueOnce(new SenderError(refusal));
        await rosterApplied(conn);
        // T-S14.5w (A233 item 13): the button's new name.
        await user.click(await screen.findByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        await user.click(within(dialog).getByRole('button', { name: 'Copy roster' }));
        expect(await within(dialog).findByText(refusal)).toBeInTheDocument();
        expect(screen.getByRole('dialog', { name: 'Copy a roster' })).toBeInTheDocument();
    });

    it('the rate limit sentence shows where the action was asked', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        const limit = 'You are doing that too quickly. Please wait a moment.';
        reducers.setActiveHsrAccount.mockRejectedValueOnce(new SenderError(limit));
        await rosterApplied(conn);
        await user.click(await screen.findByRole('radio', { name: /Alt/ }));
        await user.click(screen.getByRole('button', { name: 'Set as active' }));
        expect(await within(detailsOf('Alt')).findByText(limit)).toBeInTheDocument();
    });

    it('set as active: success reads it out, and the mark takes the button’s place with focus', async () => {
        const user = userEvent.setup();
        const { conn, reducers, viewMyRoster } = setup();
        reducers.setActiveHsrAccount.mockImplementationOnce(async () => {
            viewMyRoster.rows = viewMyRoster.rows.map((r) => ({
                ...r,
                isActive: r.accountId === 2,
            }));
            const [first] = viewMyRoster.rows as [MyRosterAccountRow];
            viewMyRoster.update(first, first);
        });
        await rosterApplied(conn);
        await user.click(await screen.findByRole('radio', { name: /Alt/ }));
        await user.click(screen.getByRole('button', { name: 'Set as active' }));
        expect(await screen.findByText('Alt is now your active account.')).toBeInTheDocument();
        const mark = await within(detailsOf('Alt')).findByText('Active account');
        await waitFor(() => expect(mark).toHaveFocus());
        expect(
            within(detailsOf('Alt')).queryByRole('button', { name: 'Set as active' }),
        ).toBeNull();
    });

    // T-S14.5w (A233 item 9): the always-open field; Escape puts the saved name back, Tab out saves (A233 item 2).
    it('rename: blank is refused with no call; an unchanged name sends nothing; leaving saves; a refusal shows under the field', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        await rosterApplied(conn);
        const field = await screen.findByRole('textbox', { name: 'Account name' });
        await user.clear(field);
        await user.type(field, '   {Enter}');
        expect(
            (await screen.findAllByText('Display label cannot be empty')).length,
        ).toBeGreaterThan(0);
        expect(reducers.updateHsrAccount).not.toHaveBeenCalled();
        await user.keyboard('{Escape}');
        expect(field).toHaveValue('Main');

        // Unchanged: nothing sent.
        await user.click(field);
        await user.keyboard('{Enter}');
        expect(reducers.updateHsrAccount).not.toHaveBeenCalled();

        // Leaving the field saves.
        await user.type(field, ' EU');
        await user.tab();
        expect(reducers.updateHsrAccount).toHaveBeenCalledTimes(1);
        expect(reducers.updateHsrAccount).toHaveBeenLastCalledWith(
            expect.objectContaining({ hsrAccountId: 1, displayLabel: 'Main EU' }),
        );

        // A refusal shows under the field.
        reducers.updateHsrAccount.mockRejectedValueOnce(new SenderError('HSR account not found'));
        await user.click(field);
        await user.type(field, '2{Enter}');
        expect((await screen.findAllByText('HSR account not found')).length).toBeGreaterThan(0);
        expect(field).toHaveAttribute('aria-invalid', 'true');
    });

    it('a double press sends one call: create, set active, copy, delete', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        const calls = [deferred(), deferred(), deferred(), deferred()] as const;
        reducers.createHsrAccount.mockImplementationOnce(() => calls[0].promise);
        reducers.setActiveHsrAccount.mockImplementationOnce(() => calls[1].promise);
        reducers.migrateRoster.mockImplementationOnce(() => calls[2].promise);
        reducers.deleteHsrAccount.mockImplementationOnce(() => calls[3].promise);
        await rosterApplied(conn);

        await user.click(await screen.findByRole('button', { name: 'New account' }));
        let dialog = screen.getByRole('dialog', { name: 'New game account' });
        await user.type(within(dialog).getByRole('textbox', { name: 'HSR UID' }), '612345678');
        await user.click(within(dialog).getByRole('button', { name: 'Add account' }));
        await user.click(within(dialog).getByRole('button', { name: 'Adding…' }));
        expect(reducers.createHsrAccount).toHaveBeenCalledTimes(1);
        await act(async () => calls[0].resolve());
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'New game account' })).toBeNull(),
        );

        await user.click(screen.getByRole('radio', { name: /Alt/ }));
        await user.click(screen.getByRole('button', { name: 'Set as active' }));
        await user.click(screen.getByRole('button', { name: 'Setting…' }));
        expect(reducers.setActiveHsrAccount).toHaveBeenCalledTimes(1);
        await act(async () => calls[1].resolve());

        // T-S14.5w (A233 item 13): the button's new name.
        await user.click(screen.getByRole('button', { name: 'Copy roster to…' }));
        dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        await user.click(within(dialog).getByRole('button', { name: 'Copy roster' }));
        await user.click(within(dialog).getByRole('button', { name: 'Copying…' }));
        expect(reducers.migrateRoster).toHaveBeenCalledTimes(1);
        await act(async () => calls[2].resolve());
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'Copy a roster' })).toBeNull(),
        );

        await user.click(within(detailsOf('Alt')).getByRole('button', { name: 'Delete account' }));
        dialog = screen.getByRole('dialog', { name: 'Delete this game account?' });
        await user.click(within(dialog).getByRole('button', { name: 'Delete account' }));
        await user.click(within(dialog).getByRole('button', { name: 'Deleting…' }));
        expect(reducers.deleteHsrAccount).toHaveBeenCalledTimes(1);
        await act(async () => calls[3].resolve());
    });
});

describe('/profile/roster: the lobby notice (S2, interim wording)', () => {
    const NOTICE =
        'You are in lobby CCCC3. While you are in it, a game account selected in that lobby can’t be made active or switched away from, deleted, or copied to or from.';

    async function withLobbies(
        rows: MyLobbyListRow[],
        accounts: MyRosterAccountRow[] = TWO_ACCOUNTS,
    ) {
        const { conn } = setup(accounts);
        conn.db.viewMyLobbies.seed(...rows);
        act(() => conn.apply(LAYER0_QUERIES.lobbies));
        await rosterApplied(conn);
        return conn;
    }

    it('names the lobby the person is in, not a finished one or one they left, whatever the row order', async () => {
        await withLobbies([
            lobbyRow({ id: 1, joinCode: 'AAAA1', stage: { tag: 'AwaitingResult' } }),
            lobbyRow({ id: 2, joinCode: 'BBBB2', stage: { tag: 'Drafting' }, isAway: true }),
            lobbyRow({ id: 3, joinCode: 'CCCC3', stage: { tag: 'Waiting' } }),
        ]);
        expect(await screen.findByText(NOTICE, { exact: false })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Go to lobby' })).toHaveAttribute(
            'href',
            '/lobby/3',
        );
    });

    it('none for a finished lobby or one the person left', async () => {
        await withLobbies([
            lobbyRow({ id: 1, joinCode: 'AAAA1', stage: { tag: 'AwaitingResult' } }),
            lobbyRow({ id: 2, joinCode: 'BBBB2', stage: { tag: 'Scoring' }, isAway: true }),
        ]);
        expect(await screen.findByRole('radio', { name: /Main/ })).toBeChecked();
        expect(screen.queryByText(/You are in lobby/)).toBeNull();
    });

    it('none above the empty state (no account to speak of)', async () => {
        await withLobbies([lobbyRow({ id: 3, joinCode: 'CCCC3' })], []);
        expect(
            await screen.findByRole('heading', { name: 'Add your first game account' }),
        ).toBeInTheDocument();
        expect(screen.queryByText(/You are in lobby/)).toBeNull();
    });
});

/*
 * T-S14.5b3: the character grid and its save queue (A231 items 10, 11, 16; research section 2.4): the reference set
 * only where a grid shows, the cards and filters, one call per flush after the 5 s wait, the group actions, the flush
 * on an account switch, on leaving and before a copy, the rate limit and the lobby lock, and the pending rating.
 * The characters are the costs fixtures': Acheron, Clara, Huohuo (5 star), Pela (4 star).
 */

const GRID_ROWS = [row(MAIN, 'acheron', 1), row(MAIN, 'pela', 0), row(ALT, 'clara', 2)];
const LOCK =
    'Cannot edit characters on this account while you have an account selected in lobby K7QX2. Leave the lobby first.';

async function gridSetup(rows: MyRosterAccountRow[] = GRID_ROWS) {
    const ctx = setup(rows);
    ctx.conn.db.hsrCharacter.seed(...CHARACTERS);
    await rosterApplied(ctx.conn);
    await waitFor(() => expect(ctx.conn.liveQueries()).toContain(REFERENCE_QUERIES[0]));
    act(() => ctx.conn.applyAll());
    await screen.findByRole('list', { name: 'Characters of Main' });
    return ctx;
}

const upsertJson = (items: [string, number][]) =>
    JSON.stringify(items.map(([characterName, eidolonLevel]) => ({ characterName, eidolonLevel })));

describe('/profile/roster: the character grid', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('a guest and a person with no game account never start the reference set', async () => {
        const guest = setup([], { isGuest: true, hasDiscordLinked: false });
        await screen.findByRole('heading', { name: 'Game accounts need a linked Discord' });
        expect(guest.conn.liveQueries()).not.toContain(REFERENCE_QUERIES[0]);
        guest.unmount();
        const none = setup([]);
        await rosterApplied(none.conn);
        await screen.findByRole('heading', { name: 'Add your first game account' });
        expect(isReferenceSetRequested()).toBe(false);
    });

    it('the cards: owned with the stepper, not owned with Add; the counts', async () => {
        await gridSetup();
        expect(screen.getByText('2 / 4 owned · 4 shown')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Owned Acheron, remove' })).toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'Acheron eidolon' })).toHaveTextContent('E1');
        expect(screen.getByRole('button', { name: 'Add Clara' })).toBeInTheDocument();
        expect(screen.queryByRole('group', { name: 'Clara eidolon' })).toBeNull();
        // The rating explanation and the panel's own count read the same characters.
        expect(within(detailsOf('Main')).getByText('2 characters owned')).toBeInTheDocument();
    });

    it('filters: the Owned switch with rarity; the empty result and Clear filters', async () => {
        const user = userEvent.setup();
        await gridSetup();
        const ownership = screen.getByRole('group', { name: 'Ownership' });
        await user.click(within(ownership).getByRole('button', { name: 'Owned' }));
        expect(screen.getByText('2 / 4 owned · 2 shown')).toBeInTheDocument();
        await user.click(within(ownership).getByRole('button', { name: 'Not owned' }));
        expect(screen.getByRole('button', { name: 'Add Clara' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Owned Acheron, remove' })).toBeNull();
        await user.click(screen.getByRole('button', { name: '4★' }));
        expect(screen.getByText('No characters match the current filters.')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Clear filters' }));
        expect(screen.getByText('2 / 4 owned · 4 shown')).toBeInTheDocument();
        expect(screen.getByRole('searchbox', { name: 'Search characters' })).toHaveFocus();
    });

    it('several clicks give one batch_upsert_characters call, 5 s after the last; Add then Remove sends nothing', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        const { reducers } = await gridSetup();
        const raise = screen.getByRole('button', { name: 'Raise Acheron’s eidolon' });
        await user.click(raise);
        await user.click(raise);
        await user.click(raise);
        // Shown at once.
        expect(screen.getByRole('group', { name: 'Acheron eidolon' })).toHaveTextContent('E4');
        expect(screen.getByText('Saving soon')).toBeInTheDocument();
        // Add then Remove before the flush: nothing for Clara.
        await user.click(screen.getByRole('button', { name: 'Add Clara' }));
        await user.click(screen.getByRole('button', { name: 'Owned Clara, remove' }));
        expect(reducers.batchUpsertCharacters).not.toHaveBeenCalled();
        await act(() => vi.advanceTimersByTimeAsync(5000));
        expect(reducers.batchUpsertCharacters).toHaveBeenCalledTimes(1);
        expect(reducers.batchUpsertCharacters).toHaveBeenCalledWith({
            hsrAccountId: 1,
            charactersJson: upsertJson([['acheron', 4]]),
        });
        expect(reducers.batchRemoveCharacters).not.toHaveBeenCalled();
        // The line, and its polite read-out.
        expect(await screen.findAllByText('Saved')).toHaveLength(2);
    });

    it('Add all shown is one call at once; Remove all shown asks first, naming the count, then one call', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        await user.click(screen.getByRole('button', { name: 'Add all shown (2)' }));
        await waitFor(() => expect(reducers.batchUpsertCharacters).toHaveBeenCalledTimes(1));
        expect(reducers.batchUpsertCharacters).toHaveBeenCalledWith({
            hsrAccountId: 1,
            charactersJson: upsertJson([
                ['clara', 0],
                ['huohuo', 0],
            ]),
        });
        expect(screen.getByText('Added 2 characters to Main at E0.')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Remove all shown (4)' }));
        const dialog = screen.getByRole('dialog', { name: 'Remove 4 characters?' });
        expect(dialog).toHaveTextContent('The 4 characters shown are removed from Main');
        await user.click(within(dialog).getByRole('button', { name: 'Keep them' }));
        expect(reducers.batchRemoveCharacters).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Remove all shown (4)' }));
        await user.click(
            within(screen.getByRole('dialog', { name: 'Remove 4 characters?' })).getByRole(
                'button',
                { name: 'Remove' },
            ),
        );
        await waitFor(() => expect(reducers.batchRemoveCharacters).toHaveBeenCalledTimes(1));
        // Changed by the fix pass (S1): the add of Clara and Huohuo landed (its call resolved) though the mock's rows
        // never show it, so the removal carries them too, in one call.
        expect(reducers.batchRemoveCharacters).toHaveBeenCalledWith({
            hsrAccountId: 1,
            characterNamesJson: JSON.stringify(['acheron', 'clara', 'huohuo', 'pela']),
        });
    });

    it('showing another account sends the edits of the one left at once', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        await user.click(screen.getByRole('button', { name: 'Raise Pela’s eidolon' }));
        expect(reducers.batchUpsertCharacters).not.toHaveBeenCalled();
        await user.click(screen.getByRole('radio', { name: /Alt/ }));
        await waitFor(() =>
            expect(reducers.batchUpsertCharacters).toHaveBeenCalledWith({
                hsrAccountId: 1,
                charactersJson: upsertJson([['pela', 1]]),
            }),
        );
        expect(await screen.findByRole('list', { name: 'Characters of Alt' })).toBeInTheDocument();
    });

    it('leaving the view sends unsent edits before it goes', async () => {
        const user = userEvent.setup();
        const { reducers, router } = await gridSetup();
        await user.click(screen.getByRole('button', { name: 'Raise Pela’s eidolon' }));
        await user.click(screen.getByRole('link', { name: 'Back to profile' }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
        expect(reducers.batchUpsertCharacters).toHaveBeenCalledWith({
            hsrAccountId: 1,
            charactersJson: upsertJson([['pela', 1]]),
        });
    });

    it('the rating is marked as updating while edits are unsent', async () => {
        const user = userEvent.setup();
        await gridSetup();
        const details = detailsOf('Main');
        expect(within(details).queryByText('updating after your changes are saved')).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Raise Pela’s eidolon' }));
        expect(
            within(details).getByText('updating after your changes are saved'),
        ).toBeInTheDocument();
        // The stored value stays: no copy of the formula on the page.
        expect(within(details).getByText('642')).toBeInTheDocument();
    });

    it('copy sends the unsent edits first, then migrate_roster', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        await user.click(screen.getByRole('button', { name: 'Raise Pela’s eidolon' }));
        // T-S14.5w (A233 item 13): the button's new name (the edited account is now the source).
        await user.click(screen.getByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        await user.click(within(dialog).getByRole('button', { name: 'Copy roster' }));
        await waitFor(() => expect(reducers.migrateRoster).toHaveBeenCalledTimes(1));
        const upsertOrder = reducers.batchUpsertCharacters.mock.invocationCallOrder[0] as number;
        const copyOrder = reducers.migrateRoster.mock.invocationCallOrder[0] as number;
        expect(upsertOrder).toBeLessThan(copyOrder);
    });

    // T-S14.5w fix pass (review test gap 4): the target's edits on their way are waited for before migrate_roster.
    it('copy waits for the target’s edits on their way, then migrate_roster (call order)', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        const flight = deferred();
        reducers.batchUpsertCharacters.mockImplementationOnce(() => flight.promise);
        await user.click(screen.getByRole('radio', { name: /Alt/ }));
        await screen.findByRole('list', { name: 'Characters of Alt' });
        await user.click(screen.getByRole('button', { name: 'Raise Clara’s eidolon' }));
        // Showing Main again sends Alt's edit at once; it stays on its way.
        await user.click(screen.getByRole('radio', { name: /Main/ }));
        await waitFor(() =>
            expect(reducers.batchUpsertCharacters).toHaveBeenCalledWith({
                hsrAccountId: 2,
                charactersJson: upsertJson([['clara', 3]]),
            }),
        );
        await user.click(screen.getByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        expect(within(dialog).getByRole('combobox', { name: 'Copy to' })).toHaveValue('2');
        await user.click(within(dialog).getByRole('button', { name: 'Copy roster' }));
        expect(reducers.migrateRoster).not.toHaveBeenCalled();
        await act(async () => flight.resolve());
        await waitFor(() =>
            expect(reducers.migrateRoster).toHaveBeenCalledWith({
                sourceAccountId: 1,
                targetAccountId: 2,
                mode: 'copy',
            }),
        );
        const upsertOrder = reducers.batchUpsertCharacters.mock.invocationCallOrder[0] as number;
        const copyOrder = reducers.migrateRoster.mock.invocationCallOrder[0] as number;
        expect(upsertOrder).toBeLessThan(copyOrder);
    });

    // T-S14.5w fix pass (review L6, test gap 4): the target's edits held back: the sentence names the target.
    it('copy: the target’s edits held back by a server failure: nothing is copied and the sentence names the target', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        reducers.batchUpsertCharacters.mockRejectedValue(new InternalError('out of energy'));
        await user.click(screen.getByRole('radio', { name: /Alt/ }));
        await screen.findByRole('list', { name: 'Characters of Alt' });
        await user.click(screen.getByRole('button', { name: 'Raise Clara’s eidolon' }));
        await user.click(screen.getByRole('radio', { name: /Main/ }));
        await waitFor(() => expect(reducers.batchUpsertCharacters).toHaveBeenCalledTimes(1));
        await user.click(screen.getByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        await user.click(within(dialog).getByRole('button', { name: 'Copy roster' }));
        expect(
            await within(dialog).findByText(
                'Your latest character changes are not saved yet, so nothing was copied: Alt has changes waiting. Pick Alt above and try again once the line above its characters says “Saved”.',
            ),
        ).toBeInTheDocument();
        expect(reducers.migrateRoster).not.toHaveBeenCalled();
    });

    // T-S14.5w fix pass (review test gap 3, route level): a changed name is saved to the account being left.
    it('showing another account with a changed name saves it to the account left, never to the next one', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        const field = within(detailsOf('Main')).getByRole('textbox', { name: 'Account name' });
        await user.type(field, ' EU');
        await user.click(screen.getByRole('radio', { name: /Alt/ }));
        await waitFor(() =>
            expect(reducers.updateHsrAccount).toHaveBeenCalledWith(
                expect.objectContaining({ hsrAccountId: 1, displayLabel: 'Main EU' }),
            ),
        );
        expect(reducers.updateHsrAccount).toHaveBeenCalledTimes(1);
        expect(within(detailsOf('Alt')).getByRole('textbox', { name: 'Account name' })).toHaveValue(
            'Alt',
        );
    });

    it('too quickly: the edits stay and the line says when it tries again', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        reducers.batchUpsertCharacters.mockRejectedValueOnce(
            new SenderError('You are doing that too quickly. Please wait a moment.'),
        );
        await user.click(screen.getByRole('button', { name: 'Add all shown (2)' }));
        expect(await screen.findAllByText('Saving paused, retrying in 10 s')).not.toHaveLength(0);
        expect(screen.getByRole('button', { name: 'Owned Clara, remove' })).toBeInTheDocument();
    });

    it('a lobby lock: the batch is rolled back and the module’s sentence shows on the grid', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        reducers.batchUpsertCharacters.mockRejectedValueOnce(new SenderError(LOCK));
        await user.click(screen.getByRole('button', { name: 'Add all shown (2)' }));
        expect(await screen.findAllByText(`${LOCK} Your change was undone.`)).not.toHaveLength(0);
        expect(screen.getByRole('button', { name: 'Add Clara' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Add Huohuo' })).toBeInTheDocument();
    });
});

/*
 * T-S14.5b3 fix pass: S2 (a toggled card stays under Owned / Not owned, focus kept), S3 (a copy waits for the unsent
 * edits and does not run without them), M2 (a server failure with Try again), M4 (an unsent removal undone keeps the
 * level), low 3 (the refusal is not shown after an account switch), low 7 (why a group action did nothing), low 8
 * (a stepper press is read out once by the grid).
 */
describe('/profile/roster: the character grid, fix pass', () => {
    it('S2: under Not owned an added card stays, marked, with its stepper and the focus; a filter change lets it go', async () => {
        const user = userEvent.setup();
        await gridSetup();
        const ownership = screen.getByRole('group', { name: 'Ownership' });
        await user.click(within(ownership).getByRole('button', { name: 'Not owned' }));
        await user.click(screen.getByRole('button', { name: 'Add Clara' }));
        const owned = screen.getByRole('button', { name: 'Owned Clara, remove' });
        expect(owned).toHaveFocus();
        expect(screen.getByText('Added')).toBeInTheDocument();
        // The counts: three owned now, and the kept card is one of the two in the list.
        expect(screen.getByText('3 / 4 owned · 2 shown')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Raise Clara’s eidolon' }));
        expect(screen.getByRole('group', { name: 'Clara eidolon' })).toHaveTextContent('E1');
        expect(screen.getByText('Clara E1')).toBeInTheDocument();
        await user.click(within(ownership).getByRole('button', { name: 'All' }));
        await user.click(within(ownership).getByRole('button', { name: 'Not owned' }));
        expect(screen.queryByRole('button', { name: 'Owned Clara, remove' })).toBeNull();
    });

    it('S2: under Owned a removal by mistake stays in place and can be undone with its level (M4)', async () => {
        const user = userEvent.setup();
        await gridSetup();
        const ownership = screen.getByRole('group', { name: 'Ownership' });
        await user.click(within(ownership).getByRole('button', { name: 'Owned' }));
        await user.click(screen.getByRole('button', { name: 'Owned Acheron, remove' }));
        expect(screen.getByRole('button', { name: 'Add Acheron' })).toHaveFocus();
        expect(screen.getByText('Removed')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Add Acheron' }));
        // Acheron is E1 on the server: the undone removal keeps it, not E0.
        expect(screen.getByRole('group', { name: 'Acheron eidolon' })).toHaveTextContent('E1');
        expect(screen.queryByText('Removed')).toBeNull();
    });

    it('S3: a copy that cannot send the unsent edits first copies nothing and says why', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        reducers.batchUpsertCharacters.mockRejectedValue(new InternalError('out of energy'));
        await user.click(screen.getByRole('button', { name: 'Raise Pela’s eidolon' }));
        // T-S14.5w (A233 item 13): the button's new name.
        await user.click(screen.getByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        await user.click(within(dialog).getByRole('button', { name: 'Copy roster' }));
        expect(
            await within(dialog).findByText(/Your latest character changes are not saved yet/),
        ).toBeInTheDocument();
        expect(reducers.migrateRoster).not.toHaveBeenCalled();
    });

    it('M2: a server failure says so with Try again, which sends the edits again', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        reducers.batchUpsertCharacters.mockRejectedValueOnce(new InternalError('out of energy'));
        await user.click(screen.getByRole('button', { name: 'Add all shown (2)' }));
        const retry = await screen.findByRole('button', { name: 'Try again' });
        expect(screen.queryByText('Not saved yet: reconnecting')).toBeNull();
        // The edits stay on screen.
        expect(screen.getByRole('button', { name: 'Owned Clara, remove' })).toBeInTheDocument();
        await user.click(retry);
        await waitFor(() => expect(reducers.batchUpsertCharacters).toHaveBeenCalledTimes(2));
        expect(await screen.findAllByText('Saved')).not.toHaveLength(0);
    });

    it('low 3: a refusal is not shown again after another account is shown and this one comes back', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        reducers.batchUpsertCharacters.mockRejectedValueOnce(new SenderError(LOCK));
        await user.click(screen.getByRole('button', { name: 'Add all shown (2)' }));
        expect(await screen.findAllByText(`${LOCK} Your change was undone.`)).not.toHaveLength(0);
        await user.click(screen.getByRole('radio', { name: /Alt/ }));
        await screen.findByRole('list', { name: 'Characters of Alt' });
        await user.click(screen.getByRole('radio', { name: /Main/ }));
        await screen.findByRole('list', { name: 'Characters of Main' });
        expect(screen.queryByText(`${LOCK} Your change was undone.`)).toBeNull();
    });

    // T-S14.5b3 second fix pass (second review low 7): a group action keeps its cards in place.
    it('second pass low 7: Add all shown under Not owned and Remove all shown under Owned keep their cards, marked', async () => {
        const user = userEvent.setup();
        const { reducers } = await gridSetup();
        const ownership = screen.getByRole('group', { name: 'Ownership' });
        await user.click(within(ownership).getByRole('button', { name: 'Not owned' }));
        await user.click(screen.getByRole('button', { name: 'Add all shown (2)' }));
        await waitFor(() => expect(reducers.batchUpsertCharacters).toHaveBeenCalledTimes(1));
        // The list does not empty: both cards stay, owned now, marked; the owned count is live.
        expect(screen.getByRole('button', { name: 'Owned Clara, remove' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Owned Huohuo, remove' })).toBeInTheDocument();
        expect(screen.getAllByText('Added')).toHaveLength(2);
        expect(screen.getByText('4 / 4 owned · 2 shown')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Add all shown (0)' })).toBeInTheDocument();
        expect(screen.queryByText('No characters match the current filters.')).toBeNull();

        await user.click(within(ownership).getByRole('button', { name: 'Owned' }));
        await user.click(screen.getByRole('button', { name: 'Remove all shown (4)' }));
        await user.click(
            within(screen.getByRole('dialog', { name: 'Remove 4 characters?' })).getByRole(
                'button',
                { name: 'Remove' },
            ),
        );
        expect(screen.getAllByText('Removed')).toHaveLength(4);
        expect(screen.getByText('0 / 4 owned · 4 shown')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Add Acheron' })).toBeInTheDocument();
        // A switch of the view lets them go.
        await user.click(within(ownership).getByRole('button', { name: 'All' }));
        await user.click(within(ownership).getByRole('button', { name: 'Owned' }));
        expect(screen.getByText('No characters match the current filters.')).toBeInTheDocument();
    });

    it('low 7: a group action with nothing to do says why in view', async () => {
        const user = userEvent.setup();
        await gridSetup();
        const ownership = screen.getByRole('group', { name: 'Ownership' });
        await user.click(within(ownership).getByRole('button', { name: 'Owned' }));
        const addAll = screen.getByRole('button', { name: 'Add all shown (0)' });
        expect(addAll).toHaveAccessibleDescription('Every character shown is owned already.');
        await user.click(addAll);
        expect(
            screen.getByText('Every character shown is owned already.', { selector: 'p' }),
        ).toBeVisible();
    });
});

/*
 * T-S14.5w (A233 items 6 and 12): the locked accounts from `view_my_locked_accounts` (one route subscription, dropped
 * on leaving; the marks, the controls held back with their reason, the fallback notice until the view answers or when
 * it fails), the copy target a lobby locks, and the module's own-UID refusal.
 */

const lobbyLock = (hsrAccountId: number, joinCode = 'K7QX2') =>
    ({
        hsrAccountId,
        kind: { tag: 'Lobby' },
        lobbyId: 9,
        joinCode,
        tournamentId: undefined,
        tournamentName: undefined,
    }) as MyLockedAccountRow;
const tournamentLock = (hsrAccountId: number, name = 'Spring Cup', tournamentId = 4) =>
    ({
        hsrAccountId,
        kind: { tag: 'Tournament' },
        lobbyId: undefined,
        joinCode: undefined,
        tournamentId,
        tournamentName: name,
    }) as MyLockedAccountRow;

/** `setup` with the locked accounts view in the connection (the frame's rows, the characters, the locks seeded). */
function lockSetup(
    locks: MyLockedAccountRow[],
    rows: MyRosterAccountRow[] = GRID_ROWS,
    over: Parameters<typeof profileRow>[0] = {},
) {
    const conn = signInConnection();
    const viewMyRoster = new MockTable<MyRosterAccountRow>();
    const viewMyLockedAccounts = new MockTable<MyLockedAccountRow>();
    Object.assign(conn.db, { viewMyRoster, viewMyLockedAccounts, season: new MockTable<Season>() });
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
    conn.db.hsrCharacter.seed(...CHARACTERS);
    viewMyRoster.seed(...rows);
    viewMyLockedAccounts.seed(...locks);
    // The person is in lobby K7QX2 (the general notice would name it).
    conn.db.viewMyLobbies.seed(lobbyRow({ id: 9, joinCode: 'K7QX2' }));
    const rendered = renderWithConnection('/profile/roster', conn);
    act(() => conn.apply(LAYER0_QUERIES.profile));
    act(() => conn.apply(LAYER0_QUERIES.lobbies));
    return { conn, reducers, viewMyRoster, viewMyLockedAccounts, ...rendered };
}

/** Every subscription answers (the locks one only when `locks`), then the grid's reference set. */
async function lockApplied(conn: ReturnType<typeof lockSetup>['conn'], locks = true) {
    await waitFor(() => expect(conn.liveQueries()).toContain(MY_ROSTER_QUERY));
    await waitFor(() => expect(conn.liveQueries()).toContain(MY_LOCKED_ACCOUNTS_QUERY));
    const applyNow = () => {
        for (const s of conn.live()) if (locks || s.query !== MY_LOCKED_ACCOUNTS_QUERY) s.apply();
    };
    act(applyNow);
    await waitFor(() => expect(conn.liveQueries()).toContain(REFERENCE_QUERIES[0]));
    act(applyNow);
    await screen.findByRole('list', { name: /^Characters of / });
}

describe('/profile/roster: the locked accounts (T-S14.5w)', () => {
    it('one view_my_locked_accounts subscription on the roster route, dropped on leaving; none for a guest', async () => {
        const user = userEvent.setup();
        const { conn, router, unmount } = lockSetup([]);
        await lockApplied(conn);
        expect(conn.liveQueries().filter((q) => q === MY_LOCKED_ACCOUNTS_QUERY)).toHaveLength(1);
        await user.click(screen.getByRole('link', { name: 'Back to profile' }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
        expect(conn.liveQueries()).not.toContain(MY_LOCKED_ACCOUNTS_QUERY);
        unmount();

        const guest = lockSetup([], [], { isGuest: true, hasDiscordLinked: false });
        await screen.findByRole('heading', { name: 'Game accounts need a linked Discord' });
        expect(guest.conn.liveQueries()).not.toContain(MY_LOCKED_ACCOUNTS_QUERY);
    });

    it('a lobby-locked active account: the padlock, its note with the way there, every refused control held back with its reason; no general notice', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = lockSetup([lobbyLock(1)]);
        await lockApplied(conn);
        expect(screen.getByRole('radio', { name: /Main.*Locked/ })).toBeChecked();
        expect(screen.queryByText(/You are in lobby/)).toBeNull();
        const main = detailsOf('Main');
        expect(within(main).getByText('In lobby K7QX2')).toBeInTheDocument();
        expect(within(main).getByRole('link', { name: 'Go to lobby' })).toHaveAttribute(
            'href',
            '/lobby/9',
        );

        // Delete and copy: shown, not offered, described by the note; a press says why and sends nothing.
        const remove = within(main).getByRole('button', { name: 'Delete account' });
        expect(remove).toHaveAttribute('aria-disabled', 'true');
        expect(remove).toHaveAccessibleDescription(/In lobby K7QX2/);
        await user.click(remove);
        expect(screen.queryByRole('dialog', { name: 'Delete this game account?' })).toBeNull();
        expect(
            within(main).getByText('This account is in lobby K7QX2. Leave the lobby first.'),
        ).toBeInTheDocument();
        const copy = within(main).getByRole('button', { name: 'Copy roster to…' });
        expect(copy).toHaveAttribute('aria-disabled', 'true');
        await user.click(copy);
        expect(screen.queryByRole('dialog', { name: 'Copy a roster' })).toBeNull();

        // The grid: the line in its head; every card and both group actions held back.
        expect(
            screen.getByText('In lobby K7QX2: the characters can’t be changed until you leave it.'),
        ).toBeInTheDocument();
        const owned = screen.getByRole('button', { name: 'Owned Acheron, remove' });
        expect(owned).toHaveAttribute('aria-disabled', 'true');
        expect(owned).toHaveAccessibleDescription(/the characters can’t be changed/);
        await user.click(owned);
        await user.click(screen.getByRole('button', { name: 'Raise Pela’s eidolon' }));
        const addAll = screen.getByRole('button', { name: 'Add all shown (2)' });
        expect(addAll).toHaveAttribute('aria-disabled', 'true');
        await user.click(addAll);
        expect(screen.getByRole('button', { name: 'Owned Acheron, remove' })).toBeInTheDocument();
        expect(reducers.batchUpsertCharacters).not.toHaveBeenCalled();
        expect(reducers.batchRemoveCharacters).not.toHaveBeenCalled();
        expect(reducers.deleteHsrAccount).not.toHaveBeenCalled();

        // Another account: switching away from the locked active one is held back, with the reason in view.
        await user.click(screen.getByRole('radio', { name: /Alt/ }));
        const alt = detailsOf('Alt');
        const setActive = within(alt).getByRole('button', { name: 'Set as active' });
        expect(setActive).toHaveAttribute('aria-disabled', 'true');
        expect(setActive).toHaveAccessibleDescription(
            /Your active account, Main, is in lobby K7QX2/,
        );
        await user.click(setActive);
        expect(reducers.setActiveHsrAccount).not.toHaveBeenCalled();
        // Its own actions stay; the locked account is not offered as a copy target.
        expect(within(alt).getByRole('button', { name: 'Delete account' })).not.toHaveAttribute(
            'aria-disabled',
        );
        await user.click(within(alt).getByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        expect(within(dialog).getByRole('option', { name: /Main.*in lobby K7QX2/ })).toBeDisabled();
        expect(
            within(dialog).getByText(
                'Every other account is in a lobby right now, so there is no account to copy into. Leave the lobby first.',
            ),
        ).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Copy roster' }));
        expect(reducers.migrateRoster).not.toHaveBeenCalled();
    });

    it('a tournament-locked account: only Delete is held back; copying and its characters stay open', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = lockSetup([tournamentLock(1)]);
        await lockApplied(conn);
        const main = detailsOf('Main');
        expect(within(main).getByText('Registered in tournament Spring Cup')).toBeInTheDocument();
        expect(within(main).getByRole('link', { name: 'Tournaments' })).toHaveAttribute(
            'href',
            '/tournaments',
        );
        const remove = within(main).getByRole('button', { name: 'Delete account' });
        expect(remove).toHaveAttribute('aria-disabled', 'true');
        await user.click(remove);
        expect(
            within(main).getByText(
                'This account is registered in tournament Spring Cup. It can be deleted once the tournament ends or is cancelled.',
            ),
        ).toBeInTheDocument();
        expect(within(main).getByRole('button', { name: 'Copy roster to…' })).toHaveAttribute(
            'aria-haspopup',
            'dialog',
        );
        expect(screen.getByRole('button', { name: 'Add Clara' })).not.toHaveAttribute(
            'aria-disabled',
        );
        await user.click(screen.getByRole('button', { name: 'Add all shown (2)' }));
        await waitFor(() => expect(reducers.batchUpsertCharacters).toHaveBeenCalledTimes(1));
    });

    // T-S14.5w fix pass (review L2, forced): the notice no longer shows at once while the view is awaited; it waits
    // LOCKS_WAIT_MS (no flash before the lock note), and shows at once when the view fails.
    it('until the view answers (after a short wait), and when it fails (not published yet), the general notice stands in', async () => {
        const { conn } = lockSetup([lobbyLock(1)]);
        await lockApplied(conn, false);
        expect(screen.queryByText(/You are in lobby K7QX2\./)).toBeNull();
        expect(screen.queryByText('In lobby K7QX2')).toBeNull();
        expect(
            await screen.findByText(/You are in lobby K7QX2\./, undefined, {
                timeout: LOCKS_WAIT_MS + 1000,
            }),
        ).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Delete account' })).not.toHaveAttribute(
            'aria-disabled',
        );
        act(() => {
            conn.live()
                .find((s) => s.query === MY_LOCKED_ACCOUNTS_QUERY)
                ?.fail('no such table: view_my_locked_accounts');
        });
        expect(screen.getByText(/You are in lobby K7QX2\./)).toBeInTheDocument();
        expect(screen.queryByText('In lobby K7QX2')).toBeNull();
        expect(screen.getByRole('radio', { name: /Main/ })).not.toHaveAccessibleName(/Locked/);
    });

    // T-S14.5w fix pass (review L2): the view's answer within the wait shows the lock note with no notice before it.
    it('the view answers within the wait: the lock note, and the general notice never showed', async () => {
        const { conn } = lockSetup([lobbyLock(1)]);
        await lockApplied(conn, false);
        expect(screen.queryByText(/You are in lobby K7QX2\./)).toBeNull();
        act(() => conn.apply(MY_LOCKED_ACCOUNTS_QUERY));
        expect(await within(detailsOf('Main')).findByText('In lobby K7QX2')).toBeInTheDocument();
        expect(screen.queryByText(/You are in lobby K7QX2\./)).toBeNull();
    });

    // T-S14.5w fix pass (review L1, test gap 6): a failed subscription, then a good replay (a reconnect): the marks
    // come back in the same visit.
    it('a failure, then a good replay: the lock marks come back and the notice goes', async () => {
        const { conn } = lockSetup([lobbyLock(1)]);
        await lockApplied(conn, false);
        const sub = conn.live().find((s) => s.query === MY_LOCKED_ACCOUNTS_QUERY);
        act(() => sub?.fail('replay refused'));
        expect(await screen.findByText(/You are in lobby K7QX2\./)).toBeInTheDocument();
        act(() => sub?.apply());
        expect(await within(detailsOf('Main')).findByText('In lobby K7QX2')).toBeInTheDocument();
        expect(screen.queryByText(/You are in lobby K7QX2\./)).toBeNull();
        expect(screen.getByRole('button', { name: 'Delete account' })).toHaveAttribute(
            'aria-disabled',
            'true',
        );
    });

    it('the lock ends: the marks go and the actions come back', async () => {
        const { conn, viewMyLockedAccounts } = lockSetup([lobbyLock(1)]);
        await lockApplied(conn);
        expect(screen.getByRole('button', { name: 'Delete account' })).toHaveAttribute(
            'aria-disabled',
            'true',
        );
        act(() => viewMyLockedAccounts.delete(viewMyLockedAccounts.rows[0] as MyLockedAccountRow));
        await waitFor(() =>
            expect(screen.getByRole('button', { name: 'Delete account' })).not.toHaveAttribute(
                'aria-disabled',
            ),
        );
        expect(screen.queryByText('In lobby K7QX2')).toBeNull();
        expect(screen.getByRole('button', { name: 'Owned Acheron, remove' })).not.toHaveAttribute(
            'aria-disabled',
        );
    });

    it('copy: a target a lobby locks is listed but not offered; the first free one is chosen', async () => {
        const user = userEvent.setup();
        const THIRD = row({ accountId: 3, displayLabel: 'Third', uid: '612345678' }, 'seele', 1);
        const { conn, reducers } = lockSetup([lobbyLock(2)], [...GRID_ROWS, THIRD]);
        await lockApplied(conn);
        await user.click(screen.getByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        expect(within(dialog).getByRole('option', { name: /Alt.*in lobby K7QX2/ })).toBeDisabled();
        expect(within(dialog).getByRole('combobox', { name: 'Copy to' })).toHaveValue('3');
        await user.click(within(dialog).getByRole('button', { name: 'Copy roster' }));
        await waitFor(() =>
            expect(reducers.migrateRoster).toHaveBeenCalledWith({
                sourceAccountId: 1,
                targetAccountId: 3,
                mode: 'copy',
            }),
        );
    });

    // T-S14.5w fix pass (review M1, test gap 1): two tournament locks on one account, two notes with their own ids.
    it('two tournaments lock one account: two notes, unique ids, Delete described by the first; no duplicate key', async () => {
        const errors = vi.spyOn(console, 'error');
        const { conn } = lockSetup([
            tournamentLock(1, 'Spring Cup', 4),
            tournamentLock(1, 'Autumn Cup', 5),
        ]);
        await lockApplied(conn);
        const main = detailsOf('Main');
        expect(within(main).getByText('Registered in tournament Autumn Cup')).toBeInTheDocument();
        expect(within(main).getByText('Registered in tournament Spring Cup')).toBeInTheDocument();
        const ids = [...main.querySelectorAll('[id]')].map((el) => el.id);
        expect(new Set(ids).size).toBe(ids.length);
        const remove = within(main).getByRole('button', { name: 'Delete account' });
        expect(remove).toHaveAccessibleDescription(/Registered in tournament Autumn Cup/);
        expect(remove).not.toHaveAccessibleDescription(/Spring Cup/);
        expect(errors.mock.calls.some((args) => String(args[0]).includes('same key'))).toBe(false);
        errors.mockRestore();
    });

    // T-S14.5w fix pass (review L3): the lobby lock's line on the active account says what applies there.
    it('the lobby lock’s line: the active account cannot be switched away from; another account cannot be made active', async () => {
        const user = userEvent.setup();
        const active = lockSetup([lobbyLock(1)]);
        await lockApplied(active.conn);
        const main = detailsOf('Main');
        expect(
            within(main).getByText(
                'While you are in it, you can’t switch your active account away from this one, this account can’t be deleted or copied to or from, and its characters can’t be changed.',
            ),
        ).toBeInTheDocument();
        expect(within(main).queryByText(/can’t be made active/)).toBeNull();
        active.unmount();

        const other = lockSetup([lobbyLock(2)]);
        await lockApplied(other.conn);
        await user.click(screen.getByRole('radio', { name: /Alt/ }));
        expect(
            within(detailsOf('Alt')).getByText(
                'While you are in it, this account can’t be made active, deleted or copied to or from, and its characters can’t be changed.',
            ),
        ).toBeInTheDocument();
    });

    // T-S14.5w fix pass (review L5a, test gap 5): opened with every target locked, a lock that ends offers the target.
    it('copy dialog: every target locked at opening, then the lock ends: the account is chosen and the copy goes', async () => {
        const user = userEvent.setup();
        const { conn, reducers, viewMyLockedAccounts } = lockSetup([lobbyLock(2)]);
        await lockApplied(conn);
        await user.click(screen.getByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        expect(
            within(dialog).getByText(
                'Every other account is in a lobby right now, so there is no account to copy into. Leave the lobby first.',
            ),
        ).toBeInTheDocument();
        act(() => viewMyLockedAccounts.delete(viewMyLockedAccounts.rows[0] as MyLockedAccountRow));
        await waitFor(() =>
            expect(within(dialog).getByRole('combobox', { name: 'Copy to' })).toHaveValue('2'),
        );
        const confirm = within(dialog).getByRole('button', { name: 'Copy roster' });
        expect(confirm).not.toHaveAttribute('aria-disabled');
        expect(within(dialog).getByText(/^This adds .* to Alt/)).toBeInTheDocument();
        await user.click(confirm);
        await waitFor(() =>
            expect(reducers.migrateRoster).toHaveBeenCalledWith({
                sourceAccountId: 1,
                targetAccountId: 2,
                mode: 'copy',
            }),
        );
    });

    // T-S14.5w fix pass (review L5b, test gap 5): the chosen account becomes locked while the dialog is open.
    it('copy dialog: the chosen account becomes locked while open: held back with the reason, another can be picked', async () => {
        const user = userEvent.setup();
        const THIRD = row({ accountId: 3, displayLabel: 'Third', uid: '612345678' }, 'seele', 1);
        const { conn, reducers, viewMyLockedAccounts } = lockSetup([], [...GRID_ROWS, THIRD]);
        await lockApplied(conn);
        await user.click(screen.getByRole('button', { name: 'Copy roster to…' }));
        const dialog = screen.getByRole('dialog', { name: 'Copy a roster' });
        expect(within(dialog).getByRole('combobox', { name: 'Copy to' })).toHaveValue('2');
        act(() => viewMyLockedAccounts.insert(lobbyLock(2)));
        expect(
            await within(dialog).findByText(
                'Alt is in lobby K7QX2 now, so nothing can be copied into it. Pick another account, or leave the lobby first.',
            ),
        ).toBeInTheDocument();
        const confirm = within(dialog).getByRole('button', { name: 'Copy roster' });
        expect(confirm).toHaveAttribute('aria-disabled', 'true');
        await user.click(confirm);
        expect(reducers.migrateRoster).not.toHaveBeenCalled();
        await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Copy to' }), '3');
        expect(within(dialog).getByText(/^This adds .* to Third/)).toBeInTheDocument();
        await user.click(confirm);
        await waitFor(() =>
            expect(reducers.migrateRoster).toHaveBeenCalledWith({
                sourceAccountId: 1,
                targetAccountId: 3,
                mode: 'copy',
            }),
        );
    });

    // A233 item 12: the page's check stays before sending; the module's identical sentence shows when it comes back.
    it('create: the module’s own-UID refusal shows in the dialog as the module words it', async () => {
        const user = userEvent.setup();
        const { conn, reducers } = setup();
        reducers.createHsrAccount.mockRejectedValueOnce(
            new SenderError('You already have a game account with this UID.'),
        );
        await rosterApplied(conn);
        await user.click(await screen.findByRole('button', { name: 'New account' }));
        const dialog = screen.getByRole('dialog', { name: 'New game account' });
        await user.type(within(dialog).getByRole('textbox', { name: 'HSR UID' }), '612345678');
        await user.click(within(dialog).getByRole('button', { name: 'Add account' }));
        expect(
            await within(dialog).findByText('You already have a game account with this UID.'),
        ).toBeInTheDocument();
    });
});
