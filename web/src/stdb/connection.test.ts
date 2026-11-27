import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DbConnection } from '@bindings/index';
import { act, render } from '@testing-library/react';
import { createElement } from 'react';
import { SpacetimeDBProvider } from 'spacetimedb/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authStore, setAuthSnapshot } from '@/auth/authStore';
import type { StdbConnectionLike } from '@/stdb/types';
import { MockBuilder } from '@/test/mockConnection';
import { isRefusedToken, isUnreadableServerMessage, wireConnectionEvents } from './connection';
import { setCurrentConnection } from './connectionContext';
import {
    classifyFailure,
    connectionStatusStore,
    INVALID_SERVER_MESSAGE,
    MAINTENANCE_REFUSAL,
    pageReload,
    resetConnectionStatus,
    retryConnection,
    setConnectionStatus,
} from './connectionStatus';
import {
    HEALTHY_CONNECTION_MS,
    noteOutdatedReload,
    OUTDATED_REPEAT_WINDOW_MS,
} from './outdatedReload';
import { readStoredToken, storeToken } from './tokenStorage';

/*
 * The connection callbacks (M6 brief items 1 and 3): token storage, the status store and its
 * failure classification, driven by the mock builder.
 */

const KEY = 'wss://maincloud.spacetimedb.com/hsr-spacetimedb-test1/auth_token';
const status = () => connectionStatusStore.getSnapshot().status;
const USER = { ready: true, user: { id: 1, role: { tag: 'User' as const }, isGuest: false } };

let builder: MockBuilder;
beforeEach(() => {
    builder = wireConnectionEvents(new MockBuilder(), KEY);
});
afterEach(() => {
    setCurrentConnection(null);
    resetConnectionStatus();
    setAuthSnapshot({ ready: true });
    localStorage.clear();
    vi.restoreAllMocks();
});

describe('status store', () => {
    it('starts as connecting', () => {
        expect(status()).toEqual({ state: 'connecting' });
    });

    it('connect: connected, and the token is saved under the per-database key', () => {
        builder.connect('tok-1');
        expect(status()).toEqual({ state: 'connected' });
        expect(localStorage.getItem(KEY)).toBe('tok-1');
        expect(readStoredToken(KEY)).toBe('tok-1');
    });

    it('a drop the SDK retries is reconnecting, and the last auth snapshot is kept', () => {
        builder.connect('tok');
        setAuthSnapshot(USER);
        const before = authStore.getSnapshot();
        builder.disconnect(new Error('WebSocket closed (code 1006)'), 1);
        expect(status()).toEqual({
            state: 'reconnecting',
            reason: 'WebSocket closed (code 1006)',
        });
        // A failed retry attempt stays reconnecting.
        builder.connectError(new Error('WebSocket error'), 2);
        expect(status().state).toBe('reconnecting');
        expect(authStore.getSnapshot()).toBe(before);

        builder.automaticReconnect('tok');
        expect(status()).toEqual({ state: 'connected' });
    });

    it('a first connection that fails (no retry from the SDK) is failed/offline, auth not ready', () => {
        setAuthSnapshot(USER);
        builder.connectError(new Error('WebSocket error'));
        expect(status()).toEqual({
            state: 'failed',
            kind: 'offline',
            reason: 'WebSocket error',
            recovery: 'retry',
        });
        expect(authStore.getSnapshot()).toEqual({ ready: false });
    });

    it('a drop the SDK will not retry is failed', () => {
        builder.connect('tok');
        builder.disconnect(new Error('WebSocket closed (code 1008)'));
        expect(status()).toMatchObject({ state: 'failed', kind: 'offline' });
    });

    it('the module maintenance refusal is classified as maintenance', () => {
        builder.connectError(new Error(`WebSocket closed (code 1011: ${MAINTENANCE_REFUSAL})`));
        expect(status()).toMatchObject({ state: 'failed', kind: 'maintenance' });
    });

    it('the SDK closing the current connection itself (error on an applied subscription) is failed', () => {
        builder.connect('tok');
        // The SDK's own disconnect() sets isDisconnectRequested, like an app close; but the
        // connection is still the one the app is using.
        setCurrentConnection(builder.conn as unknown as StdbConnectionLike);
        builder.conn.isDisconnectRequested = true;
        builder.disconnect();
        expect(status()).toMatchObject({ state: 'failed', kind: 'offline', recovery: 'retry' });
        // Retry from there asks for a new connection.
        retryConnection();
        expect(status()).toEqual({ state: 'connecting' });
    });

    it('a close without an error after a failure keeps the first reason', () => {
        builder.connectError(new Error('first'));
        builder.disconnect();
        expect(status()).toMatchObject({ state: 'failed', reason: 'first' });
    });

    it('a close the app asked for (provider unmount) is not a failure', () => {
        builder.connect('tok');
        builder.conn.isDisconnectRequested = true;
        builder.disconnect();
        expect(status()).toEqual({ state: 'connected' });
    });

    it('Retry goes back to connecting and bumps the builder generation', () => {
        builder.connectError(new Error('WebSocket error'));
        const generation = connectionStatusStore.getSnapshot().generation;
        retryConnection();
        expect(status()).toEqual({ state: 'connecting' });
        expect(connectionStatusStore.getSnapshot().generation).toBe(generation + 1);
    });
});

