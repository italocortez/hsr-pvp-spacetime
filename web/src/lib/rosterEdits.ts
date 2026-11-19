import { TOO_FAST_RETRY_MS } from '@shared/loadouts';

/*
 * The roster's save queue (S14.5b3; tmp/profile/research-roster.md section 2.4; A231 item 10). A pure state machine
 * in the shape of the team builder's `shared/loadouts/autosave.ts`: the caller owns the clock (every function that
 * needs it takes `now`, in ms), the timer (it wakes `step` at `wakeAt`) and the reducer calls (it sends what `step`
 * lists and reports back with `settled`). No storage, no network, no `Date.now()`. Web only: the module never needs it.
 *
 * The model, per game account:
 * - `server`: the account's characters as `view_my_roster` holds them (name to eidolon level).
 * - `overlay`: what the person asked for and the server does not show yet: a level, or `'removed'`. A click changes it
 *   at once, so the grid answers without a round trip. An entry goes when the server rows match it (`setServer`), not
 *   when a call resolves; an edit back to the server's value removes it (Add then Remove before a flush sends nothing).
 * - `confirmed`: values a call wrote whose rows have not arrived yet, so they are not sent twice.
 * - What a flush sends is worked out at send time against the latest server rows (`unsentOf`): upserts where the
 *   overlay's level differs from the server's, removes only for characters the server still has. A resend after an
 *   unknown result is therefore harmless.
 *
 * Rules:
 * - An edit restarts a 5 s wait (`ROSTER_IDLE_MS`, A231 item 10); a ceiling sends at the latest 15 s after the first
 *   unsent edit (`ROSTER_CEILING_MS`). `requestFlush` sends at once (leaving the view, hiding the tab, switching the
 *   shown account, a copy, a group action).
 * - One flush is at most two calls: one `batch_upsert_characters` and one `batch_remove_characters`, upserts first.
 *   At most one flush in flight per account.
 * - A call budget: never more than `ROSTER_CALL_LIMIT` calls in any `ROSTER_CALL_WINDOW_MS` from this tab (8 per
 *   10 s; the module's shared allowance is 20 per 10 s, so 12 stay free for lobby and calendar calls). A flush that
 *   would pass it waits.
 * - Refused as too quick: the overlay stays; retried after 10, 20, 40, then every 60 s (the loadouts' steps).
 * - Not sent (no connection) or a result not known (the connection dropped in flight): the overlay stays; sent again
 *   when the connection is back (`setOnline`), and while it stays up after the same steps.
 * - A character the server no longer has to remove, or no longer knows ("not found on this account", "Invalid
 *   character"): that name is dropped and the rest goes again at once.
 * - The account is gone ("HSR account not found", "Not your account"): its queue is forgotten.
 * - Any other refusal (selected in a lobby, a tournament lock if the module adds one): the batch's entries are rolled
 *   back (an entry the person changed again since stays) and the module's sentence is kept for the page until the
 *   next edit. Nothing is retried.
 */

export const ROSTER_IDLE_MS = 5_000;
export const ROSTER_CEILING_MS = 15_000;
export const ROSTER_CALL_LIMIT = 8;
export const ROSTER_CALL_WINDOW_MS = 10_000;
export { TOO_FAST_RETRY_MS };

export type Want = number | 'removed';
export type Characters = ReadonlyMap<string, number>;

export type UpsertItem = { characterName: string; eidolonLevel: number };

/** One flush of one account: the calls to make, upserts first. */
export type Batch = {
    accountId: number;
    upserts: readonly UpsertItem[];
    removes: readonly string[];
};

/** Why a flush failed, as the caller classified the error (`rosterFailureOf`). */
export type Failure =
    | { kind: 'too-fast' }
    /** Not sent: no open connection. */
    | { kind: 'offline' }
    /** The connection dropped in flight: the result is not known. */
    | { kind: 'unknown' }
    /** A name the server no longer has (to remove) or does not know. */
    | { kind: 'stale'; name: string }
    /** The account is not the caller's any more. */
    | { kind: 'gone' }
    | { kind: 'refused'; message: string };

/** Which calls of a batch went through (the first failure stops the rest). */
export type Outcome = { upserted: boolean; removed: boolean; failure?: Failure };

export type BlockReason = 'too-fast' | 'offline' | 'refused';

type Account = {
    server: Characters | null;
    overlay: ReadonlyMap<string, Want>;
    confirmed: ReadonlyMap<string, Want>;
    inFlight: Batch | null;
    firstEditAt: number | null;
    lastEditAt: number | null;
    flush: boolean;
    retryAt: number | null;
    failures: number;
    reason: BlockReason | null;
    message: string | null;
    /** A batch of this account landed on this visit ("Saved" then shows). */
    everSaved: boolean;
};

