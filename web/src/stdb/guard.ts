/*
 * The guard for every callback this app hands the SDK (connection lifecycle, row events,
 * subscription results and errors). All such callbacks are registered in this folder, and each
 * goes through `guarded`, so a throw in our own code never reaches the SDK.
 *
 * Why: on SDK 2.15.0 a throwing callback escaped the socket handler, dropped the rest of the
 * message, skipped the callbacks registered after it (the provider's own `onConnect`, and with it
 * the subscription replay) and could leave a reducer promise unsettled. From 2.16.1 the SDK logs
 * "A callback threw" and carries on (`sdk/event_emitter.ts`), so app state can go stale without a
 * sign. With the guard both versions behave the same (a few log lines per wrapper at most, in
 * every build), and the caller decides what a throw means
 * (`onThrow`: Layer 0 turns it into a connection failure; elsewhere it is only logged).
 *
 * No SDK import: the guard sits in the entry chunk with `useRows` and `useRouteSubscriptions`.
 */

/** Longest error message a production log line carries. */
const MAX_MESSAGE = 200;

/**
 * Most log lines one wrapper writes (UPG1 review S2): a throw whose message differs from the last
 * one logged is logged again, up to this many, so a flood is impossible and a second, different
 * error is not hidden.
 */
const MAX_LOGS_PER_WRAPPER = 5;

/** The error's own message only (no stack, no cause, no attached data), cut to `MAX_MESSAGE`. */
function messageOf(error: unknown): string {
    const text =
        error instanceof Error
            ? error.message
            : typeof error === 'string'
              ? error
              : `a thrown ${error === null ? 'null' : typeof error}`;
    return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}…` : text;
}

/**
 * One error log line in the app's SDK format: `[stdb] <what>` and the error object in dev builds;
 * in production `[stdb] <what>: <message>`, the error's message only (user ruling 2026-11-27: no
 * row contents, tokens or user data).
 */
export function logStdbError(what: string, error: unknown): void {
    if (import.meta.env.DEV) console.error(`[stdb] ${what}`, error);
    else console.error(`[stdb] ${what}: ${messageOf(error)}`);
}

/**
 * `fn` wrapped so that a throw is caught, logged, and handed to `onThrow` (whose own throw is
 * caught too). A throw is logged when its message differs from the last one this wrapper logged,
 * at most `MAX_LOGS_PER_WRAPPER` times (`logStdbError`: the error object in dev builds, the place
 * and the message in production). `onThrow` runs on every throw. Keep the returned function: a
 * row callback is removed with the same reference it was added with.
 */
export function guarded<A extends unknown[]>(
    where: string,
    fn: (...args: A) => void,
    onThrow?: (error: unknown) => void,
): (...args: A) => void {
    let logs = 0;
    let lastLogged: string | undefined;
    const report = (error: unknown) => {
        const message = messageOf(error);
        if (logs >= MAX_LOGS_PER_WRAPPER || message === lastLogged) return;
        logs += 1;
        lastLogged = message;
        logStdbError(`${where} threw`, error);
    };
    return (...args: A) => {
        try {
            fn(...args);
        } catch (error) {
            report(error);
            if (!onThrow) return;
            try {
                onThrow(error);
            } catch (second) {
                report(second);
            }
        }
    };
}

/**
 * Calls every listener of a store, each on its own (UPG1 review L1): one that throws does not keep
 * the ones after it from seeing the change. The first throw is raised again once all have run, so
 * the caller's guard still sees it (Layer 0 turns it into a connection failure).
 */
export function notifyAll(listeners: Iterable<() => void>): void {
    let failure: { error: unknown } | undefined;
    for (const listener of listeners) {
        try {
            listener();
        } catch (error) {
            failure ??= { error };
        }
    }
    if (failure) throw failure.error;
}

/** `error` as an `Error` (a thrown string or object keeps its text as the message). */
export function asError(error: unknown, fallback: string): Error {
    if (error instanceof Error) return error;
    return new Error(typeof error === 'string' && error.length > 0 ? error : fallback, {
        cause: error,
    });
}
