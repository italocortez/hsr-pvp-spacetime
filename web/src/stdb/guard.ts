/*
 * The guard for every callback this app hands the SDK (connection lifecycle, row events,
 * subscription results and errors). All such callbacks are registered in this folder, and each
 * goes through `guarded`, so a throw in our own code never reaches the SDK.
 *
 * Why: on SDK 2.15.0 a throwing callback escaped the socket handler, dropped the rest of the
 * message, skipped the callbacks registered after it (the provider's own `onConnect`, and with it
 * the subscription replay) and could leave a reducer promise unsettled. From 2.16.1 the SDK logs
 * "A callback threw" and carries on (`sdk/event_emitter.ts`), so app state can go stale without a
 * sign. With the guard both versions behave the same (one log line per wrapper, in every build),
 * and the caller decides what a throw means
 * (`onThrow`: Layer 0 turns it into a connection failure; elsewhere it is only logged).
 *
 * No SDK import: the guard sits in the entry chunk with `useRows` and `useRouteSubscriptions`.
 */

/** Longest error message a production log line carries. */
const MAX_MESSAGE = 200;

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
 * `fn` wrapped so that a throw is caught, logged once per wrapper, and handed to `onThrow` (whose
 * own throw is caught too). Dev builds log the error object; production logs one line with the
 * place and the error's message only (user ruling 2026-11-27: no row contents, tokens or user
 * data). Keep the returned function: a row callback is removed with the same reference it was
 * added with.
 */
export function guarded<A extends unknown[]>(
    where: string,
    fn: (...args: A) => void,
    onThrow?: (error: unknown) => void,
): (...args: A) => void {
    let logged = false;
    const report = (error: unknown) => {
        if (logged) return;
        logged = true;
        if (import.meta.env.DEV) console.error(`[stdb] ${where} threw`, error);
        else console.error(`[stdb] ${where} threw: ${messageOf(error)}`);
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

/** `error` as an `Error` (a thrown string or object keeps its text as the message). */
export function asError(error: unknown, fallback: string): Error {
    if (error instanceof Error) return error;
    return new Error(typeof error === 'string' && error.length > 0 ? error : fallback, {
        cause: error,
    });
}
