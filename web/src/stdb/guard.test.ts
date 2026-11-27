import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    connectionStatusStore,
    resetConnectionStatus,
    setConnectionStatus,
} from './connectionStatus';
import { asError, guarded, logStdbError, notifyAll } from './guard';
import { setMyLobbies, subscribeMyLobbies } from './myLobbies';
import { setSuspended, suspensionStore } from './suspensionStatus';

/*
 * UPG1 (SpacetimeDB 2.16.3 upgrade, study question 1): the guard every SDK callback of the app goes
 * through. A throw in our own code is caught (it never reaches the SDK, on 2.15.0 or 2.16.x),
 * logged (the error object in dev builds, one plain line in production; again only when the
 * message differs from the last one logged, at most five times per wrapper: UPG1 review S2), and
 * handed to the caller's `onThrow`.
 */

afterEach(() => {
    vi.restoreAllMocks();
});

describe('guarded', () => {
    it('passes the arguments through and returns nothing', () => {
        const fn = vi.fn((_a: number, _b: string) => {});
        const wrapped = guarded('test', fn);
        expect(wrapped(1, 'x')).toBeUndefined();
        expect(fn).toHaveBeenCalledWith(1, 'x');
    });

    it('a throw is caught, the same message logged once per wrapper (dev: the error object), and given to onThrow each time', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const onThrow = vi.fn();
        const boom = new Error('boom');
        const wrapped = guarded(
            'row callback',
            () => {
                throw boom;
            },
            onThrow,
        );
        expect(() => wrapped()).not.toThrow();
        expect(() => wrapped()).not.toThrow();
        expect(onThrow).toHaveBeenCalledTimes(2);
        expect(onThrow).toHaveBeenCalledWith(boom);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledWith('[stdb] row callback threw', boom);
    });

    it('each wrapper logs its own first throw', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const throwing = () => {
            throw new Error('x');
        };
        guarded('a', throwing)();
        guarded('b', throwing)();
        expect(log.mock.calls.map((c) => c[0])).toEqual(['[stdb] a threw', '[stdb] b threw']);
    });

    it('a throw inside onThrow is caught too, and logged since its message differs', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const wrapped = guarded(
            'x',
            () => {
                throw new Error('first');
            },
            () => {
                throw new Error('second');
            },
        );
        expect(() => wrapped()).not.toThrow();
        expect(log.mock.calls.map((c) => (c[1] as Error).message)).toEqual(['first', 'second']);
    });

    it('nothing is logged when nothing throws', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        guarded('quiet', () => {})();
        expect(log).not.toHaveBeenCalled();
    });

    // UPG1 review S2: a second, different error is not hidden behind the first one.
    it('a different message is logged again; a repeat of the last one is not', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        let next = 'a';
        const wrapped = guarded('site', () => {
            throw new Error(next);
        });
        for (const message of ['a', 'a', 'b', 'b', 'a']) {
            next = message;
            wrapped();
        }
        expect(log.mock.calls.map((c) => (c[1] as Error).message)).toEqual(['a', 'b', 'a']);
    });

    it('at most five lines per wrapper, however many different messages; onThrow still runs each time', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const onThrow = vi.fn();
        let n = 0;
        const wrapped = guarded(
            'flood',
            () => {
                n += 1;
                throw new Error(`error ${n}`);
            },
            onThrow,
        );
        for (let i = 0; i < 20; i++) wrapped();
        expect(log).toHaveBeenCalledTimes(5);
        expect(log.mock.calls.map((c) => (c[1] as Error).message)).toEqual([
            'error 1',
            'error 2',
            'error 3',
            'error 4',
            'error 5',
        ]);
        expect(onThrow).toHaveBeenCalledTimes(20);
        // Another wrapper has its own count.
        guarded('other', () => {
            throw new Error('error 1');
        })();
        expect(log).toHaveBeenCalledTimes(6);
    });
});