describe('a stored token the server refuses', () => {
    /** The SDK's WebSocketTokenError (sdk/ws.ts): name and HTTP status of the token exchange. */
    function tokenError(status: number) {
        return Object.assign(new Error(`Failed to verify token: ${status} Unauthorized`), {
            name: 'WebSocketTokenError',
            status,
        });
    }

    it.each([401, 403])('%s: the token is deleted and Retry reloads the page', (code) => {
        localStorage.setItem(KEY, 'dead-token');
        const reload = vi.spyOn(pageReload, 'run').mockImplementation(() => {});
        builder.connectError(tokenError(code));
        expect(localStorage.getItem(KEY)).toBeNull();
        // The refused connection is closed, so the provider's manager does not rebuild it.
        expect(builder.conn.disconnects).toBe(1);
        expect(status()).toMatchObject({ state: 'failed', kind: 'offline', recovery: 'reload' });

        const generation = connectionStatusStore.getSnapshot().generation;
        retryConnection();
        expect(reload).toHaveBeenCalledTimes(1);
        expect(connectionStatusStore.getSnapshot().generation).toBe(generation);
    });

    it('another token exchange status (500) keeps the token and Retry builds again', () => {
        localStorage.setItem(KEY, 'tok');
        builder.connectError(tokenError(500));
        expect(localStorage.getItem(KEY)).toBe('tok');
        expect(builder.conn.disconnects).toBe(0);
        expect(status()).toMatchObject({ state: 'failed', recovery: 'retry' });
    });

    it('isRefusedToken needs the SDK error name and a 401 or 403 status', () => {
        expect(isRefusedToken(tokenError(401))).toBe(true);
        expect(isRefusedToken(Object.assign(new Error('x'), { status: 401 }))).toBe(false);
        expect(isRefusedToken(new Error('Failed to verify token: 401'))).toBe(false);
    });
});

/*
 * UPG1 (SpacetimeDB 2.16.3): a server message the SDK cannot decode or apply ends the connection
 * with "Invalid server message" and no SDK retry. The tab's code is out of date: the "new version"
 * splash (`kind: 'outdated'`, user ruling 2026-11-27) whose action reloads, and the connection
 * closed so the provider's manager stops rebuilding it.
 */
/** The SDK's WebSocketProtocolError (not exported, no name of its own): an Error with this text. */
const unreadable = () =>
    new Error(INVALID_SERVER_MESSAGE, { cause: new RangeError('Tried to read 8 bytes') });

