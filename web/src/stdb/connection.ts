import { DbConnection, type DbConnectionBuilder } from '@bindings/index';
import type { BrowserEnv } from '@shared/stdb-targets';
import { getCurrentConnection } from './connectionContext';
import {
    connectionStatusStore,
    describeError,
    failConnection,
    INVALID_SERVER_MESSAGE,
    setConnectionStatus,
} from './connectionStatus';
import { guarded } from './guard';
import { isRepeatAfterReload } from './outdatedReload';
import { deleteStoredToken, readStoredToken, storeToken } from './tokenStorage';

const getStatus = () => connectionStatusStore.getSnapshot().status;

/*
 * The one `DbConnection` builder of the app. The React provider (`StdbProvider.tsx`) builds the
 * connection from it, forces automatic reconnection on it and replays every registered
 * subscription after a reconnect (spacetimedb 2.16.3 `sdk/connection_manager.ts`,
 * `sdk/db_connection_impl.ts` `#replaySubscriptions`); nothing here reconnects by itself.
 */

/**
 * True for the SDK's "Invalid server message" ending (`INVALID_SERVER_MESSAGE`, 2.16.1+): usually
 * the module now sends data this tab's generated bindings cannot read, so the tab's code is out of
 * date (a server fault gives the same text: `outdatedReload.ts`). The SDK ends the connection and
 * does not retry. Its class (`WebSocketProtocolError`) is not
 * exported and has no name of its own, so the message is what identifies it. The same class with a
 * "WebSocket closed (code ...)" message (close codes 1002, 1003, 1007, 1008) is not this case.
 */
export function isUnreadableServerMessage(error: unknown): boolean {
    return error instanceof Error && error.message === INVALID_SERVER_MESSAGE;
}

/**
 * True when the server refused the stored token at the token exchange
 * (`POST /v1/identity/websocket-token` answered 401 or 403). The SDK's `WebSocketTokenError`
 * (`sdk/ws.ts`) is not exported, so it is recognised by its `name` and numeric `status`.
 */
export function isRefusedToken(error: unknown): boolean {
    if (!(error instanceof Error) || error.name !== 'WebSocketTokenError') return false;
    const status = (error as { status?: unknown }).status;
    return status === 401 || status === 403;
}

/** Closes the SDK connection behind an event context (the context is the connection itself). */
function closeConnection(ctx: unknown): void {
    const disconnect = (ctx as { disconnect?: unknown } | null)?.disconnect;
    if (typeof disconnect === 'function') disconnect.call(ctx);
}

/** The builder callbacks the app uses; the generated builder and the test double both have them. */
export interface ConnectionEventsLike {
    onConnect(cb: (conn: unknown, identity: unknown, token: string) => void): unknown;
    onAutomaticReconnect(cb: (conn: unknown, identity: unknown, token: string) => void): unknown;
    onConnectError(
        cb: (ctx: unknown, error: Error, nextAttempt?: number, nextDelayMs?: number) => void,
    ): unknown;
    onDisconnect(
        cb: (ctx: unknown, error?: Error, nextAttempt?: number, nextDelayMs?: number) => void,
    ): unknown;
}

/**
 * True when the app itself closed this connection: the provider's manager calls `disconnect()`
 * 0 ms after the provider let go of it, by which time `ConnectionScope` has already cleared the
 * current connection. The SDK also calls `disconnect()` on itself (a `SubscriptionError` for an
 * applied subscription, `db_connection_impl.ts`); then the connection is still the current one
 * (this callback runs before the manager's own, which drops it), so that is a failure.
 */
function closedByApp(ctx: unknown): boolean {
    const requested =
        typeof ctx === 'object' &&
        ctx !== null &&
        (ctx as { isDisconnectRequested?: unknown }).isDisconnectRequested === true;
    return requested && getCurrentConnection() !== ctx;
}

/**
 * A tab whose code is out of date (an unreadable server message): the "new version" splash
 * (`kind: 'outdated'`, `OutdatedPage`) whose action reloads the page, which fetches the current
 * build. The connection is closed so the provider's manager stops rebuilding it: every rebuild
 * would download Layer 0 and the reference set again and fail the same way. This callback runs
 * before the manager's, and a connection the app asked to close is dropped without a rebuild
 * (`connection_manager.ts` `#scheduleRebuild`).
 *
 * The same error again soon after a Reload from that splash is not this tab's code (a server
 * fault gives the same text, `outdatedReload.ts`): an ordinary failure, the offline splash with
 * Retry, and the connection is left to the manager's rebuilds like any other failure.
 */
