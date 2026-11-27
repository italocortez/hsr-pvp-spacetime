/*
 * UPG1 review S1 (orchestrator's choice, for the user to rule on). The SDK ends a connection with
 * "Invalid server message" for every server message it cannot decode or apply: an out-of-date tab
 * (the module changed under it), but also a server or protocol fault (an unexpected handshake or
 * replay message, a failure while applying a message). The two cannot be told apart from the
 * error, so the tab's own history decides:
 *
 * - the first time, the "new version" screen with Reload (`OutdatedPage`, `connection.ts`);
 * - Reload from that screen writes a per-tab marker (`sessionStorage`) with the time;
 * - if the same error comes back within `OUTDATED_REPEAT_WINDOW_MS` of that Reload, the tab is
 *   on the current code, so it is not the tab's fault: the ordinary offline screen with Retry,
 *   and from then on in this tab the error is handled like any other connection failure;
 * - the marker is cleared once a connection has stayed up for `HEALTHY_CONNECTION_MS`.
 *
 * Storage can be missing or throw (a private window, blocked site data): every access is in a
 * try, and an in-memory copy keeps the rule for the life of the page (after a reload without
 * storage the tab starts over, which is the behaviour before this rule). No SDK import: the
 * status store (entry chunk) uses it.
 */

const KEY = 'hsr-pvp:outdated-reload';
const RELOAD_PREFIX = 'reload:';
/** The tab treats "Invalid server message" as an ordinary connection failure. */
const REPEAT = 'repeat';

/** How soon after a Reload from the out-of-date screen the same error counts as a repeat. */
export const OUTDATED_REPEAT_WINDOW_MS = 5 * 60_000;

/** How long a connection must stay up before the marker is cleared. */
export const HEALTHY_CONNECTION_MS = 2 * 60_000;

let memory: string | null = null;
let healthyTimer: ReturnType<typeof setTimeout> | undefined;

function read(): string | null {
    try {
        const stored = window.sessionStorage.getItem(KEY);
        if (stored !== null) return stored;
    } catch {
        // Blocked storage: the in-memory copy below.
    }
    return memory;
}

function write(value: string | null): void {
    memory = value;
    try {
        if (value === null) window.sessionStorage.removeItem(KEY);
        else window.sessionStorage.setItem(KEY, value);
    } catch {
        // Blocked or full storage: the in-memory copy holds it for this page.
    }
}

/** Reload from the out-of-date screen: remember when, for this tab. */
export function noteOutdatedReload(now: number = Date.now()): void {
    write(`${RELOAD_PREFIX}${now}`);
}

/**
 * True when "Invalid server message" is to be an ordinary connection failure in this tab: it came
 * back within `OUTDATED_REPEAT_WINDOW_MS` of a Reload from the out-of-date screen (which switches
 * the tab to the second case), or it already did so before.
 */
export function isRepeatAfterReload(now: number = Date.now()): boolean {
    const value = read();
    if (value === REPEAT) return true;
    if (!value?.startsWith(RELOAD_PREFIX)) return false;
    const elapsed = now - Number(value.slice(RELOAD_PREFIX.length));
    if (!(elapsed >= 0 && elapsed <= OUTDATED_REPEAT_WINDOW_MS)) return false;
    write(REPEAT);
    return true;
}

/**
 * Fed by the status store on every change: a connection that stays `connected` for
 * `HEALTHY_CONNECTION_MS` clears the marker; any other status stops the count.
 */
export function trackConnectionHealth(connected: boolean): void {
    if (!connected) {
        clearTimeout(healthyTimer);
        healthyTimer = undefined;
        return;
    }
    if (healthyTimer !== undefined || read() === null) return;
    healthyTimer = setTimeout(() => {
        healthyTimer = undefined;
        write(null);
    }, HEALTHY_CONNECTION_MS);
}

/** Test helper (through `resetConnectionStatus`): no marker, no count. */
export function forgetOutdatedReload(): void {
    clearTimeout(healthyTimer);
    healthyTimer = undefined;
    write(null);
}