describe('a server message this build cannot read', () => {
    it('after the handshake (onDisconnect): failed, Retry reloads, the connection is closed', () => {
        const reload = vi.spyOn(pageReload, 'run').mockImplementation(() => {});
        builder.connect('tok');
        setAuthSnapshot(USER);
        builder.disconnect(unreadable());
        expect(status()).toEqual({
            state: 'failed',
            kind: 'outdated',
            reason: INVALID_SERVER_MESSAGE,
            recovery: 'reload',
        });
        expect(authStore.getSnapshot()).toEqual({ ready: false });
        expect(builder.conn.disconnects).toBe(1);
        // The token stays: the identity is fine, only the code is old.
        expect(localStorage.getItem(KEY)).toBe('tok');

        const generation = connectionStatusStore.getSnapshot().generation;
        retryConnection();
        expect(reload).toHaveBeenCalledTimes(1);
        expect(connectionStatusStore.getSnapshot().generation).toBe(generation);
    });

    it('during the handshake (onConnectError): the same reload failure and close', () => {
        builder.connectError(unreadable());
        expect(status()).toMatchObject({ state: 'failed', kind: 'outdated', recovery: 'reload' });
        expect(builder.conn.disconnects).toBe(1);
    });

    it("the SDK's second close report (no error, after the app's close) keeps the reload failure", () => {
        builder.connect('tok');
        // Still the app's current connection, so the close is not "closed by the app".
        setCurrentConnection(builder.conn as unknown as StdbConnectionLike);
        builder.disconnect(unreadable());
        builder.disconnect();
        expect(status()).toMatchObject({
            state: 'failed',
            kind: 'outdated',
            reason: INVALID_SERVER_MESSAGE,
            recovery: 'reload',
        });
        expect(builder.conn.disconnects).toBe(1);
    });

    it('a protocol close code (same SDK class, other text) and a retried drop keep Retry as it was', () => {
        builder.connect('tok');
        builder.disconnect(new Error('WebSocket closed (code 1008)'));
        expect(status()).toMatchObject({ state: 'failed', recovery: 'retry' });
        expect(builder.conn.disconnects).toBe(0);
        // A drop the SDK retries is never this case, whatever the text.
        resetConnectionStatus();
        builder.connect('tok');
        builder.disconnect(unreadable(), 1);
        expect(status()).toMatchObject({ state: 'reconnecting' });
        expect(builder.conn.disconnects).toBe(0);
    });

    it('isUnreadableServerMessage matches the exact SDK text only', () => {
        expect(isUnreadableServerMessage(unreadable())).toBe(true);
        expect(isUnreadableServerMessage(new Error('Invalid server message!'))).toBe(false);
        expect(isUnreadableServerMessage(INVALID_SERVER_MESSAGE)).toBe(false);
        expect(isUnreadableServerMessage(undefined)).toBe(false);
    });

    it('the text is the one the installed SDK throws (re-check on every SDK upgrade)', () => {
        const sdk = [
            join(process.cwd(), 'node_modules', 'spacetimedb'),
            join(process.cwd(), '..', 'node_modules', 'spacetimedb'),
        ].find((d) => existsSync(join(d, 'package.json'))) as string;
        const source = readFileSync(join(sdk, 'src', 'sdk', 'db_connection_impl.ts'), 'utf8');
        expect(source).toContain(`new WebSocketProtocolError('${INVALID_SERVER_MESSAGE}'`);
        // No name of its own and not exported: the message is the only way to recognise it.
        expect(source).toContain('class WebSocketProtocolError extends Error {}');
    });
});

/*
 * UPG1 review S1 (orchestrator's choice, for the user to rule on): the SDK gives the same text for
 * a server fault, so the same error again soon after a Reload from the out-of-date screen is not
 * this tab's code: the offline screen with Retry, and from then on in that tab an ordinary
 * failure. A per-tab marker (`outdatedReload.ts`), cleared after a lasting healthy connection.
 */