function failOutOfDate(ctx: unknown, error: Error): void {
    if (isRepeatAfterReload()) {
        failConnection(error);
        return;
    }
    failConnection(error, 'reload', 'outdated');
    closeConnection(ctx);
}

/**
 * Maps the SDK's lifecycle callbacks onto the status store and saves the token. A defined
 * `nextAttempt` means the SDK is retrying inside the same connection (`reconnecting`); undefined
 * means it will not retry this connection (`failed`). Each callback goes through the guard
 * (`guard.ts`): a throw in a status listener is logged in dev and does not reach the SDK.
 */
export function wireConnectionEvents<B extends ConnectionEventsLike>(
    builder: B,
    tokenStorageKey: string,
): B {
    const connected = guarded('onConnect', (_conn: unknown, _identity: unknown, token: string) => {
        storeToken(tokenStorageKey, token);
        setConnectionStatus({ state: 'connected' });
    });
    builder.onConnect(connected);
    builder.onAutomaticReconnect(connected);
    builder.onConnectError(
        guarded('onConnectError', (ctx: unknown, error: Error, nextAttempt?: number) => {
            // Defensive only: in SDK 2.15.0 and 2.16.3 `connectError` is never emitted for a
            // connection the app closed (`disconnect()` ends it first, and every later attempt
            // path returns early on `#connectionEnded`), so this branch is unreachable today and
            // is not tested.
            if (closedByApp(ctx)) return;
            if (nextAttempt !== undefined) {
                setConnectionStatus({
                    state: 'reconnecting',
                    reason: describeError(error, 'Reconnect failed'),
                });
            } else if (isRefusedToken(error)) {
                // The stored token is dead; the provider's manager keeps it for its rebuilds, so
                // only a reload (which reads the now empty key) gets a fresh anonymous identity.
                deleteStoredToken(tokenStorageKey);
                failConnection(error, 'reload');
                // Stop the provider's manager from rebuilding with the dead token every 1 to 30 s
                // while the tab sits on the splash: this callback runs before the manager's, and a
                // connection the app asked to close is dropped without a rebuild
                // (`connection_manager.ts` `#scheduleRebuild`). The manager's own connectError
                // handler then finds no current connection and does nothing.
                closeConnection(ctx);
            } else if (isUnreadableServerMessage(error)) {
                // Before the handshake finished (the SDK reports it here, not on disconnect).
                failOutOfDate(ctx, error);
            } else failConnection(error);
        }),
    );
    builder.onDisconnect(
        guarded('onDisconnect', (ctx: unknown, error?: Error, nextAttempt?: number) => {
            if (closedByApp(ctx)) return;
            if (nextAttempt !== undefined) {
                setConnectionStatus({
                    state: 'reconnecting',
                    reason: describeError(error, 'Connection lost'),
                });
            } else if (error && isUnreadableServerMessage(error)) {
                // `closeConnection` makes the SDK report the close once more, without an error:
                // the branch below then keeps this failure.
                failOutOfDate(ctx, error);
            } else if (error || getStatus().state !== 'failed') {
                // A close without an error after a failure (Layer 0 closing the connection itself)
                // keeps the first reason.
                failConnection(error ?? new Error('Connection closed'));
            }
        }),
    );
    return builder;
}

/**
 * A fresh builder for `env` (one per Retry). Confirmed reads are off: subscription updates arrive
 * as soon as a transaction commits, without waiting for durability (skill "Confirmed Reads",
 * MIGRATION-PLAN 4.4). Drafting is turn-timed, and a crash between commit and fsync is rare.
 */
export function createConnectionBuilder(env: BrowserEnv): DbConnectionBuilder {
    const builder = DbConnection.builder()
        .withUri(env.host)
        .withDatabaseName(env.dbName)
        .withToken(readStoredToken(env.tokenStorageKey))
        .withConfirmedReads(false);
    return wireConnectionEvents(builder, env.tokenStorageKey);
}
