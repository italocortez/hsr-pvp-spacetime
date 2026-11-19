import { TOO_FAST_RETRY_MS } from '@shared/loadouts';

/*
 * The roster's save queue (S14.5b3; tmp/profile/research-roster.md section 2.4; A231 item 10). A pure state machine
 * in the shape of the team builder's `shared/loadouts/autosave.ts`: the caller owns the clock (every function that
 * needs it takes `now`, in ms), the timer (it wakes `step` at `wakeAt`) and the reducer calls (it sends what `step`
 * lists and reports back with `settled`). No storage, no network, no `Date.now()`. Web only: the module never needs it.
 *
 * The model, per game account (a value is a level or `'removed'`):
 * - `server`: the account's characters as the queue last read `view_my_roster` (name to eidolon level). The page feeds
 *   it from a React effect that reads the client cache when it runs, not the rows its render saw (second review S1):
 *   so rows fed after a call settled always hold that call's writes, however late the effect runs. The rows can still
 *   lag the cache until the next feed.
 * - `overlay`: what the person asked for. A click changes it at once, so the grid answers without a round trip.
 * - What a call wrote is tracked per name until the rows show it (fix pass S1): `inFlight` (the batch on its way),
 *   `confirmed` (values a call wrote whose rows have not arrived), `maybe` (values of a call whose result is not known:
 *   the connection dropped). An overlay entry goes only when the rows show it AND no written or uncertain value of
 *   that name differs from it (`isSettled`). So an edit made during a flight, also one back to the old value, is
 *   compared with what the account will hold once the flight lands, and is sent after it.
 * - Unsent (`isUnsent`): the overlay differs from the value in flight for that name; with none in flight, from the
 *   value the account holds as far as is known (`confirmed`, else the rows), or a `maybe` value differs from it. What
 *   a flush sends is worked out at send time, so a resend after an unknown result is harmless.
 * - Rows read after a call resolved hold its writes (the SDK applies a call's rows before its promise resolves), so
 *   any `setServer` ends `confirmed`; an overlay entry equal to a confirmed value the rows do not show was overwritten
 *   from elsewhere afterwards (the last write wins) and goes too (review M1). A fresh read (`fresh`: the view
 *   mounting, the rows replayed after a reconnect) also ends `maybe`.
 *
 * Rules:
 * - An edit restarts a 5 s wait (`ROSTER_IDLE_MS`, A231 item 10); a ceiling sends at the latest 15 s after the first
 *   unsent edit (`ROSTER_CEILING_MS`). `requestFlush` sends at once (leaving the view, hiding the tab, switching the
 *   shown account, a copy, a group action). With nothing left unsent the wait, a backoff and its reason end.
 * - One flush is at most two calls: one `batch_upsert_characters` and one `batch_remove_characters`, upserts first.
 *   At most one flush in flight per account.
 * - A call budget: never more than `ROSTER_CALL_LIMIT` calls in any `ROSTER_CALL_WINDOW_MS` from this tab (8 per
 *   10 s; the module's shared allowance is 20 per 10 s, so 12 stay free for lobby and calendar calls). A flush that
 *   would pass it waits. Accounts take turns: the one whose last send is oldest goes first, and while it waits for
 *   the budget no later account jumps ahead of it (second review low 2).
 * - Refused as too quick: the overlay stays; retried after 10, 20, 40, then every 60 s (the loadouts' steps).
 * - Not sent (no connection): the overlay stays; sent again when the connection is back, and while it stays up after
 *   the same steps.
 * - A result not known (the connection dropped in flight): as above, and the values go to `maybe`.
 * - After a reconnect, an unknown result or a stale name, the queue waits for the rows (`awaitRows`, fix pass S4): a
 *   resend goes once `setServer` brought them, or after `ROSTER_ROWS_WAIT_MS` without them (the view may be closed).
 * - A character the server no longer has to remove, or no longer knows ("not found on this account", "Invalid
 *   character"): that name is dropped; the rest goes again once against the next rows, not one call per name. When
 *   the name's removal was itself uncertain (a removal whose result was not known), the resend waits for the rows with
 *   no time limit, or for leaving (`parked`, second review low 1). A name that is not in the batch at all counts as a
 *   server failure, so it can never loop (second review low 3).
 * - The account is gone ("HSR account not found", "Not your account"): its queue is forgotten.
 * - A server failure that is not a refusal (`InternalError`: the reducer failed, out of energy; or an error the page
 *   cannot classify): the edits stay, the status is `failed` and nothing is retried on its own; `retry` (the line's
 *   "Try again"), a new edit or leaving (`requestLeaveFlush`: one attempt, second review low 5) sends again.
 * - Any other refusal (selected in a lobby, a tournament lock if the module adds one): the batch's entries are rolled
 *   back (an entry the person changed again since stays) and the module's sentence is kept for the page until the
 *   next edit, the next successful save or `dismissRefusal`. Nothing is retried.
 */