export type RosterEdits = {
    readonly accounts: Readonly<Record<number, Account>>;
    /** When each recent call left (ms), oldest first. */
    readonly sends: readonly number[];
    readonly online: boolean;
};

export type RosterSaveStatus =
    /** Nothing changed on this visit. */
    | { kind: 'idle' }
    | { kind: 'saved' }
    /** Unsent edits waiting for the pause. */
    | { kind: 'waiting'; due: number }
    | { kind: 'saving' }
    /** Refused as too quick: retried at `retryAt`. */
    | { kind: 'paused'; retryAt: number }
    | { kind: 'offline' }
    /** The last batch was refused and rolled back. */
    | { kind: 'refused'; message: string };

const NO_CHARACTERS: Characters = new Map();
const NO_WANTS: ReadonlyMap<string, Want> = new Map();

const blank = (): Account => ({
    server: null,
    overlay: NO_WANTS,
    confirmed: NO_WANTS,
    inFlight: null,
    firstEditAt: null,
    lastEditAt: null,
    flush: false,
    retryAt: null,
    failures: 0,
    reason: null,
    message: null,
    everSaved: false,
});

export function createRosterEdits(online = true): RosterEdits {
    return { accounts: {}, sends: [], online };
}

function put(s: RosterEdits, id: number, account: Account): RosterEdits {
    return { ...s, accounts: { ...s.accounts, [id]: account } };
}

/** The server already shows `want` for `name`. */
function matches(server: Characters | null, name: string, want: Want): boolean {
    const base = server ?? NO_CHARACTERS;
    return want === 'removed' ? !base.has(name) : base.get(name) === want;
}

/** What is still to send for `a`: the overlay against the server, without what a call already wrote. */
function unsentOf(a: Account): { upserts: UpsertItem[]; removes: string[] } {
    const upserts: UpsertItem[] = [];
    const removes: string[] = [];
    for (const [name, want] of a.overlay) {
        if (matches(a.server, name, want) || a.confirmed.get(name) === want) continue;
        if (want === 'removed') removes.push(name);
        else upserts.push({ characterName: name, eidolonLevel: want });
    }
    upserts.sort((x, y) => (x.characterName < y.characterName ? -1 : 1));
    removes.sort();
    return { upserts, removes };
}

const hasUnsentEdits = (a: Account) => {
    const u = unsentOf(a);
    return u.upserts.length + u.removes.length > 0;
};

/** The account's characters as the person sees them: the server's with the overlay on top. */
export function effectiveCharacters(s: RosterEdits, id: number, server: Characters): Characters {
    const a = s.accounts[id];
    if (!a || a.overlay.size === 0) return server;
    const out = new Map(server);
    for (const [name, want] of a.overlay) {
        if (want === 'removed') out.delete(name);
        else out.set(name, want);
    }
    return out;
}

/** Something of this account is not on the server yet (unsent, or a call on its way). */
export function hasPending(s: RosterEdits, id: number): boolean {
    const a = s.accounts[id];
    return !!a && (a.inFlight !== null || hasUnsentEdits(a));
}

/** No call is on its way for these accounts (every account when `ids` is left out). */
export function isQuiet(s: RosterEdits, ids?: readonly number[]): boolean {
    const list = ids ? ids.map((id) => s.accounts[id]) : Object.values(s.accounts);
    return list.every((a) => !a || a.inFlight === null);
}

/**
 * The server rows of `id` changed (or arrived): overlay entries the server now shows go, as do confirmed values it
 * shows. Edits for a character another tab changed meanwhile stay and are sent (the last write wins).
 */
export function setServer(s: RosterEdits, id: number, server: Characters): RosterEdits {
    const a = s.accounts[id] ?? blank();
    const overlay = new Map(a.overlay);
    for (const [name, want] of a.overlay) if (matches(server, name, want)) overlay.delete(name);
    const confirmed = new Map(a.confirmed);
    for (const [name, want] of a.confirmed) {
        if (matches(server, name, want) || overlay.get(name) !== want) confirmed.delete(name);
    }
    let next: Account = { ...a, server, overlay, confirmed };
    if (next.inFlight === null && !hasUnsentEdits(next)) {
        // Nothing left to send: the wait ends; a backoff or a connection wait has nothing to wait for.
        next = {
            ...next,
            firstEditAt: null,
            lastEditAt: null,
            flush: false,
            retryAt: null,
            failures: 0,
            reason: next.reason === 'refused' ? 'refused' : null,
            message: next.reason === 'refused' ? next.message : null,
        };
    }
    return put(s, id, next);
}

/** The person set `name` on account `id` to a level or `'removed'`. The wait restarts. */
export function edit(
    s: RosterEdits,
    id: number,
    name: string,
    want: Want,
    now: number,
): RosterEdits {
    return editMany(s, id, [[name, want]], now);
}

