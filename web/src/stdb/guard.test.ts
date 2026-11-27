import { afterEach, describe, expect, it, vi } from 'vitest';
import { asError, guarded } from './guard';

/*
 * UPG1 (SpacetimeDB 2.16.3 upgrade, study question 1): the guard every SDK callback of the app goes
 * through. A throw in our own code is caught (it never reaches the SDK, on 2.15.0 or 2.16.x),
 * logged once per wrapper (the error object in dev builds, one plain line in production), and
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

    it('a throw is caught, logged once per wrapper (dev: the error object), and given to onThrow each time', () => {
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

    it('a throw inside onThrow is caught too', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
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
    });

    it('nothing is logged when nothing throws', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        guarded('quiet', () => {})();
        expect(log).not.toHaveBeenCalled();
    });
});

/*
 * User ruling 2026-11-27: production logs too, one line per wrapper, once: the place and the
 * error's message, nothing else (no row contents, no tokens, no user data).
 */
describe('guarded in a production build', () => {
    afterEach(() => {
        vi.stubEnv('DEV', true);
    });

    it('one line, once: the place and the message only', () => {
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
