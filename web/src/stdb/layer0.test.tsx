import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authStore, setAuthSnapshot } from '@/auth/authStore';
import { MockConnection, MockTable, profileRow } from '@/test/mockConnection';
import { connectionStatusStore, resetConnectionStatus } from './connectionStatus';
import { LAYER0_QUERIES, profileToAuth, startLayer0, useMyLobbies } from './layer0';

/*
 * Layer 0 (docs/frontend/subscriptions.md Decision 6) and the auth mapping from view_my_profile
 * (M6 brief item 4), driven by the mock connection.
 */

let conn: MockConnection;
let stop: (() => void) | undefined;

beforeEach(() => {
    conn = new MockConnection();
    setAuthSnapshot({ ready: false });
});
afterEach(() => {
    stop?.();
    stop = undefined;
    setAuthSnapshot({ ready: true });
    resetConnectionStatus();
    vi.restoreAllMocks();
});

const auth = () => authStore.getSnapshot();

describe('profileToAuth', () => {
    it('no row is a ready visitor', () => {
        expect(profileToAuth([])).toEqual({ ready: true });
    });

    // S14.1: the user also carries the display name (the bar's account area).
    it('a row is a ready user with the numeric id, role, guest flag and display name of the row', () => {
        const row = profileRow({ id: 42, role: { tag: 'Moderator' }, isGuest: true });
        expect(profileToAuth([row])).toEqual({
            ready: true,
            user: { id: 42, role: { tag: 'Moderator' }, isGuest: true, displayName: 'Kafka' },
        });
        expect(typeof profileToAuth([row]).user?.id).toBe('number');
    });
});