/** Several characters at once (a group action is one edit). */
export function editMany(
    s: RosterEdits,
    id: number,
    changes: readonly (readonly [string, Want])[],
    now: number,
): RosterEdits {
    const a = s.accounts[id] ?? blank();
    const overlay = new Map(a.overlay);
    const confirmed = new Map(a.confirmed);
    for (const [name, want] of changes) {
        confirmed.delete(name);
        if (matches(a.server, name, want)) overlay.delete(name);
        else overlay.set(name, want);
    }
    let next: Account = {
        ...a,
        overlay,
        confirmed,
        // A refusal is the last batch's; a new edit starts afresh.
        reason: a.reason === 'refused' ? null : a.reason,
        message: a.reason === 'refused' ? null : a.message,
    };
    if (hasUnsentEdits(next)) {
        next = { ...next, firstEditAt: a.firstEditAt ?? now, lastEditAt: now };
    } else if (next.inFlight === null) {
        next = { ...next, firstEditAt: null, lastEditAt: null, flush: false };
    }
    return put(s, id, next);
}

/** Send at once: one account, or every account with something unsent when `id` is left out. */
export function requestFlush(s: RosterEdits, id?: number): RosterEdits {
    let next = s;
    for (const [key, a] of Object.entries(s.accounts)) {
        const k = Number(key);
        if (id !== undefined && k !== id) continue;
        if (hasUnsentEdits(a)) next = put(next, k, { ...a, flush: true });
    }
    return next;
}

/** The connection came back (true) or went (false). Back: what waited for it goes at once. */
export function setOnline(s: RosterEdits, online: boolean): RosterEdits {
    if (s.online === online) return s;
    let next: RosterEdits = { ...s, online };
    if (online) {
        for (const [key, a] of Object.entries(s.accounts)) {
            if (a.reason === 'offline')
                next = put(next, Number(key), {
                    ...a,
                    reason: null,
                    retryAt: null,
                    flush: hasUnsentEdits(a),
                });
        }
    }
    return next;
}

function dueOf(a: Account, now: number): number | null {
    if (a.flush) return now;
    if (a.lastEditAt === null) return null;
    const first = a.firstEditAt ?? a.lastEditAt;
    return Math.min(a.lastEditAt + ROSTER_IDLE_MS, first + ROSTER_CEILING_MS);
}

/**
 * Advances to `now`: the batches to send (their accounts are then in flight) and when to call again (`wakeAt`, null
 * when nothing waits on the clock).
 */
export function step(
    s: RosterEdits,
    now: number,
): { state: RosterEdits; send: Batch[]; wakeAt: number | null } {
    let next: RosterEdits = {
        ...s,
        sends: s.sends.filter((t) => t > now - ROSTER_CALL_WINDOW_MS),
    };
    let wakeAt: number | null = null;
    const wake = (t: number) => {
        wakeAt = wakeAt === null ? t : Math.min(wakeAt, t);
    };
    const send: Batch[] = [];
    const ids = Object.keys(s.accounts)
        .map(Number)
        .sort((x, y) => x - y);
    for (const id of ids) {
        const a = next.accounts[id] as Account;
        if (a.inFlight !== null || a.server === null) continue;
        const unsent = unsentOf(a);
        const calls = (unsent.upserts.length > 0 ? 1 : 0) + (unsent.removes.length > 0 ? 1 : 0);
        if (calls === 0) {
            if (a.flush) next = put(next, id, { ...a, flush: false });
            continue;
        }
        const due0 = dueOf(a, now);
        if (due0 === null) continue;
        const due = Math.max(due0, a.retryAt ?? 0);
        if (!next.online) {
            if (a.reason !== 'offline') next = put(next, id, { ...a, reason: 'offline' });
            continue;
        }
        if (due > now) {
            wake(due);
            continue;
        }
        const window = next.sends;
        if (window.length + calls > ROSTER_CALL_LIMIT) {
            // The oldest sends that must leave the window first.
            const freeAt = window[window.length + calls - ROSTER_CALL_LIMIT - 1] as number;
            wake(freeAt + ROSTER_CALL_WINDOW_MS);
            continue;
        }
        const batch: Batch = { accountId: id, upserts: unsent.upserts, removes: unsent.removes };
        next = put(next, id, {
            ...a,
            inFlight: batch,
            firstEditAt: null,
            lastEditAt: null,
            flush: false,
        });
        next = { ...next, sends: [...next.sends, ...Array.from({ length: calls }, () => now)] };
        send.push(batch);
    }
    return { state: next, send, wakeAt };
}

const backoff = (failures: number) =>
    TOO_FAST_RETRY_MS[Math.min(failures - 1, TOO_FAST_RETRY_MS.length - 1)] ?? 60_000;

