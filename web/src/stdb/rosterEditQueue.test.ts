import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setCurrentConnection } from './connectionContext';
import { resetConnectionStatus, setConnectionStatus } from './connectionStatus';
import { getRosterEditQueue, resetRosterEditQueueForTests } from './rosterEditQueue';

/*
 * UPG1 (SpacetimeDB 2.16.3, study question 1, policy 3): the roster save queue's online flag
 * follows the connection status, but going online waits one microtask, so the queue's pump (which
 * sends reducer calls) never runs inside the SDK's `onConnect`. Going offline stays immediate.
 */

const online = () => getRosterEditQueue().getState().online;

beforeEach(() => {
    resetConnectionStatus();
});
afterEach(() => {
    resetRosterEditQueueForTests();
    setCurrentConnection(null);
    resetConnectionStatus();
});

describe('the roster queue online flag', () => {
    it('starts from the status at creation', () => {
        expect(online()).toBe(false);
        resetRosterEditQueueForTests();
        setConnectionStatus({ state: 'connected' });
        expect(online()).toBe(true);
    });

    it('connected: online one microtask later, not inside the status change', async () => {
        expect(online()).toBe(false);
        setConnectionStatus({ state: 'connected' });
        expect(online()).toBe(false);
        await Promise.resolve();
        expect(online()).toBe(true);
    });

    it('a drop: offline at once', async () => {
        setConnectionStatus({ state: 'connected' });
        await Promise.resolve();
        expect(online()).toBe(true);
        setConnectionStatus({ state: 'reconnecting', reason: 'Connection lost' });
        expect(online()).toBe(false);
    });

    it('connected then dropped before the microtask: stays offline', async () => {
        getRosterEditQueue();
        setConnectionStatus({ state: 'connected' });
        setConnectionStatus({ state: 'reconnecting', reason: 'Connection lost' });
        await Promise.resolve();
        expect(online()).toBe(false);
    });

    it('a queue dropped before the microtask is not touched by it', async () => {
        const first = getRosterEditQueue();
        setConnectionStatus({ state: 'connected' });
        resetRosterEditQueueForTests();
        await Promise.resolve();
        expect(first.getState().online).toBe(false);
    });
});