describe('startLayer0', () => {
    it('subscribes view_my_profile and view_my_lobbies, one subscription each, nothing else', () => {
        stop = startLayer0(conn);
        expect(conn.liveQueries()).toEqual([LAYER0_QUERIES.profile, LAYER0_QUERIES.lobbies]);
        expect(LAYER0_QUERIES.profile).toBe('SELECT * FROM "view_my_profile"');
        expect(LAYER0_QUERIES.lobbies).toBe('SELECT * FROM "view_my_lobbies"');
    });

    // SUS2: the generated connection has `view_my_suspension`, the third Layer 0 subscription
    // (the shared double above predates it; the suspension behaviour is in suspension.test.tsx).
    it('SUS2: with the suspension view, subscribes it too, one subscription each, nothing else', () => {
        Object.assign(conn.db, { viewMySuspension: new MockTable() });
        stop = startLayer0(conn);
        expect(conn.liveQueries()).toEqual([
            LAYER0_QUERIES.profile,
            LAYER0_QUERIES.lobbies,
            LAYER0_QUERIES.suspension,
        ]);
        expect(LAYER0_QUERIES.suspension).toBe('SELECT * FROM "view_my_suspension"');
    });

    it('stays not ready before the first result, even if a row event arrives early', () => {
        stop = startLayer0(conn);
        conn.db.viewMyProfile.insert(profileRow());
        expect(auth()).toEqual({ ready: false });
    });

    it('applied with no row: a ready visitor', () => {
        stop = startLayer0(conn);
        conn.apply(LAYER0_QUERIES.profile);
        expect(auth()).toEqual({ ready: true });
    });

    it('applied with a row: a ready user', () => {
        stop = startLayer0(conn);
        conn.db.viewMyProfile.seed(profileRow({ id: 9, role: { tag: 'Admin' } }));
        conn.apply(LAYER0_QUERIES.profile);
        expect(auth()).toEqual({
            ready: true,
            user: { id: 9, role: { tag: 'Admin' }, isGuest: false, displayName: 'Kafka' },
        });
    });

    it('follows the row afterwards: sign-in insert, role update, deletion', () => {
        stop = startLayer0(conn);
        conn.apply(LAYER0_QUERIES.profile);
        expect(auth().user).toBeUndefined();

        const guest = profileRow({ id: 3, isGuest: true });
        conn.db.viewMyProfile.insert(guest);
        expect(auth()).toEqual({
            ready: true,
            user: { id: 3, role: { tag: 'User' }, isGuest: true, displayName: 'Kafka' },
        });

        const promoted = { ...guest, isGuest: false, role: { tag: 'Moderator' as const } };
        conn.db.viewMyProfile.update(guest, promoted);
        expect(auth().user).toEqual({
            id: 3,
            role: { tag: 'Moderator' },
            isGuest: false,
            displayName: 'Kafka',
        });

        conn.db.viewMyProfile.delete(promoted);
        expect(auth()).toEqual({ ready: true });
    });

    it('keeps the same snapshot object when a row change does not touch id, role, guest flag or display name', () => {
        stop = startLayer0(conn);
        const row = profileRow();
        conn.db.viewMyProfile.seed(row);
        conn.apply(LAYER0_QUERIES.profile);
        const before = auth();
        // S14.1: the display name is now part of the snapshot (renamed below), so an unshown
        // field stands in here.
        conn.db.viewMyProfile.update(row, { ...row, avatarCharacterName: 'himeko' });
        expect(auth()).toBe(before);
    });

    it('S14.1: a display name change gives a new snapshot with the new name', () => {
        stop = startLayer0(conn);
        const row = profileRow();
        conn.db.viewMyProfile.seed(row);
        conn.apply(LAYER0_QUERIES.profile);
        const before = auth();
        conn.db.viewMyProfile.update(row, { ...row, displayName: 'Renamed' });
        expect(auth()).not.toBe(before);
        expect(auth().user?.displayName).toBe('Renamed');
    });

    it('a second applied (a replay after a reconnect) keeps the mapping and subscribes nothing new', () => {
        stop = startLayer0(conn);
        const row = profileRow({ id: 4 });
        conn.db.viewMyProfile.seed(row);
        conn.apply(LAYER0_QUERIES.profile);
        const before = auth();
        conn.apply(LAYER0_QUERIES.profile);
        expect(auth()).toBe(before);
        // The replay brings a changed row: the store follows.
        conn.db.viewMyProfile.rows = [{ ...row, role: { tag: 'Admin' } }];
        conn.apply(LAYER0_QUERIES.profile);
        expect(auth().user?.role).toEqual({ tag: 'Admin' });
        expect(conn.subscriptions).toHaveLength(2);
    });

    it.each([
        ['view_my_profile', LAYER0_QUERIES.profile],
        ['view_my_lobbies', LAYER0_QUERIES.lobbies],
    ])(
        'a %s subscription error is a connection failure: failed, auth not ready, connection closed',
        async (_view, query) => {
            stop = startLayer0(conn);
            conn.db.viewMyProfile.seed(profileRow());
            conn.apply(LAYER0_QUERIES.profile);
            expect(auth().user).toBeDefined();

            conn.live()
                .find((s) => s.query === query)
                ?.fail('no such view');
            expect(connectionStatusStore.getSnapshot().status).toEqual({
                state: 'failed',
                kind: 'offline',
                reason: 'no such view',
                recovery: 'retry',
            });
            expect(auth()).toEqual({ ready: false });
            // Closed after the SDK's callback returns, so the provider builds anew on Retry.
            expect(conn.disconnects).toBe(0);
            await Promise.resolve();
            expect(conn.disconnects).toBe(1);
        },
    );

    it('a failed replay of view_my_profile, then the delete of its row: auth stays not ready', () => {
        stop = startLayer0(conn);
        const row = profileRow();
        conn.db.viewMyProfile.seed(row);
        conn.applyAll();
        conn.live()[0]?.fail('view gone', () => conn.db.viewMyProfile.delete(row));
        expect(auth()).toEqual({ ready: false });
    });

    it('two Layer 0 errors in one frame: the first reason stays, one close', async () => {
        stop = startLayer0(conn);
        conn.live()[0]?.fail('first');
        conn.live()[0]?.fail('second');
        expect(connectionStatusStore.getSnapshot().status).toMatchObject({ reason: 'first' });
        await Promise.resolve();
        expect(conn.disconnects).toBe(1);
    });

    it('a cleanup between the error and its microtask: the connection is not closed', async () => {
        stop = startLayer0(conn);
        conn.live()[0]?.fail('boom');
        stop();
        stop = undefined;
        await Promise.resolve();
        expect(conn.disconnects).toBe(0);
    });

    it('an error that arrives after the cleanup is ignored', async () => {
        stop = startLayer0(conn);
        const handle = conn.subscriptions[0];
        stop();
        stop = undefined;
        handle?.fail('late');
        await Promise.resolve();
        expect(connectionStatusStore.getSnapshot().status).toEqual({ state: 'connecting' });
        expect(conn.disconnects).toBe(0);
    });

    it('with a delayed unsubscribe end, a late result after the cleanup does not touch auth', () => {
        conn.delayEnd = true;
        stop = startLayer0(conn);
        stop();
        stop = undefined;
        expect(conn.subscriptions.every((s) => s.unsubscribed && !s.ended)).toBe(true);
        setAuthSnapshot({ ready: false });
        conn.db.viewMyProfile.seed(profileRow());
        conn.subscriptions[0]?.apply();
        expect(auth()).toEqual({ ready: false });
    });

    // UPG1 (SpacetimeDB 2.16.3, study question 1): Layer 0's callbacks go through the guard. A throw
    // in our own code while Layer 0 applies a result never reaches the SDK, and it is treated like a
    // failed Layer 0 subscription: the app no longer knows who the viewer is.
    describe('a throw in our own code inside a Layer 0 callback', () => {
        /** An auth store listener that throws once (a bug in a page's waiter, say). */
        function throwOnceOnAuthChange() {
            let armed = true;
            return authStore.subscribe(() => {
                if (!armed) return;
                armed = false;
                throw new Error('waiter bug');
            });
        }

        it('in onApplied: nothing escapes, failed with the thrown reason, connection closed', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            stop = startLayer0(conn);
            conn.db.viewMyProfile.seed(profileRow());
            const unsubscribe = throwOnceOnAuthChange();
            try {
                expect(() => conn.apply(LAYER0_QUERIES.profile)).not.toThrow();
            } finally {
                unsubscribe();
            }
            expect(connectionStatusStore.getSnapshot().status).toEqual({
                state: 'failed',
                kind: 'offline',
                reason: 'waiter bug',
                recovery: 'retry',
            });
            expect(auth()).toEqual({ ready: false });
            // Closed after the SDK's callback returns, as for a subscription error.
            expect(conn.disconnects).toBe(0);
            await Promise.resolve();
            expect(conn.disconnects).toBe(1);
        });

        it('in a row callback: the same failure; later rows change nothing', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            stop = startLayer0(conn);
            conn.apply(LAYER0_QUERIES.profile);
            expect(auth()).toEqual({ ready: true });
            const unsubscribe = throwOnceOnAuthChange();
            try {
                expect(() => conn.db.viewMyProfile.insert(profileRow())).not.toThrow();
            } finally {
                unsubscribe();
            }
            expect(connectionStatusStore.getSnapshot().status).toMatchObject({
                state: 'failed',
                reason: 'waiter bug',
            });
            conn.db.viewMyProfile.insert(profileRow({ id: 2 }));
            expect(auth()).toEqual({ ready: false });
            await Promise.resolve();
            expect(conn.disconnects).toBe(1);
        });
    });

    it('the cleanup unsubscribes both handles and removes every row callback', () => {
        stop = startLayer0(conn);
        conn.apply(LAYER0_QUERIES.profile);
        stop();
        stop = undefined;
        expect(conn.live()).toHaveLength(0);
        expect(conn.db.viewMyProfile.listenerCount).toBe(0);
        expect(conn.db.viewMyLobbies.listenerCount).toBe(0);
        // A late row event no longer reaches the auth store.
        conn.db.viewMyProfile.insert(profileRow());
        expect(auth()).toEqual({ ready: true });
    });
});

describe('useMyLobbies', () => {
    const lobby = {
        id: 5,
        joinCode: 'ABCD',
        name: 'Scrim',
        stage: { tag: 'Waiting' },
        isAway: false,
    } as const;

    it('is empty until applied, then holds the view rows and follows changes; cleared on stop', () => {
        const { result } = renderHook(() => useMyLobbies());
        expect(result.current).toEqual([]);

        stop = startLayer0(conn);
        conn.db.viewMyLobbies.seed(lobby);
        act(() => conn.apply(LAYER0_QUERIES.lobbies));
        expect(result.current).toEqual([lobby]);

        const away = { ...lobby, isAway: true };
        act(() => conn.db.viewMyLobbies.update(lobby, away));
        expect(result.current).toEqual([away]);

        act(() => {
            stop?.();
            stop = undefined;
        });
        expect(result.current).toEqual([]);
    });
});