describe('the same unreadable message after a Reload from the out-of-date screen', () => {
    const T0 = Date.UTC(2026, 10, 27, 12);
    let reload: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        vi.useFakeTimers({ now: T0 });
        reload = vi.spyOn(pageReload, 'run').mockImplementation(() => {});
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    /** The out-of-date screen and its Reload; then the reloaded page (sessionStorage kept). */
    function reloadFromOutdated(): void {
        builder.connect('tok');
        builder.disconnect(unreadable());
        expect(status()).toMatchObject({ kind: 'outdated', recovery: 'reload' });
        retryConnection();
        expect(reload).toHaveBeenCalledTimes(1);
        builder = wireConnectionEvents(new MockBuilder(), KEY);
        setConnectionStatus({ state: 'connecting' });
    }

    const OFFLINE = {
        state: 'failed',
        kind: 'offline',
        reason: INVALID_SERVER_MESSAGE,
        recovery: 'retry',
    };

    it('within the window: the offline screen with Retry, and the connection is not closed', () => {
        reloadFromOutdated();
        vi.advanceTimersByTime(30_000);
        builder.connect('tok');
        builder.disconnect(unreadable());
        expect(status()).toEqual(OFFLINE);
        // Left to the provider's manager, which rebuilds as after any other failure.
        expect(builder.conn.disconnects).toBe(0);
        const generation = connectionStatusStore.getSnapshot().generation;
        retryConnection();
        expect(status()).toEqual({ state: 'connecting' });
        expect(connectionStatusStore.getSnapshot().generation).toBe(generation + 1);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('from then on in this tab, also during the handshake and long after: as any failure', () => {
        reloadFromOutdated();
        builder.connectError(unreadable());
        expect(status()).toEqual(OFFLINE);
        vi.advanceTimersByTime(3 * OUTDATED_REPEAT_WINDOW_MS);
        retryConnection();
        builder.connect('tok');
        builder.disconnect(unreadable());
        expect(status()).toEqual(OFFLINE);
        expect(builder.conn.disconnects).toBe(0);
    });

    it('later than the window after the Reload: the out-of-date screen again', () => {
        reloadFromOutdated();
        vi.advanceTimersByTime(OUTDATED_REPEAT_WINDOW_MS + 1);
        builder.connectError(unreadable());
        expect(status()).toMatchObject({ kind: 'outdated', recovery: 'reload' });
        expect(builder.conn.disconnects).toBe(1);
    });

    it('a connection that drops before HEALTHY_CONNECTION_MS keeps the marker', () => {
        reloadFromOutdated();
        builder.connect('tok');
        vi.advanceTimersByTime(HEALTHY_CONNECTION_MS - 1);
        // A drop the SDK retries stops the count; the reconnect starts it again.
        builder.disconnect(new Error('WebSocket closed (code 1006)'), 1);
        builder.automaticReconnect('tok');
        vi.advanceTimersByTime(HEALTHY_CONNECTION_MS - 1);
        builder.disconnect(unreadable());
        expect(status()).toEqual(OFFLINE);
    });

    it('a connection up for HEALTHY_CONNECTION_MS clears the marker: the out-of-date screen again', () => {
        reloadFromOutdated();
        builder.connectError(unreadable());
        expect(status()).toEqual(OFFLINE);
        retryConnection();
        builder.connect('tok');
        vi.advanceTimersByTime(HEALTHY_CONNECTION_MS);
        builder.disconnect(unreadable());
        expect(status()).toMatchObject({ kind: 'outdated', recovery: 'reload' });
        expect(builder.conn.disconnects).toBe(1);
    });

    it('the Reload after a refused token does not mark the tab', () => {
        setConnectionStatus({ state: 'failed', kind: 'offline', reason: 'x', recovery: 'reload' });
        retryConnection();
        expect(reload).toHaveBeenCalledTimes(1);
        setConnectionStatus({ state: 'connecting' });
        builder.connectError(unreadable());
        expect(status()).toMatchObject({ kind: 'outdated', recovery: 'reload' });
    });

    it('blocked storage: nothing throws, and the rule holds for the page from memory', () => {
        for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
            vi.spyOn(Storage.prototype, method).mockImplementation(() => {
                throw new DOMException('blocked', 'SecurityError');
            });
        }
        reloadFromOutdated();
        builder.connect('tok');
        builder.disconnect(unreadable());
        expect(status()).toEqual(OFFLINE);
    });
});

/*
 * UPG1 review S3: what stops the rebuild loop, with the installed SDK's own pieces: the generated
 * `DbConnection` builder, the SDK's React provider and the connection manager inside it, over a
 * socket double (`withWSFn`; no network). It pins the two SDK facts the out-of-date branch relies
 * on: our callback runs before the manager's, and a connection the app closed is dropped without
 * a rebuild (`connection_manager.ts` `#scheduleRebuild`, `isDisconnectRequested`). The repeat
 * after a Reload is the control: there the connection is left open and the manager rebuilds.
 */
describe('the real connection manager and an unreadable server message', () => {
    type SocketFactory = Parameters<ReturnType<typeof DbConnection.builder>['withWSFn']>[0];

    /** The SDK's socket shape (`WebSocketAdapter`); no subprotocol, so the SDK reads v2 frames. */
    class FakeSocket {
        readonly protocol = '';
        readyState = 1;
        onopen: () => void = () => {};
        onmessage: (msg: { data: Uint8Array }) => void = () => {};
        onclose: (event: unknown) => void = () => {};
        onerror: (event: unknown) => void = () => {};
        send(): void {}
        close(): void {
            this.readyState = 3;
        }
    }

    /** A v2 `ServerMessage` `InitialConnection` (tag 0, zero identity and connection id, the token). */
    function initialConnection(token: string): Uint8Array {
        const text = new TextEncoder().encode(token);
        const bytes = new Uint8Array(1 + 32 + 16 + 4 + text.length);
        new DataView(bytes.buffer).setUint32(1 + 32 + 16, text.length, true);
        bytes.set(text, 1 + 32 + 16 + 4);
        return bytes;
    }
    /** No bytes at all: the SDK cannot decode it ("Invalid server message"). */
    const UNREADABLE = new Uint8Array(0);

    let attempts: number;
    let sockets: FakeSocket[];
    let unmount: () => void;
    let serial = 0;

    beforeEach(() => {
        vi.useFakeTimers({ now: Date.UTC(2026, 10, 27, 12) });
        // The SDK's own logger (console.log) reports the failures on purpose.
        vi.spyOn(console, 'log').mockImplementation(() => {});
        attempts = 0;
        sockets = [];
        unmount = () => {};
    });
    afterEach(async () => {
        unmount();
        // The manager closes a released connection 0 ms later.
        await act(() => vi.advanceTimersByTimeAsync(1));
        vi.useRealTimers();
    });

    /** Mounts the SDK provider with the app's wiring on a fresh key; resolves once the socket is open. */
    async function mount(): Promise<FakeSocket> {
        serial += 1;
        const open = (async () => {
            attempts += 1;
            const socket = new FakeSocket();
            sockets.push(socket);
            return socket;
        }) as unknown as SocketFactory;
        const connectionBuilder = wireConnectionEvents(
            DbConnection.builder()
                .withUri(`ws://manager-test-${serial}.invalid`)
                .withDatabaseName('manager-test')
                .withWSFn(open),
            KEY,
        );
        ({ unmount } = render(createElement(SpacetimeDBProvider, { connectionBuilder })));
        await act(() => vi.advanceTimersByTimeAsync(0));
        const socket = sockets[0];
        if (!socket) throw new Error('the SDK opened no socket');
        act(() => socket.onopen());
        return socket;
    }

    const send = (socket: FakeSocket, data: Uint8Array) => act(() => socket.onmessage({ data }));
    const waitOneMinute = () => act(() => vi.advanceTimersByTimeAsync(60_000));

    it('after the handshake: the out-of-date screen, and no rebuild', async () => {
        const socket = await mount();
        send(socket, initialConnection('tok-real'));
        expect(status()).toEqual({ state: 'connected' });
        send(socket, UNREADABLE);
        expect(status()).toMatchObject({ kind: 'outdated', recovery: 'reload' });
        await waitOneMinute();
        expect(attempts).toBe(1);
    });

    it('during the handshake: the out-of-date screen, and no rebuild', async () => {
        const socket = await mount();
        send(socket, UNREADABLE);
        expect(status()).toMatchObject({ kind: 'outdated', recovery: 'reload' });
        await waitOneMinute();
        expect(attempts).toBe(1);
    });

    it('control: the repeat after a Reload is left open, and the manager rebuilds after 1 s', async () => {
        noteOutdatedReload();
        const socket = await mount();
        send(socket, UNREADABLE);
        expect(status()).toMatchObject({ kind: 'offline', recovery: 'retry' });
        await act(() => vi.advanceTimersByTimeAsync(999));
        expect(attempts).toBe(1);
        await act(() => vi.advanceTimersByTimeAsync(1));
        expect(attempts).toBe(2);
    });
});

describe('a throw in our own code inside a lifecycle callback (the guard)', () => {
    it('does not reach the SDK; the token and the status are still written', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        let throws = true;
        const stop = connectionStatusStore.subscribe(() => {
            if (throws) {
                throws = false;
                throw new Error('listener bug');
            }
        });
        try {
            expect(() => builder.connect('tok')).not.toThrow();
            expect(localStorage.getItem(KEY)).toBe('tok');
            expect(status()).toEqual({ state: 'connected' });
            expect(log).toHaveBeenCalledWith('[stdb] onConnect threw', expect.any(Error));
        } finally {
            stop();
        }
    });

    it('onDisconnect and onConnectError are guarded too', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const stop = connectionStatusStore.subscribe(() => {
            throw new Error('listener bug');
        });
        try {
            builder.connect('tok');
            expect(() => builder.disconnect(new Error('gone'), 1)).not.toThrow();
            expect(() => builder.connectError(new Error('down'))).not.toThrow();
            expect(status()).toMatchObject({ state: 'failed', reason: 'down' });
        } finally {
            stop();
        }
    });
});