export const ROSTER_IDLE_MS = 5_000;
export const ROSTER_CEILING_MS = 15_000;
export const ROSTER_CALL_LIMIT = 8;
export const ROSTER_CALL_WINDOW_MS = 10_000;
/** How long a resend waits for the rows after a reconnect, an unknown result or a stale name (fix pass S4). */
export const ROSTER_ROWS_WAIT_MS = 5_000;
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
    /** The server failed without a refusal (`InternalError`): nothing was written. */
    | { kind: 'internal' }
    /** A name the server no longer has (to remove) or does not know. */
    | { kind: 'stale'; name: string }
    /** The account is not the caller's any more. */
    | { kind: 'gone' }
    | { kind: 'refused'; message: string };

/** Which calls of a batch went through (the first failure stops the rest). */
export type Outcome = { upserted: boolean; removed: boolean; failure?: Failure };

export type BlockReason = 'too-fast' | 'offline' | 'refused' | 'failed';

type Wants = ReadonlyMap<string, Want>;

type Account = {
    server: Characters | null;
    overlay: Wants;
    /** Values a call wrote whose rows have not arrived. */
    confirmed: Wants;
    /** Values of a call whose result is not known (`'?'`: two such calls sent different values). */
    maybe: ReadonlyMap<string, Want | '?'>;
    inFlight: Batch | null;
    /** A resend waits for `setServer` (or until `awaitUntil`; null: the next `step` sets it). */
    awaitRows: boolean;
    awaitUntil: number | null;
    /** A resend waits for `setServer` with no time limit, or for leaving (second review low 1). */
    parked: boolean;
    firstEditAt: number | null;
    lastEditAt: number | null;
    flush: boolean;
    retryAt: number | null;
    failures: number;
    reason: BlockReason | null;
    message: string | null;
    /** A batch of this account landed on this visit ("Saved" then shows). */
    everSaved: boolean;
    /** When this account's last batch left (its turn under the call budget; null: never). */
    lastSentAt: number | null;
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
    /** The server failed (not a refusal): kept, sent again on "Try again" or the next edit. */
    | { kind: 'failed' }
    /** The last batch was refused and rolled back. */
    | { kind: 'refused'; message: string };

const NO_WANTS: Wants = new Map();

const blank = (): Account => ({
    server: null,
    overlay: NO_WANTS,
    confirmed: NO_WANTS,
    maybe: NO_WANTS,
    inFlight: null,
    awaitRows: false,
    awaitUntil: null,
    parked: false,
    firstEditAt: null,
    lastEditAt: null,
    flush: false,
    retryAt: null,
    failures: 0,
    reason: null,
    message: null,
    everSaved: false,
    lastSentAt: null,
});

export function createRosterEdits(online = true): RosterEdits {
    return { accounts: {}, sends: [], online };
}

function put(s: RosterEdits, id: number, account: Account): RosterEdits {
    return { ...s, accounts: { ...s.accounts, [id]: account } };
}

/** What the rows show for `name`. */
function rowWant(server: Characters | null, name: string): Want {
    const level = server?.get(name);
    return level === undefined ? 'removed' : level;
}

/** The values of the batch in flight, by name. */
function flightOf(a: Account): Wants {
    const b = a.inFlight;
    if (!b) return NO_WANTS;
    const out = new Map<string, Want>();
    for (const u of b.upserts) out.set(u.characterName, u.eidolonLevel);
    for (const name of b.removes) out.set(name, 'removed');
    return out;
}

/** What the account holds for `name` as far as is known: a value a call wrote, else the rows. */
function landedWant(a: Account, name: string): Want {
    return a.confirmed.get(name) ?? rowWant(a.server, name);
}

function isUnsent(a: Account, flight: Wants, name: string, want: Want): boolean {
    // A value on its way is what the account will hold once it lands.
    const flying = flight.get(name);
    if (flying !== undefined) return want !== flying;
    if (want !== landedWant(a, name)) return true;
    const maybe = a.maybe.get(name);
    return maybe !== undefined && maybe !== want;
}

/** The rows show `want` and nothing written, on its way or uncertain says otherwise: the overlay entry may go. */
function isSettled(a: Account, flight: Wants, name: string, want: Want): boolean {
    if (a.server === null || rowWant(a.server, name) !== want) return false;
    const others = [a.confirmed.get(name), flight.get(name), a.maybe.get(name)];
    return others.every((v) => v === undefined || v === want);
}

/** Drops the overlay entries that are settled. */
function prune(a: Account): Account {
    const flight = flightOf(a);
    let overlay: Map<string, Want> | null = null;
    for (const [name, want] of a.overlay) {
        if (!isSettled(a, flight, name, want)) continue;
        overlay ??= new Map(a.overlay);
        overlay.delete(name);
    }
    return overlay ? { ...a, overlay } : a;
}

/** What is still to send for `a`. */
function unsentOf(a: Account): { upserts: UpsertItem[]; removes: string[] } {
    const flight = flightOf(a);
    const upserts: UpsertItem[] = [];
    const removes: string[] = [];
    for (const [name, want] of a.overlay) {
        if (!isUnsent(a, flight, name, want)) continue;
        if (want === 'removed') removes.push(name);
        else upserts.push({ characterName: name, eidolonLevel: want });
    }
    upserts.sort((x, y) => (x.characterName < y.characterName ? -1 : 1));
    removes.sort();
    return { upserts, removes };
}

const hasUnsentEdits = (a: Account) => {
    const flight = flightOf(a);
    for (const [name, want] of a.overlay) if (isUnsent(a, flight, name, want)) return true;
    return false;
};

/**
 * Nothing unsent is left: the wait ends, and so do a backoff and its reason (review lows 1 and 2). Something unsent
 * with nothing to send it (rows or a result showed that a value the queue took as written is not: no edit started a
 * wait) goes at once.
 */
function quieted(a: Account): Account {
    if (hasUnsentEdits(a)) {
        return a.lastEditAt === null && !a.flush ? { ...a, flush: true } : a;
    }
    const next: Account = { ...a, firstEditAt: null, lastEditAt: null, flush: false };
    if (a.inFlight !== null) return next;
    const keep = a.reason === 'refused';
    return {
        ...next,
        retryAt: null,
        failures: 0,
        reason: keep ? 'refused' : null,
        message: keep ? a.message : null,
    };
}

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

/** Nothing of these accounts is unsent or on its way (every account when `ids` is left out). */
export function isAllSent(s: RosterEdits, ids?: readonly number[]): boolean {
    const list = ids ?? Object.keys(s.accounts).map(Number);
    return list.every((id) => !hasPending(s, id));
}

/**
 * The level a character added back gets (review M4, the orchestrator's choice): the level the account still holds
 * (an unsent removal undone), else E0 (a removal that was saved).
 */
export function restoreLevel(s: RosterEdits, id: number, name: string): number {
    const a = s.accounts[id];
    if (!a) return 0;
    const held = landedWant(a, name);
    return held === 'removed' ? 0 : held;
}

/**
 * The server rows of `id` changed (or arrived). Precondition: the rows were read from the cache when they are fed,
 * not earlier (`useRosterEditing` reads them inside its effect). Then rows fed after a call resolved hold that call's
 * writes (the SDK applies a call's rows to the cache before its promise resolves), so every
 * `confirmed` value goes: a row that differs from it was written afterwards (another tab or device, review M1; the
 * last write wins), and an overlay entry equal to it goes too unless a later value of ours is on its way or uncertain.
 * `fresh` (the view mounting, the rows replayed after a reconnect) also ends the uncertain values (`maybe`). Then every
 * overlay entry the rows settle goes. Edits for a character another tab changed meanwhile stay and are sent.
 */
export function setServer(
    s: RosterEdits,
    id: number,
    server: Characters,
    fresh = false,
): RosterEdits {
    // Rows read while the connection is down are the dropped connection's cache: they cannot hold the result of a
    // call that failed with it (a late effect of a render made before the drop feeds them; second fix pass). The
    // rows replayed after the reconnect are fed instead.
    if (!s.online) return s;
    const a = s.accounts[id] ?? blank();
    const flight = flightOf(a);
    const maybe = fresh ? NO_WANTS : a.maybe;
    let overlay = a.overlay;
    for (const [name, value] of a.confirmed) {
        if (overlay.get(name) !== value || rowWant(server, name) === value) continue;
        if (flight.has(name) || a.maybe.has(name)) continue;
        if (overlay === a.overlay) overlay = new Map(a.overlay);
        (overlay as Map<string, Want>).delete(name);
    }
    const next = prune({
        ...a,
        server,
        overlay,
        confirmed: NO_WANTS,
        maybe,
        awaitRows: false,
        awaitUntil: null,
        parked: false,
    });
    return put(s, id, quieted(next));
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
    for (const [name, want] of changes) overlay.set(name, want);
    // A refusal or a server failure is the last batch's; a new edit starts afresh (and sends again).
    const fresh = a.reason === 'refused' || a.reason === 'failed';
    let next = prune({
        ...a,
        overlay,
        // An edit is made in the open view: the rows come, a time-limited wait is enough.
        parked: false,
        reason: fresh ? null : a.reason,
        message: fresh ? null : a.message,
    });
    if (hasUnsentEdits(next)) {
        next = { ...next, firstEditAt: a.firstEditAt ?? now, lastEditAt: now };
    }
    return put(s, id, quieted(next));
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

/**
 * Leaving (the view, the tab hidden, the page closing): everything unsent goes at once, also an account stopped by a
 * server failure, which gets this one attempt (second review low 5). A new failure stops it again.
 */
export function requestLeaveFlush(s: RosterEdits): RosterEdits {
    let next = s;
    for (const [key, a] of Object.entries(s.accounts)) {
        if (!hasUnsentEdits(a)) continue;
        const failed = a.reason === 'failed';
        next = put(next, Number(key), {
            ...a,
            flush: true,
            parked: false,
            reason: failed ? null : a.reason,
            message: failed ? null : a.message,
        });
    }
    return next;
}

/** "Try again" after a server failure: what is unsent goes at once. */
export function retry(s: RosterEdits, id: number): RosterEdits {
    const a = s.accounts[id];
    if (a?.reason !== 'failed') return s;
    return put(s, id, quieted({ ...a, reason: null, message: null, flush: hasUnsentEdits(a) }));
}

/** The refusal's sentence is no longer shown (another account is shown, the view was left). */
export function dismissRefusal(s: RosterEdits, id?: number): RosterEdits {
    let next = s;
    for (const [key, a] of Object.entries(s.accounts)) {
        const k = Number(key);
        if (id !== undefined && k !== id) continue;
        if (a.reason === 'refused') next = put(next, k, { ...a, reason: null, message: null });
    }
    return next;
}

/**
 * The connection came back (true) or went (false). Back: what waited for it goes, once the rows are replayed
 * (`awaitRows`; the SDK reports the connection before it replays the subscriptions).
 */
export function setOnline(s: RosterEdits, online: boolean): RosterEdits {
    if (s.online === online) return s;
    let next: RosterEdits = { ...s, online };
    if (online) {
        for (const [key, a] of Object.entries(s.accounts)) {
            const offline = a.reason === 'offline';
            next = put(next, Number(key), {
                ...a,
                reason: offline ? null : a.reason,
                retryAt: offline ? null : a.retryAt,
                flush: offline ? hasUnsentEdits(a) : a.flush,
                awaitRows: a.server !== null,
                awaitUntil: null,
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
    // Turns (second review low 2): the account whose last send is oldest first (never sent: first of all).
    const lastOf = (id: number) => s.accounts[id]?.lastSentAt ?? Number.NEGATIVE_INFINITY;
    const ids = Object.keys(s.accounts)
        .map(Number)
        .sort((x, y) => (lastOf(x) === lastOf(y) ? x - y : lastOf(x) < lastOf(y) ? -1 : 1));
    /** Set once an account waits for the budget: no later account may take the calls it waits for. */
    let budgetHeldUntil: number | null = null;
    for (const id of ids) {
        let a = next.accounts[id] as Account;
        if (a.inFlight !== null || a.server === null || a.reason === 'failed' || a.parked) continue;
        const unsent = unsentOf(a);
        const calls = (unsent.upserts.length > 0 ? 1 : 0) + (unsent.removes.length > 0 ? 1 : 0);
        if (calls === 0) {
            if (a.flush) next = put(next, id, { ...a, flush: false });
            continue;
        }
        const due0 = dueOf(a, now);
        if (due0 === null) continue;
        let due = Math.max(due0, a.retryAt ?? 0);
        if (!next.online) {
            if (a.reason !== 'offline') next = put(next, id, { ...a, reason: 'offline' });
            continue;
        }
        if (a.awaitRows) {
            if (a.awaitUntil === null) {
                a = { ...a, awaitUntil: now + ROSTER_ROWS_WAIT_MS };
                next = put(next, id, a);
            }
            due = Math.max(due, a.awaitUntil as number);
        }
        if (due > now) {
            wake(due);
            continue;
        }
        if (budgetHeldUntil !== null) {
            wake(budgetHeldUntil);
            continue;
        }
        const window = next.sends;
        if (window.length + calls > ROSTER_CALL_LIMIT) {
            // The oldest sends that must leave the window first.
            const freeAt = window[window.length + calls - ROSTER_CALL_LIMIT - 1] as number;
            budgetHeldUntil = freeAt + ROSTER_CALL_WINDOW_MS;
            wake(budgetHeldUntil);
            continue;
        }
        const batch: Batch = { accountId: id, upserts: unsent.upserts, removes: unsent.removes };
        next = put(next, id, {
            ...a,
            inFlight: batch,
            // Sent without fresh rows when they did not come in time: the uncertain values stay uncertain until this
            // batch lands (`settled` ends them per name) or the rows are read fresh.
            awaitRows: false,
            awaitUntil: null,
            firstEditAt: null,
            lastEditAt: null,
            flush: false,
            lastSentAt: now,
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
    const maybe = new Map(a.maybe);
    const land = (name: string, value: Want) => {
        maybe.delete(name);
        if (rowWant(a.server, name) === value) confirmed.delete(name);
        else confirmed.set(name, value);
    };
    if (outcome.upserted) for (const u of batch.upserts) land(u.characterName, u.eidolonLevel);
    if (outcome.removed) for (const name of batch.removes) land(name, 'removed');
    const base: Account = { ...a, inFlight: null, confirmed, maybe };
    const done = (next: Account) => put(s, id, quieted(prune(next)));
    const failure = outcome.failure;
    if (!failure) {
        return done({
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
            return done({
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
            const unknown = failure.kind === 'unknown';
            if (unknown) {
                const mark = (name: string, value: Want) => {
                    const before = maybe.get(name);
                    maybe.set(name, before === undefined || before === value ? value : '?');
                };
                if (!outcome.upserted)
                    for (const u of batch.upserts) mark(u.characterName, u.eidolonLevel);
                if (!outcome.removed) for (const name of batch.removes) mark(name, 'removed');
            }
            return done({
                ...base,
                flush: true,
                failures,
                reason: 'offline',
                message: null,
                retryAt: now + backoff(failures),
                awaitRows: unknown || base.awaitRows,
                awaitUntil: unknown ? now + ROSTER_ROWS_WAIT_MS : base.awaitUntil,
            });
        }
        case 'internal':
            return done({ ...base, flush: false, retryAt: null, reason: 'failed', message: null });
        case 'stale': {
            // The rows the batch was worked out against are behind: drop the name and resend once the rows are
            // read again, not one refused call per name (fix pass S4).
            const name = failure.name;
            const sent = flightOf(a).get(name);
            if (sent === undefined) {
                // Names something the batch did not carry (a changed text): not a stale row of ours. Kept, shown as
                // a failure with "Try again", never resent on its own (second review low 3).
                return done({
                    ...base,
                    flush: false,
                    retryAt: null,
                    reason: 'failed',
                    message: null,
                });
            }
            const overlay = new Map(base.overlay);
            // Our own earlier removal of it may have landed (its result was not known): the rest of the batch is
            // likely gone too, but which call landed cannot be told apart, so nothing is guessed. The account waits
            // for the rows instead, with no time limit (`parked`; second review low 1): a landed "Remove all" with
            // the view closed costs one refused call, not one per name every 5 s. The rows come when the view opens;
            // leaving the page sends once more.
            const parked = sent === 'removed' && a.maybe.get(name) === 'removed';
            maybe.delete(name);
            if (sent === 'removed') {
                // "Not found on this account": the account does not have it, whatever the rows say yet. A newer
                // edit of that name stays and is sent.
                if (rowWant(a.server, name) === 'removed') confirmed.delete(name);
                else confirmed.set(name, 'removed');
            } else {
                // "Invalid character": the name cannot be saved at all.
                overlay.delete(name);
                confirmed.delete(name);
            }
            return done({
                ...base,
                overlay,
                flush: true,
                awaitRows: true,
                awaitUntil: now + ROSTER_ROWS_WAIT_MS,
                parked,
            });
        }
        case 'gone':
            return forget(s, id);
        case 'refused': {
            // Roll back what the refused call and the call it stopped carried (an entry changed since stays). A value
            // an earlier call wrote is what the account holds, so the entry falls back to it.
            const overlay = new Map(base.overlay);
            const back = (name: string, sent: Want) => {
                if (overlay.get(name) !== sent) return;
                const held = confirmed.get(name);
                if (held === undefined) overlay.delete(name);
                else overlay.set(name, held);
            };
            if (!outcome.upserted)
                for (const u of batch.upserts) back(u.characterName, u.eidolonLevel);
            if (!outcome.removed) for (const name of batch.removes) back(name, 'removed');
            return done({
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
        if (a.reason === 'failed') return { kind: 'failed' };
        const due = Math.max(dueOf(a, now) ?? now, a.retryAt ?? 0, a.awaitUntil ?? 0);
        return { kind: 'waiting', due };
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

export const ROSTER_STALE_PATTERNS = [
    /^Character "(.+)" not found on this account$/,
    /^Invalid character: "(.+)"$/,
] as const;

/** A refusal's text as a `Failure` (the caller handles errors that are not refusals). */
export function failureOfRefusal(text: string): Failure {
    if (text === ROSTER_REFUSAL.tooFast) return { kind: 'too-fast' };
    if (text === ROSTER_REFUSAL.accountNotFound || text === ROSTER_REFUSAL.notYours)
        return { kind: 'gone' };
    for (const pattern of ROSTER_STALE_PATTERNS) {
        const stale = pattern.exec(text);
        if (stale?.[1]) return { kind: 'stale', name: stale[1] };
    }
    return { kind: 'refused', message: text };
}