/** The flush of `batch` ended with `outcome`. */
export function settled(s: RosterEdits, batch: Batch, outcome: Outcome, now: number): RosterEdits {
    const id = batch.accountId;
    const a = s.accounts[id];
    if (!a || a.inFlight !== batch) return s;
    const confirmed = new Map(a.confirmed);
    if (outcome.upserted)
        for (const u of batch.upserts) {
            if (a.overlay.get(u.characterName) === u.eidolonLevel)
                confirmed.set(u.characterName, u.eidolonLevel);
        }
    if (outcome.removed)
        for (const name of batch.removes) {
            if (a.overlay.get(name) === 'removed') confirmed.set(name, 'removed');
        }
    const base: Account = { ...a, inFlight: null, confirmed };
    const failure = outcome.failure;
    if (!failure) {
        return put(s, id, {
            ...base,
            everSaved: true,
            failures: 0,
            retryAt: null,
            reason: null,
            message: null,
        });
    }
    switch (failure.kind) {
        case 'too-fast': {
            const failures = a.failures + 1;
            return put(s, id, {
                ...base,
                flush: true,
                failures,
                reason: 'too-fast',
                message: null,
                retryAt: now + backoff(failures),
            });
        }
        case 'offline':
        case 'unknown': {
            const failures = a.failures + 1;
            return put(s, id, {
                ...base,
                flush: true,
                failures,
                reason: 'offline',
                message: null,
                retryAt: now + backoff(failures),
            });
        }
        case 'stale': {
            const overlay = new Map(base.overlay);
            overlay.delete(failure.name);
            confirmed.delete(failure.name);
            return put(s, id, { ...base, overlay, flush: true });
        }
        case 'gone':
            return forget(s, id);
        case 'refused': {
            // Roll back what the refused call and the call it stopped carried (an entry changed since stays).
            const overlay = new Map(base.overlay);
            const back = (name: string, sent: Want) => {
                if (overlay.get(name) === sent) overlay.delete(name);
            };
            if (!outcome.upserted)
                for (const u of batch.upserts) back(u.characterName, u.eidolonLevel);
            if (!outcome.removed) for (const name of batch.removes) back(name, 'removed');
            return put(s, id, {
                ...base,
                overlay,
                flush: false,
                failures: 0,
                retryAt: null,
                reason: 'refused',
                message: failure.message,
            });
        }
    }
}

/** The account's queue is dropped (deleted, or not the person's). */
export function forget(s: RosterEdits, id: number): RosterEdits {
    if (!(id in s.accounts)) return s;
    const accounts = { ...s.accounts };
    delete accounts[id];
    return { ...s, accounts };
}

/** Keeps only these accounts (the person's current list); one with a call on its way stays until it reports. */
export function retain(s: RosterEdits, ids: ReadonlySet<number>): RosterEdits {
    let next = s;
    for (const [key, a] of Object.entries(s.accounts)) {
        const id = Number(key);
        if (!ids.has(id) && a.inFlight === null) next = forget(next, id);
    }
    return next;
}

/** What the save line shows for `id`. */
export function statusOf(s: RosterEdits, id: number, now: number): RosterSaveStatus {
    const a = s.accounts[id];
    if (!a) return { kind: 'idle' };
    if (a.inFlight !== null) return { kind: 'saving' };
    if (hasUnsentEdits(a)) {
        if (!s.online || a.reason === 'offline') return { kind: 'offline' };
        if (a.reason === 'too-fast') return { kind: 'paused', retryAt: a.retryAt ?? now };
        return { kind: 'waiting', due: Math.max(dueOf(a, now) ?? now, a.retryAt ?? 0) };
    }
    if (a.reason === 'refused') return { kind: 'refused', message: a.message ?? '' };
    return a.everSaved ? { kind: 'saved' } : { kind: 'idle' };
}

/** The module's refusal texts the queue reads (`spacetimedb/src/reducers/roster/roster.ts`, `rosterMutations.ts`). */
export const ROSTER_REFUSAL = {
    tooFast: 'You are doing that too quickly. Please wait a moment.',
    accountNotFound: 'HSR account not found',
    notYours: 'Not your account',
} as const;

const NOT_FOUND = /^Character "(.+)" not found on this account$/;
const INVALID = /^Invalid character: "(.+)"$/;

/** A refusal's text as a `Failure` (the caller handles errors that are not refusals). */
export function failureOfRefusal(text: string): Failure {
    if (text === ROSTER_REFUSAL.tooFast) return { kind: 'too-fast' };
    if (text === ROSTER_REFUSAL.accountNotFound || text === ROSTER_REFUSAL.notYours)
        return { kind: 'gone' };
    const stale = NOT_FOUND.exec(text) ?? INVALID.exec(text);
    if (stale?.[1]) return { kind: 'stale', name: stale[1] };
    return { kind: 'refused', message: text };
}