describe('auth on failure', () => {
    it('does not publish a new not-ready snapshot when auth is already not ready', () => {
        setAuthSnapshot({ ready: false });
        const before = authStore.getSnapshot();
        builder.connectError(new Error('one'));
        builder.connectError(new Error('two'));
        expect(authStore.getSnapshot()).toBe(before);
    });
});

describe('classifyFailure', () => {
    it.each([
        ['the exact refusal', new Error(MAINTENANCE_REFUSAL), 'maintenance'],
        [
            'the refusal as a cause',
            new Error('Failed', { cause: new Error(MAINTENANCE_REFUSAL) }),
            'maintenance',
        ],
        ['the refusal as a string', MAINTENANCE_REFUSAL, 'maintenance'],
        ['a network error', new Error('WebSocket error'), 'offline'],
        [
            'the reducer maintenance text (not a connect refusal)',
            new Error('The site is in maintenance. Please try again later.'),
            'offline',
        ],
        ['nothing', undefined, 'offline'],
    ])('%s is %s', (_label, error, kind) => {
        expect(classifyFailure(error)).toBe(kind);
    });
});

describe('token storage', () => {
    it('never stores an empty token, and an empty stored value reads as none', () => {
        storeToken(KEY, '');
        expect(localStorage.getItem(KEY)).toBeNull();
        localStorage.setItem(KEY, '');
        expect(readStoredToken(KEY)).toBeUndefined();
        builder.connect('');
        expect(localStorage.getItem(KEY)).toBe('');
    });

    it('blocked storage: reading gives no token and saving does not throw', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new DOMException('blocked', 'SecurityError');
        });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('blocked', 'SecurityError');
        });
        expect(readStoredToken(KEY)).toBeUndefined();
        expect(() => storeToken(KEY, 'tok')).not.toThrow();
        // And a connect still reports connected.
        builder.connect('tok');
        expect(status()).toEqual({ state: 'connected' });
    });
});