/*
 * UPG1 review L1: a store tells each listener on its own; one that throws does not keep the others
 * from the change, and the first throw is raised again afterwards (the guard at the SDK boundary,
 * or Layer 0's failure, still sees it).
 */
describe('store listeners', () => {
    it('notifyAll calls every listener and rethrows the first throw after the last one', () => {
        const calls: string[] = [];
        const first = new Error('first');
        const listeners = [
            () => {
                calls.push('1');
                throw first;
            },
            () => {
                calls.push('2');
                throw new Error('second');
            },
            () => {
                calls.push('3');
            },
        ];
        expect(() => notifyAll(listeners)).toThrow(first);
        expect(calls).toEqual(['1', '2', '3']);
        expect(() => notifyAll([() => calls.push('4')])).not.toThrow();
    });

    it.each([
        [
            'connection status',
            (l: () => void) => connectionStatusStore.subscribe(l),
            () => setConnectionStatus({ state: 'connected' }),
            () => resetConnectionStatus(),
        ],
        [
            'suspension',
            (l: () => void) => suspensionStore.subscribe(l),
            () => setSuspended(true),
            () => setSuspended(false),
        ],
        [
            'my lobbies',
            (l: () => void) => subscribeMyLobbies(l),
            () => setMyLobbies([], true),
            () => setMyLobbies([], false),
        ],
    ])('%s: a throwing listener does not starve the next one', (_name, subscribe, change, undo) => {
        const failure = new Error('listener bug');
        const stops = [
            subscribe(() => {
                throw failure;
            }),
        ];
        const after = vi.fn();
        stops.push(subscribe(after));
        try {
            expect(change).toThrow(failure);
            expect(after).toHaveBeenCalledTimes(1);
        } finally {
            for (const stop of stops) stop();
            undo();
        }
    });
});

/*
 * User ruling 2026-11-27: production logs too: the place and the error's message, nothing else
 * (no row contents, no tokens, no user data).
 */
describe('guarded in a production build', () => {
    afterEach(() => {
        vi.stubEnv('DEV', true);
    });

    it('one line per message: the place and the message only', () => {
        vi.stubEnv('DEV', false);
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const row = { token: 'secret-token', displayName: 'Kafka' };
        const wrapped = guarded('Layer 0 profile sync', (_row: typeof row) => {
            throw Object.assign(new Error('waiter bug'), { row });
        });
        wrapped(row);
        wrapped(row);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0]).toEqual(['[stdb] Layer 0 profile sync threw: waiter bug']);
        expect(JSON.stringify(log.mock.calls)).not.toContain('secret-token');
    });

    it('a thrown non-Error and a long message', () => {
        vi.stubEnv('DEV', false);
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        guarded('a', () => {
            throw { code: 1 };
        })();
        guarded('b', () => {
            throw new Error('x'.repeat(500));
        })();
        expect(log.mock.calls[0]).toEqual(['[stdb] a threw: a thrown object']);
        const line = String(log.mock.calls[1]?.[0]);
        expect(line.startsWith('[stdb] b threw: x')).toBe(true);
        expect(line.length).toBeLessThan(240);
    });

    // UPG1 review L4: the subscription failure logs of Layer 0 and the reference set use it too.
    it('logStdbError: the same line format outside the guard (no error object)', () => {
        vi.stubEnv('DEV', false);
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const error = Object.assign(new Error('no such view'), { query: 'secret' });
        logStdbError('view_my_profile subscription failed', error);
        expect(log.mock.calls).toEqual([
            ['[stdb] view_my_profile subscription failed: no such view'],
        ]);
    });
});

describe('asError', () => {
    it('keeps an Error, wraps anything else with the fallback or its text', () => {
        const error = new Error('e');
        expect(asError(error, 'fallback')).toBe(error);
        expect(asError('text', 'fallback').message).toBe('text');
        expect(asError({ code: 1 }, 'fallback').message).toBe('fallback');
        expect(asError(undefined, 'fallback').cause).toBeUndefined();
    });
});
