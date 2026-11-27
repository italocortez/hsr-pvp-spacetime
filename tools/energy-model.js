#!/usr/bin/env node
/**
 * SpacetimeDB energy model: the app's monthly Maincloud energy (TeV) in three separate classes, reducer calls, egress
 * and storage, against the hard budget of 100,000 TeV a month (CLAUDE.md section 2; DECISIONS.md A16, A41).
 *
 * Corrected in ENG1 (2026-11-26, user: "we can have our energy model corrected"). The old model assumed 50 cursor
 * calls a second where the module caps them at 20, multiplied "active lobbies" by minutes a day and a duty cycle
 * instead of matches by drafting minutes, printed gigabytes of initial subscription load where the measured cold
 * loads are tens of kilobytes, and listed private tables as public.
 *
 * MEASURED (the dev egress meter on test1, bytes received on the socket; or a value in the module's code):
 *   - Cold loads per route: docs/frontend/subscriptions.md, Decision 1 (cold /costs 40.8 kB with the reference set
 *     and the default cost set; cold /teambuilder 41,434 B, S14.3a) and Decision 6 (cold / 626 B, S14.4p; cold
 *     /lobbies 803 B, S14.5a2); docs/frontend/pages.md, "Sign in (M5b)" (338 B), "Create lobby (S14.4c)" (+477 B a
 *     dialog open, +609 B with a guest's creation), "Profile (S14.5a)" (/profile 1,683 B; the avatar picker, the
 *     reference set without costs, +16.9 kB), "Profile: roster, game accounts (S14.5b2)" (1,144 B), "Profile: stats
 *     view (S14.5d2)" (17.1 kB), "Profile: achievements and the player card (S14.5e)" (1,764 B). All for a visitor or
 *     a new guest: a verified user's own rows were never measured (no Discord sign-in for an agent).
 *   - Reference row sizes (client cache, BSATN): docs/frontend/subscriptions.md, Decision 1 (1,855 rows, 154.5 kB).
 *   - Code values: the server's cursor cap, AbuseConfig.cursorMinIntervalMs = 50 ms = 20 Hz per member
 *     (ABUSE_CONFIG_DEFAULTS in spacetimedb/src/helpers/lobby/abuseControls.ts, enforced against LobbyCursorStamp in
 *     spacetimedb/src/reducers/lobby/cursor.ts, which accepts cursors in Drafting, Equipping and Scoring only and
 *     drops spectators); run_lobby_gc every 15 min (reducers/lobby/lobbyGc.ts); run_identity_gc every 7 days
 *     (reducers/identity/identityGc.ts); the 50-line chat window (helpers/lobby/chatWindow.ts); 20 Classic steps for
 *     the system preset (helpers/draft/draftSequences.ts, helpers/lobby/systemPreset.ts: Classic, four bans, Halves,
 *     60 s turns); at most 3 players and 1 coach a team, 20 members a lobby (docs/lobby/architecture.md).
 * COMPUTED, not measured: row sizes from the module's column types (BSATN: 4 B plus the content per string, 1 B per
 *   enum tag, bool or option tag; ROWS and TABLES below) and message framing from the SDK's message types
 *   (node_modules/spacetimedb/src/sdk/client_api/types.ts: TransactionUpdate, ReducerResult, BsatnRowList), so the
 *   bytes a cursor event, a match action, a chat line or a room reload send to each member; a verified user's own rows.
 * ASSUMED: every usage figure in SCENARIOS and MATCH_FLOW (users, sessions, routes, matches, drafting minutes,
 *   pointers, send rate, moving share, members watching, actions a match), and three billing points: every reducer
 *   call costs the pricing page's average (2,500 TeV for about 3,000,000 calls; the real cost follows CPU and the
 *   bytes scanned and written), client-to-server bytes are free, and storage is table rows only (no indexes, no
 *   commit log). Small server messages are taken as sent uncompressed.
 *
 * Rates (checked against https://spacetimedb.com/pricing on 2026-11-26: the free 2,500 TeV equal about 3,000,000
 * function calls, 12.5 GB of egress or 1 GB of table storage): 840 TeV per million reducer calls, 2,000 TeV per
 * 10 GB of egress, 2,592 TeV per GB of storage a month. GB = 10^9 bytes.
 *
 * Usage: node tools/energy-model.js [--scenario today|growth|worst] [--all] [--months n] [overrides]; --help lists
 * every option. A dependency-free ES module (the repo is "type": "module"): the pure functions are exported for
 * test/backend/tools/energy-model.unit.test.ts, and the report runs only when the file is started with node.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ─── Rates ───────────────────────────────────────────────────────────────────────────────────────────────────────

export const ENERGY = {
    PER_1M_REDUCER_CALLS: 840,
    PER_10GB_EGRESS: 2000,
    PER_1GB_STORAGE: 2592, // a month
    MONTHLY_BUDGET: 100000,
};

export const GB = 1e9;
export const MINUTES_PER_MONTH = 30 * 24 * 60;

export const tevForCalls = (calls) => (calls / 1e6) * ENERGY.PER_1M_REDUCER_CALLS;
export const tevForEgress = (bytes) => (bytes / GB / 10) * ENERGY.PER_10GB_EGRESS;
export const tevForStorage = (bytes) => (bytes / GB) * ENERGY.PER_1GB_STORAGE;
export const budgetShare = (tev) => tev / ENERGY.MONTHLY_BUDGET;

// ─── Measured inputs ─────────────────────────────────────────────────────────────────────────────────────────────

/** Bytes received on the socket for a cold load (dev egress meter, test1), and their source. */
export const MEASURED = {
    serverCursorCapHz: 1000 / 50, // AbuseConfig.cursorMinIntervalMs = 50 (helpers/lobby/abuseControls.ts)
    coldLoad: {
        landing: { bytes: 626, source: 'docs/frontend/subscriptions.md, Decision 6, S14.4p: cold / as a visitor' },
        costsOrTeambuilder: {
            bytes: 41434,
            source: 'docs/frontend/subscriptions.md, Decision 1: cold /teambuilder 41,434 B (cold /costs 40.8 kB)',
        },
        baseReferenceSet: {
            bytes: 16900,
            source: 'docs/frontend/pages.md, "Profile (S14.5a)": opening the avatar picker, +16.9 kB',
        },
        profile: { bytes: 1683, source: 'docs/frontend/pages.md, "Profile (S14.5a)": cold /profile, new guest' },
        stats: { bytes: 17100, source: 'docs/frontend/pages.md, "Profile: stats view (S14.5d2)": cold, new guest' },
        lobbies: { bytes: 803, source: 'docs/frontend/subscriptions.md, Decision 6, S14.5a2: cold /lobbies, guest' },
        guestCreation: {
            bytes: 609,
            source: 'docs/frontend/pages.md, "Create lobby (S14.4c)": first open as a visitor, guest creation included',
        },
        signIn: { bytes: 338, source: 'docs/frontend/pages.md, "Sign in (M5b)": a Discord sign-in attempt' },
    },
    /** Client cache bytes per row of the reference tables: docs/frontend/subscriptions.md, Decision 1 (S14.2). */
    referenceRowBytes: {
        hsr_character: 15000 / 83,
        hsr_lightcone: 30000 / 156,
        archetype: 500 / 12,
        hsr_character_archetype: 4400 / 110,
        hsr_character_cost: 34700 / 498,
        hsr_lightcone_cost: 65900 / 936,
        hsr_synergy_cost: 3900 / 60,
        achievement: 357 / 3, // docs/frontend/pages.md, "Profile: achievements and the player card (S14.5e)"
    },
    referenceRows: {
        hsr_character: 83,
        hsr_lightcone: 156,
        archetype: 12,
        hsr_character_archetype: 110,
        costRowsPerSet: { hsr_character_cost: 498, hsr_lightcone_cost: 936, hsr_synergy_cost: 60 },
    },
    lobbyGcRunsPerMonth: MINUTES_PER_MONTH / 15, // run_lobby_gc every 15 minutes (reducers/lobby/lobbyGc.ts)
    identityGcRunsPerMonth: 30 / 7, // run_identity_gc every 7 days (reducers/identity/identityGc.ts)
};

// ─── Computed: row sizes ─────────────────────────────────────────────────────────────────────────────────────────

const TOKEN_BYTES = {
    bool: 1, u8: 1, i8: 1, enum: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4, u64: 8, i64: 8, f64: 8, ts: 8,
    id: 32, audit: 24, schedule: 9,
};

/**
 * Bytes of one column token (BSATN): a type name (TOKEN_BYTES; `audit` = the four audit columns), a number (raw
 * bytes, a struct summed by hand), `sN` (a string of N bytes: 4 + N), `o` (an absent option: 1), `o:<token>` (a
 * present option: 1 + the token), `aN:<token>` (an array of N items: 4 + N times the token).
 */
export function tokenBytes(token) {
    if (Object.hasOwn(TOKEN_BYTES, token)) return TOKEN_BYTES[token];
    if (/^\d+$/.test(token)) return Number(token);
    const str = /^s(\d+)$/.exec(token);
    if (str) return 4 + Number(str[1]);
    if (token === 'o') return 1;
    if (token.startsWith('o:')) return 1 + tokenBytes(token.slice(2));
    const arr = /^a(\d+):(.+)$/.exec(token);
    if (arr) return 4 + Number(arr[1]) * tokenBytes(arr[2]);
    throw new Error(`Unknown row token "${token}"`);
}

/** Bytes of a row from a space-separated column spec (see tokenBytes). */
export function rowBytes(spec) {
    return spec.trim().split(/\s+/).reduce((sum, token) => sum + tokenBytes(token), 0);
}

/**
 * The rows the match room receives (views/lobbyViews.ts, views/matchViews.ts, tables/lobby/lobbyCursorEvent.ts).
 * Average string lengths: names and labels 10, join code 6, chat line 40, lineup groups JSON 120.
 */
export const ROWS = {
    cursorEvent: 'u32 u32 f32 f32 ts', // lobby_cursor_event: lobbyId, senderJoinSeq, x, y, timestamp
    // view_my_match_steps: id, lobbyId, sequence, actorUserId, anonymousLabel?, actorSlot, action, payload (Pick: tag,
    // name, eidolon, cost = 20), timestamp
    stepView: 'u32 u32 u32 u32 o enum enum 20 ts',
    // view_my_match_session (no audit): lobbyId, turnIndex, draftSequence (20 steps of 2), timerState (turnStartAt,
    // two reserves, isPaused, accumulatedPauseMs, reserveUsedMs, inReserve, two reserveMarks), auction fields, budgets
    sessionView: 'u32 u32 a20:2 ts u32 u32 bool u32 u32 bool a2:12 bool enum u8 u8 o o enum f32 f32 f32 f32 u8 u8',
    // view_my_lobby returns the whole Lobby row (tables/lobby/lobby.ts), audit columns included
    lobbyRow: 'u32 s6 u32 s10 s10 u8 enum enum enum enum u32 u32 u32 i32 u32 i32 i32 i32 enum u8 u8 f32 f32 f32 ' +
        'bool bool bool bool bool bool bool bool o o bool bool bool bool enum bool u32 bool enum o enum ts enum u32 audit',
    // view_my_lobby_members: memberKey, lobbyId, joinSeq, userId, label, slot, presence, four flags, avatar, title,
    // mmrByMode (3), accountRating, accountCount, disconnectActionAt
    memberView: 'u64 u32 u32 u32 s10 enum enum bool bool bool bool o:s10 o:u32 o:a3:u32 o:u32 o:u8 o',
    chatView: 'u32 u32 u32 enum s40 o o ts', // view_my_lobby_chat
    // view_lobby_browser: id, name, joinCode?, hostLabel, eight enums, five counts, four flags, stage, createdDate,
    // tournamentName?, costSetName?
    browserRow: 'u32 s12 o:s6 s10 enum enum enum enum enum enum enum enum u8 u8 u8 u8 u8 bool bool bool bool enum ts o o:s12',
    lineupView: 'u32 u32 enum s120 u32 u32', // view_my_lineups
    resultView: 'u32 o u32 bool enum o o o o o enum o o o o o o o o o', // view_my_match_result (one record)
    gameView: 'u32 enum o:s80 o:s80 o:u32 o:u32 o:u64 o:u64 u8 u8 o:i32 o:i32 o enum bool bool o o', // a game row
    bracketRow: 'u32 u32 s6 enum u32 u32 o o:u32 o:u32 bool bool o:u32 u8 o:u32 u8 u8 u8 o:ts enum o:u32 o:u32 o:enum ' +
        'u8 u8 o audit', // bracket_match (public)
    participantView: 'u32 u32 enum o:s10 s10 bool', // a tournament participant row (views/tournamentViews.ts)
};

// ─── Computed: message framing (client_api/types.ts) ─────────────────────────────────────────────────────────────

/** Fixed parts of a server message, BSATN, from the SDK's generated message types. */
export const PROTOCOL = {
    messageHeader: 2, // the compression tag byte + the ServerMessage variant tag
    querySetsLength: 4, // TransactionUpdate.querySets array length
    querySet: 8, // QuerySetUpdate: querySetId u32 + tables array length u32 (one query set per subscription)
    callerReply: 4 + 8 + 1 + 4, // ReducerResult: requestId, timestamp, outcome tag, empty retValue length
    emptyReply: 2 + 4 + 8 + 1, // ReducerResult with ReducerOutcome.OkEmpty (a dropped cursor call)
};

/** A BsatnRowList: size hint tag, then FixedSize (u16) or RowOffsets (u64 per row), then the bytes with a length. */
export function rowListBytes(rows, fixedSize = false) {
    const total = rows.reduce((sum, b) => sum + b, 0);
    return 1 + (fixedSize ? 2 : 4 + 8 * rows.length) + 4 + total;
}

/**
 * One TransactionUpdate to a subscriber: `updates` = [{ table, inserts: [bytes], deletes: [bytes], event, fixed }].
 * An event table sends `events` only; a persistent table or a view sends inserts and deletes (an updated view row
 * is the old row deleted and the new row inserted).
 */
export function transactionUpdateBytes(updates) {
    let bytes = PROTOCOL.messageHeader + PROTOCOL.querySetsLength;
    for (const u of updates) {
        bytes += PROTOCOL.querySet + 4 + u.table.length + 4 + 1; // table name, rows array length, variant tag
        bytes += rowListBytes(u.inserts ?? [], u.fixed);
        if (!u.event) bytes += rowListBytes(u.deletes ?? [], u.fixed);
    }
    return bytes;
}

/** One SubscribeApplied for a single-table subscription: requestId, querySetId, tables length, name, rows. */
export function subscribeAppliedBytes(table, rows) {
    return PROTOCOL.messageHeader + 4 + 4 + 4 + 4 + table.length + rowListBytes(rows);
}

const rb = (key) => rowBytes(ROWS[key]);
const repeat = (bytes, n) => Array.from({ length: Math.max(0, Math.round(n)) }, () => bytes);

/** Bytes each member receives per event or action, computed from ROWS and PROTOCOL. */
export const MESSAGE = {
    // One accepted cursor to each subscriber of `lobby_cursor_event WHERE lobby_id = X` (members, the sender too).
    cursorEvent: transactionUpdateBytes([
        { table: 'lobby_cursor_event', inserts: [rb('cursorEvent')], event: true, fixed: true },
    ]),
    // A draft, equip or result action: one new step, the session row and the stamped lobby row (old and new).
    matchAction: transactionUpdateBytes([
        { table: 'view_my_match_steps', inserts: [rb('stepView')] },
        { table: 'view_my_match_session', inserts: [rb('sessionView')], deletes: [rb('sessionView')] },
        { table: 'view_my_lobby', inserts: [rb('lobbyRow')], deletes: [rb('lobbyRow')] },
    ]),
    // A join, seat, account or ready change: one member row and the stamped lobby row (old and new).
    setupAction: transactionUpdateBytes([
        { table: 'view_my_lobby_members', inserts: [rb('memberView')], deletes: [rb('memberView')] },
        { table: 'view_my_lobby', inserts: [rb('lobbyRow')], deletes: [rb('lobbyRow')] },
    ]),
    chatLine: transactionUpdateBytes([{ table: 'view_my_lobby_chat', inserts: [rb('chatView')] }]),
    browserChange: transactionUpdateBytes([
        { table: 'view_lobby_browser', inserts: [rb('browserRow')], deletes: [rb('browserRow')] },
    ]),
    bracketChange: transactionUpdateBytes([
        { table: 'bracket_match', inserts: [rb('bracketRow')], deletes: [rb('bracketRow')] },
    ]),
};

// ─── Assumed: the match flow ─────────────────────────────────────────────────────────────────────────────────────

/** Assumed counts per match (reducers from spacetimedb/src/index.ts), the same in every scenario. */
export const MATCH_FLOW = {
    settingsCalls: 2, // update_lobby_settings
    accountCallsPerPlayer: 1, // select_match_account
    readyCallsPerPlayer: 1.25, // confirm_ready, now and then unconfirm_ready
    pauseCalls: 2, // pause_draft + resume_draft
    undoCalls: 0.5, // undo_last_step
    timerExpiries: 2, // turns that run out; timer_expiry_classic / _auction are client-triggered: every tab calls once
    equipCalls: 16, // equip_lightcone, one per drafted character (8 a team in Halves)
    eidolonCalls: 4, // set_eidolon
    lineupCalls: 4, // arrange_lineup
    stageCalls: 2, // advance_stage
    scoreCalls: 4, // record_group_scores
    confirmCalls: 3, // confirm_game for each side, close_game
    finalizeCalls: 1, // finalize_match_result
    chatLines: 15, // send_chat_message
    roomMinutes: 60, // Waiting to finalization: sets the live lobbies (storage) and the open lobbies (browser)
    rankedShare: 0.5, // matches that write mmr_history
    reconnectsPerMember: 0.5, // room reloads per member a match; each downloads the room again
    disconnectChecksPerMember: 0.3, // run_referee_transfer_check (a disconnect in a live stage, 15 s grace)
    browserWatcherShare: 0.3, // of the users online, the share on /lobbies at a given moment
    tournamentPageVisitsPerParticipant: 10,
    tournamentViewerShare: 0.3, // of the participants, the share watching the bracket when a match is decided
};

// ─── Scenarios ───────────────────────────────────────────────────────────────────────────────────────────────────

const TODAY = {
    label: 'Today: a small community',
    about: '100 active users, 10 matches a day; a plausible first season after the prod launch (S13)',
    // People and sessions
    activeUsers: 100,
    verifiedShare: 0.6, // Discord-linked; the rest are guests
    sessionsPerUserPerDay: 1,
    visitorSessionsPerMonth: 600,
    newGuestsPerMonth: 60,
    signInsPerVerifiedUser: 1, // Discord sign-ins a month (new device or cleared storage)
    reconnectsPerSession: 0.3,
    concurrentUsers: 10,
    charactersOwned: 50, // per game account
    // Share of sessions that open each route (the reference set is kept for the session, so it is paid once)
    routeShares: { costsOrTeambuilder: 0.3, baseReferenceOnly: 0.1, lobbies: 0.5, profile: 0.4, stats: 0.15, loadouts: 0.15 },
    accountCallsPerVerifiedUser: 10, // roster batches, save_loadout, profile edits, calendar, titles (a month)
    accountCallsPerGuest: 1,
    // Matches
    matchesPerMonth: 300,
    playersPerMatch: 2,
    membersPerMatch: 5, // everyone in the room: players, coaches, referee, spectators
    auctionShare: 0.2,
    classicDraftSteps: 20, // the system preset: Classic, four bans, Halves
    auctionActions: 150, // nominations, bids and passes of an auction draft, bans included
    // Cursor: matches x drafting minutes x pointers x send rate x moving share
    draftingMinutes: 15, // a 20-step draft at about 30 s a turn plus equipping; cursors are shown in these stages
    pointers: 3, // players and coaches who send (spectators never do, D-34)
    sendRateHz: 20, // the client's rate while the pointer moves (no client sends yet; the server caps at 20)
    movingShare: 0.3, // share of the drafting time a pointer moves (the client sends only then)
    // Tournaments and data
    tournamentsPerMonth: 1,
    participantsPerTournament: 16,
    bracketMatchesPerTournament: 15,
    publishedCostSets: 1,
};

const GROWTH = {
    ...TODAY,
    label: 'Growth: 900 matches a month',
    about: 'the case of the 2026-11-26 review: 300 active users, 30 matches a day',
    activeUsers: 300,
    verifiedShare: 0.7,
    visitorSessionsPerMonth: 3000,
    newGuestsPerMonth: 200,
    concurrentUsers: 30,
    routeShares: { ...TODAY.routeShares },
    matchesPerMonth: 900,
    membersPerMatch: 6,
    tournamentsPerMonth: 4,
    participantsPerTournament: 32,
    bracketMatchesPerTournament: 31,
    publishedCostSets: 3,
};

const WORST = {
    ...GROWTH,
    label: 'Worst case: an upper bound, not a forecast',
    about: "growth's 900 matches and 15 drafting minutes with all 8 pointer seats at the server's 20 Hz cap for " +
        'all drafting time, 20 members in every room, every draft an auction',
    routeShares: { ...TODAY.routeShares },
    playersPerMatch: 6,
    membersPerMatch: 20,
    auctionShare: 1,
    pointers: 8,
    sendRateHz: MEASURED.serverCursorCapHz,
    movingShare: 1,
};

export const SCENARIOS = { today: TODAY, growth: GROWTH, worst: WORST };
export const SCENARIO_ALIASES = { current: 'today' }; // the old command line's default name

/** A scenario by name (or alias), deep-copied so overrides never touch the preset. */
export function getScenario(name) {
    const key = SCENARIO_ALIASES[name] ?? name;
    const s = SCENARIOS[key];
    if (!s) return undefined;
    return { ...s, key, routeShares: { ...s.routeShares } };
}

// ─── Derived counts ──────────────────────────────────────────────────────────────────────────────────────────────

/** Counts every class uses, from the scenario's assumptions and MATCH_FLOW. */
export function derive(s) {
    const F = MATCH_FLOW;
    const verified = s.activeUsers * s.verifiedShare;
    const guests = s.activeUsers - verified;
    const userSessions = s.activeUsers * s.sessionsPerUserPerDay * 30;
    const sessions = userSessions + s.visitorSessionsPerMonth;
    const draftActions = (1 - s.auctionShare) * s.classicDraftSteps + s.auctionShare * s.auctionActions;
    const postDraftActions = F.equipCalls + F.eidolonCalls + F.lineupCalls + F.stageCalls;
    const resultActions = F.scoreCalls + F.confirmCalls + F.finalizeCalls;
    const draftControlCalls = F.pauseCalls + F.undoCalls;
    // create_lobby, join_lobby, set_team_slot (one per pointer seat), select_match_account and confirm_ready per
    // player, update_lobby_settings, start_draft, leave_lobby per member
    const setupCalls = 1 + (s.membersPerMatch - 1) + s.pointers +
        s.playersPerMatch * (F.accountCallsPerPlayer + F.readyCallsPerPlayer) + F.settingsCalls + 1 + s.membersPerMatch;
    const timerCalls = F.timerExpiries * s.membersPerMatch;
    const roomActions = draftActions + draftControlCalls + postDraftActions + resultActions;
    const stepsRecorded = draftActions + postDraftActions + F.pauseCalls / 2 + F.undoCalls + 2;
    const liveLobbies = Math.max(1, (s.matchesPerMonth * F.roomMinutes) / MINUTES_PER_MONTH);
    return {
        verified, guests, userSessions, sessions, connections: sessions * (1 + s.reconnectsPerSession),
        draftActions, postDraftActions, resultActions, draftControlCalls, setupCalls, timerCalls, roomActions,
        stepsRecorded, liveLobbies, accounts: verified * 1.2,
        browserWatchers: s.concurrentUsers * F.browserWatcherShare,
        tournamentParticipants: s.tournamentsPerMonth * s.participantsPerTournament,
        bracketMatches: s.tournamentsPerMonth * s.bracketMatchesPerTournament,
    };
}

// ─── Reducer calls and the cursor ────────────────────────────────────────────────────────────────────────────────

/**
 * The cursor stream for a month: pointer-seconds = matches x drafting minutes x 60 x pointers x moving share.
 * Calls = pointer-seconds x the client's send rate (every call is billed, accepted or dropped); accepted events =
 * pointer-seconds x min(send rate, server cap). Each accepted event goes to every member (the sender included) and
 * wraps the sender's reply; each dropped call returns an empty reply to the sender.
 */
export function cursorMonthly(s, capHz = MEASURED.serverCursorCapHz) {
    const pointerSeconds = s.matchesPerMonth * s.draftingMinutes * 60 * s.pointers * s.movingShare;
    const calls = pointerSeconds * s.sendRateHz;
    const accepted = pointerSeconds * Math.min(s.sendRateHz, capHz);
    const dropped = calls - accepted;
    const recipients = Math.max(s.membersPerMatch, s.pointers); // every pointer is a member
    const egressBytes = accepted * (recipients * MESSAGE.cursorEvent + PROTOCOL.callerReply) +
        dropped * PROTOCOL.emptyReply;
    return {
        pointerSeconds, calls, accepted, dropped, recipients, egressBytes,
        callsTev: tevForCalls(calls), egressTev: tevForEgress(egressBytes),
        tev: tevForCalls(calls) + tevForEgress(egressBytes),
    };
}

/** Reducer call classes for a month: [{ label, calls, reducers }]. */
export function reducerCallItems(s) {
    const d = derive(s);
    const F = MATCH_FLOW;
    const m = s.matchesPerMonth;
    const perTournament = 1 + 3 + 3 + 4 + 5 + // create, updates, generate and seed, stage advances, finalize ticks
        s.participantsPerTournament * (1 + 0.5 + 1 + 1 + 0.5) + // register, approve, check in, lock accounts, teams
        s.bracketMatchesPerTournament * 3.3; // create_tournament_lobby, resolve, validate, sometimes set_match_sides
    return [
        { label: 'Cursor calls', calls: cursorMonthly(s).calls, reducers: 'broadcast_cursor (accepted or dropped)' },
        {
            label: 'Match room: draft',
            calls: m * (d.draftActions + d.draftControlCalls + d.timerCalls),
            reducers: 'pick_character, ban_character, nominate_character, place_bid, pass_bid, undo_last_step, ' +
                'pause_draft, resume_draft, timer_expiry_classic, timer_expiry_auction',
        },
        {
            label: 'Match room: equip and results',
            calls: m * (d.postDraftActions + d.resultActions),
            reducers: 'equip_lightcone, set_eidolon, arrange_lineup, advance_stage, record_group_scores, ' +
                'confirm_game, close_game, finalize_match_result',
        },
        {
            label: 'Match room: lobby setup',
            calls: m * d.setupCalls,
            reducers: 'create_lobby, join_lobby, set_team_slot, select_match_account, confirm_ready, ' +
                'update_lobby_settings, start_draft, leave_lobby',
        },
        { label: 'Chat', calls: m * F.chatLines, reducers: 'send_chat_message' },
        { label: 'Connections', calls: d.connections * 2, reducers: 'client_connected, client_disconnected' },
        {
            label: 'Sign-in and guests',
            calls: s.newGuestsPerMonth + d.verified * s.signInsPerVerifiedUser * 3,
            reducers: 'login_as_guest; request_link_code, linker_present_code, confirm_link',
        },
        {
            label: 'Account pages',
            calls: d.verified * s.accountCallsPerVerifiedUser + d.guests * s.accountCallsPerGuest,
            reducers: 'batch_upsert_characters, batch_remove_characters, save_loadout, update_display_name, ' +
                'update_avatar, calendar reducers, set_displayed_achievement',
        },
        {
            label: 'Tournaments',
            calls: s.tournamentsPerMonth * perTournament,
            reducers: 'create_tournament, register_for_tournament, check_in_tournament, lock_tournament_accounts, ' +
                'generate_bracket, create_tournament_lobby, resolve_bracket_match, run_tournament_finalize',
        },
        {
            label: 'Scheduled jobs',
            calls: MEASURED.lobbyGcRunsPerMonth + MEASURED.identityGcRunsPerMonth +
                m * s.membersPerMatch * F.disconnectChecksPerMember,
            reducers: 'run_lobby_gc (every 15 min), run_identity_gc (weekly), run_referee_transfer_check',
        },
    ];
}

// ─── Egress ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** The room's first download per member: lobby, members, session, steps, chat window, lineups, result and game. */
export function roomColdLoadBytes(s) {
    const d = derive(s);
    return subscribeAppliedBytes('view_my_lobby', [rb('lobbyRow')]) +
        subscribeAppliedBytes('view_my_lobby_members', repeat(rb('memberView'), s.membersPerMatch)) +
        subscribeAppliedBytes('view_my_match_session', [rb('sessionView')]) +
        subscribeAppliedBytes('view_my_match_steps', repeat(rb('stepView'), d.stepsRecorded)) +
        subscribeAppliedBytes('view_my_lobby_chat', repeat(rb('chatView'), Math.min(50, MATCH_FLOW.chatLines))) +
        subscribeAppliedBytes('view_my_lineups', repeat(rb('lineupView'), 2)) +
        subscribeAppliedBytes('view_my_match_result', [rb('resultView')]) +
        subscribeAppliedBytes('view_my_match_result_games', [rb('gameView')]);
}

/** Cold-load bytes of one session, by route share (measured loads; a verified user's own rows computed). */
export function sessionBytes(s) {
    const L = MEASURED.coldLoad;
    const r = s.routeShares;
    const d = derive(s);
    const signedInShare = d.sessions > 0 ? d.userSessions / d.sessions : 0;
    const verifiedShareOfUsers = s.verifiedShare;
    // A verified user's own rows, computed: view_my_roster about 90 B per owned character, the stats and MMR rows
    // 1.5 kB (docs/frontend/pages.md, "Profile (S14.5a)"); the stats views about 11 kB (an average user; that page
    // computes about 60 kB for a heavy user, the reference set included); ten loadouts 2.7 kB (docs/loadout).
    const ownProfileBytes = 90 * s.charactersOwned + 1500;
    const ownStatsBytes = 11000;
    const loadoutBytes = 2700;
    const openLobbiesBytes = derive(s).liveLobbies * rb('browserRow');
    return L.landing.bytes +
        r.costsOrTeambuilder * L.costsOrTeambuilder.bytes +
        r.baseReferenceOnly * L.baseReferenceSet.bytes +
        r.lobbies * (L.lobbies.bytes + openLobbiesBytes) +
        signedInShare * (
            r.profile * (L.profile.bytes + verifiedShareOfUsers * ownProfileBytes) +
            r.stats * (L.stats.bytes + verifiedShareOfUsers * ownStatsBytes) +
            r.loadouts * verifiedShareOfUsers * loadoutBytes
        );
}

/** Egress classes for a month: [{ label, bytes, basis }]. */
export function egressItems(s) {
    const d = derive(s);
    const F = MATCH_FLOW;
    const m = s.matchesPerMonth;
    const perSession = sessionBytes(s);
    const nonCursorCalls = reducerCallItems(s).slice(1).reduce((sum, item) => sum + item.calls, 0);
    const tournamentPage = 300 + s.participantsPerTournament * (rb('participantView') + 60) +
        s.bracketMatchesPerTournament * rb('bracketRow'); // tournament row, participants and teams, bracket
    return [
        {
            label: 'Cursor events to the room',
            bytes: cursorMonthly(s).egressBytes,
            basis: `computed: ${MESSAGE.cursorEvent} B per accepted event per member, plus the sender's reply`,
        },
        {
            label: 'Match room resends',
            bytes: m * s.membersPerMatch * (d.roomActions * MESSAGE.matchAction + d.setupCalls * MESSAGE.setupAction),
            basis: `computed: ${MESSAGE.matchAction} B per action and ${MESSAGE.setupAction} B per setup call, per member`,
        },
        {
            label: 'Match room downloads',
            bytes: m * s.membersPerMatch * (1 + F.reconnectsPerMember) * roomColdLoadBytes(s),
            basis: `computed: ${int(roomColdLoadBytes(s))} B per member per entry or reload (the room at its fullest)`,
        },
        {
            label: 'Chat lines',
            bytes: m * F.chatLines * s.membersPerMatch * MESSAGE.chatLine,
            basis: `computed: ${MESSAGE.chatLine} B per line per member`,
        },
        {
            label: 'Lobby browser updates',
            bytes: m * (s.membersPerMatch + 6) * d.browserWatchers * MESSAGE.browserChange,
            basis: `computed: ${MESSAGE.browserChange} B per change per watcher`,
        },
        {
            label: 'Session cold loads',
            bytes: d.sessions * perSession,
            basis: `measured per route: ${int(perSession)} B per session by route share`,
        },
        {
            label: 'Session reconnects',
            bytes: d.sessions * s.reconnectsPerSession * perSession,
            basis: 'measured per route: a reconnect downloads what the session holds',
        },
        {
            label: 'Sign-in and guest creation',
            bytes: s.newGuestsPerMonth * MEASURED.coldLoad.guestCreation.bytes +
                d.verified * s.signInsPerVerifiedUser * MEASURED.coldLoad.signIn.bytes,
            basis: 'measured: 609 B a new guest, 338 B a Discord sign-in',
        },
        {
            label: 'Tournament pages',
            bytes: d.tournamentParticipants * F.tournamentPageVisitsPerParticipant * tournamentPage +
                d.bracketMatches * 3 * s.participantsPerTournament * F.tournamentViewerShare * MESSAGE.bracketChange,
            basis: `computed: about ${int(tournamentPage)} B a page, ${MESSAGE.bracketChange} B a bracket change`,
        },
        {
            label: 'Replies to other calls',
            bytes: nonCursorCalls * PROTOCOL.callerReply,
            basis: `computed: ${PROTOCOL.callerReply} B of ReducerResult per call`,
        },
    ];
}

// ─── Storage ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Every table of spacetimedb/src/schema.ts with its visibility, its row (a spec for rowBytes, or measured bytes) and
 * its row count after `months` of the scenario. Visibility as in tables/**: public tables are the reference set,
 * stats aggregates, tournaments and brackets, partner servers and admin alerts; lobby_cursor_event is a public
 * event table (no stored rows); everything else is private and read through views.
 */
export const TABLES = [
    // Reference data (public, measured row sizes)
    { name: 'hsr_character', vis: 'public', bytes: MEASURED.referenceRowBytes.hsr_character, rows: () => 83 },
    { name: 'hsr_lightcone', vis: 'public', bytes: MEASURED.referenceRowBytes.hsr_lightcone, rows: () => 156 },
    { name: 'archetype', vis: 'public', bytes: MEASURED.referenceRowBytes.archetype, rows: () => 12 },
    {
        name: 'hsr_character_archetype', vis: 'public', bytes: MEASURED.referenceRowBytes.hsr_character_archetype,
        rows: () => 110,
    },
    {
        name: 'hsr_character_cost', vis: 'public', bytes: MEASURED.referenceRowBytes.hsr_character_cost,
        rows: (s) => 498 * (1 + s.publishedCostSets),
    },
    {
        name: 'hsr_lightcone_cost', vis: 'public', bytes: MEASURED.referenceRowBytes.hsr_lightcone_cost,
        rows: (s) => 936 * (1 + s.publishedCostSets),
    },
    {
        name: 'hsr_synergy_cost', vis: 'public', bytes: MEASURED.referenceRowBytes.hsr_synergy_cost,
        rows: (s) => 60 * (1 + s.publishedCostSets),
    },
    { name: 'achievement', vis: 'public', bytes: MEASURED.referenceRowBytes.achievement, rows: () => 30 },
    { name: 'achievement_criteria', vis: 'public', spec: 'u32 u32 s12 s12 enum u32 o o o audit', rows: () => 60 },
    { name: 'season', vis: 'public', spec: 'u32 s12 ts o:ts bool audit', rows: () => 2 },
    { name: 'elo_config', vis: 'public', spec: 'u32 u8 u8 u8 u32 u32 u32 u32 u8 u32 audit', rows: () => 1 },
    { name: 'account_rating_config', vis: 'public', spec: 'u32 f64 f64 f64 f64 f64 f64 f64 f64 f64 audit', rows: () => 1 },
    { name: 'partner_server', vis: 'public', spec: 'u32 s8 s60 u32', rows: () => 12 },
    { name: 'admin_alert', vis: 'public', spec: 'u32 s18 ts ts u32 u32 bool ts o audit', rows: () => 2 },
    // Cost sets (private; published sets reach clients through view_published_cost_sets)
    { name: 'cost_set', vis: 'private', spec: 'u32 s16 u32 enum bool bool bool audit', rows: (s) => s.publishedCostSets + 1 },
    { name: 'cost_set_draft_character', vis: 'private', spec: 'u32 s10 enum enum 28 audit', rows: () => 498 },
    { name: 'cost_set_draft_lightcone', vis: 'private', spec: 'u32 s12 enum enum 20 audit', rows: () => 936 },
    { name: 'cost_set_draft_synergy', vis: 'private', spec: 'u32 s10 s10 enum enum f32 audit', rows: () => 60 },
    // Identity (private)
    {
        name: 'user', vis: 'private', spec: 'u32 s10 s10 bool enum s10 o o o:s7 o:s18 o:s10 o:ts audit',
        rows: (s) => s.activeUsers + 0.5 * s.newGuestsPerMonth, // idle guests are removed after 30 days
    },
    { name: 'user_identity', vis: 'private', spec: 'id u32 ts audit', rows: (s) => 1.5 * s.activeUsers },
    { name: 'user_presence', vis: 'private', spec: 'id u32 bool ts ts audit', rows: (s) => 1.5 * s.activeUsers },
    {
        name: 'user_rate_state', vis: 'private', spec: 'u32 ts u32 ts u32 ts u32 ts u32 ts u32 audit',
        rows: (s) => s.activeUsers,
    },
    { name: 'user_username_rate', vis: 'private', spec: 'u32 ts audit', rows: (s) => 0.3 * s.activeUsers },
    { name: 'user_display_name_rate', vis: 'private', spec: 'u32 ts audit', rows: (s) => 0.3 * s.activeUsers },
    { name: 'user_suspension', vis: 'private', spec: 'u32 s40 u32 audit', rows: () => 1 },
    { name: 'deleted_user', vis: 'private', spec: 'u32 s10 bool ts', rows: (s, mo) => 0.2 * s.newGuestsPerMonth * mo },
    { name: 'ban_record', vis: 'private', spec: 'u32 s7 s18 s40 u32 audit', rows: () => 2 },
    { name: 'server_identity', vis: 'private', spec: 'id enum s8 ts', rows: () => 3 },
    { name: 'link_request', vis: 'private', spec: 's8 id u32 ts o audit o o o o', rows: () => 1 },
    {
        name: 'player_relationship', vis: 'private', spec: 'u32 u32 enum enum u32 u32 u32 u32 u32 enum u8 audit',
        rows: (s) => 10 * s.activeUsers,
    },
    { name: 'user_deletion_job', vis: 'private', spec: 'u64 schedule u32 audit', rows: () => 0 },
    { name: 'identity_gc_job', vis: 'private', spec: 'u64 schedule', rows: () => 1 },
    // Roster and loadouts (private)
    {
        name: 'hsr_account', vis: 'private', spec: 'u32 u32 s9 s4 s10 bool bool bool bool u32 audit',
        rows: (s) => derive(s).accounts,
    },
    {
        name: 'hsr_account_character', vis: 'private', spec: 'u32 s10 u8 audit',
        rows: (s) => derive(s).accounts * s.charactersOwned,
    },
    {
        name: 'user_loadout', vis: 'private', spec: 'u32 u32 u8 u32 u32 s20 s240 audit',
        rows: (s) => 3 * s.activeUsers * s.verifiedShare,
    },
    {
        name: 'user_loadout_rate', vis: 'private', spec: 'u32 ts u32 u32 audit',
        rows: (s) => 0.5 * s.activeUsers * s.verifiedShare,
    },
    // Stats (player rows private, aggregates public)
    { name: 'mmr_rating', vis: 'private', spec: 'u32 enum u32 u32 o:u32 u32 audit', rows: (s) => 3 * s.activeUsers },
    {
        name: 'player_stat', vis: 'private', spec: 'u32 enum enum u32 u32 u32 u32 u32 enum u8 audit',
        rows: (s) => 6 * s.activeUsers,
    },
    {
        name: 'player_character_stat', vis: 'private',
        spec: 'u32 s10 enum enum u32 u32 u32 u32 enum u8 u32 u32 u32 u32 audit', rows: (s) => 40 * s.activeUsers,
    },
    {
        name: 'global_character_stat', vis: 'public', spec: 's10 enum enum u32 enum u8 u32 u32 u32 u32 u32 audit',
        rows: () => 83 * 12,
    },
    { name: 'leaderboard', vis: 'public', spec: 's8 u16 u32 s10 s10 u32 u32 u32 u32 audit', rows: () => 80 },
    { name: 'user_achievement', vis: 'private', spec: 'u32 u32 u32 u32 audit', rows: (s) => 3 * s.activeUsers },
    {
        name: 'mmr_history', vis: 'private', spec: 'u32 u32 enum u32 u32 u32 i32 o:u32 audit',
        rows: (s, mo) => s.matchesPerMonth * mo * s.playersPerMatch * MATCH_FLOW.rankedShare,
    },
    // Calendar (private)
    { name: 'availability_slot', vis: 'private', spec: 'u32 u32 ts ts enum audit', rows: (s) => 5 * s.activeUsers },
    { name: 'saved_calendar', vis: 'private', spec: 'u32 u32 bool audit', rows: (s) => 3 * s.activeUsers },
    {
        name: 'calendar_event', vis: 'private', spec: 'u32 u32 s30 ts ts o:u32 audit o:s60',
        rows: (s) => derive(s).bracketMatches + 30, // expired events are swept by the identity GC
    },
    {
        name: 'calendar_event_invite', vis: 'private', spec: 'u32 u32 audit enum o:ts',
        rows: (s) => 4 * (derive(s).bracketMatches + 30),
    },
    // Tournaments (tournament and bracket_match public, the rest private)
    {
        name: 'tournament', vis: 'public',
        spec: 'u32 s24 s200 u32 enum enum enum u32 u8 bool bool enum enum o bool u8 enum u8 u32 bool bool u8 u8 u8 u8 ' +
            'bool bool bool enum u32 bool bool o bool bool o:ts o:ts o o:ts o o audit',
        rows: (s, mo) => s.tournamentsPerMonth * mo,
    },
    {
        name: 'tournament_enrolled', vis: 'private', spec: 'u32 u32 enum o:s10 bool bool o:ts audit',
        rows: (s, mo) => derive(s).tournamentParticipants * mo,
    },
    {
        name: 'tournament_team', vis: 'private', spec: 'u32 u32 s12 u32 enum o:u32 o o:u8 audit',
        rows: (s, mo) => derive(s).tournamentParticipants * mo,
    },
    {
        name: 'tournament_team_member', vis: 'private', spec: 'u32 u32 u32 audit',
        rows: (s, mo) => derive(s).tournamentParticipants * mo,
    },
    {
        name: 'tournament_player_account', vis: 'private', spec: 'u32 u32 u32 enum audit',
        rows: (s, mo) => 1.2 * derive(s).tournamentParticipants * mo,
    },
    {
        name: 'tournament_assistant', vis: 'private', spec: 'u32 u32 u32 bool bool bool audit',
        rows: (s, mo) => 2 * s.tournamentsPerMonth * mo,
    },
    {
        name: 'tournament_stand_in', vis: 'private', spec: 'u32 u32 u32 u32 u32 audit',
        rows: (s, mo) => 2 * s.tournamentsPerMonth * mo,
    },
    { name: 'tournament_team_request', vis: 'private', spec: 'u32 u32 audit', rows: () => 0 },
    { name: 'tournament_waitlist_account', vis: 'private', spec: 'u32 u32 u32 audit', rows: () => 0 },
    { name: 'tournament_finalize_job', vis: 'private', spec: 'u64 schedule u32', rows: () => 0 },
    { name: 'bracket_match', vis: 'public', spec: ROWS.bracketRow, rows: (s, mo) => derive(s).bracketMatches * mo },
    // Live lobbies and matches (private, removed with the lobby)
    { name: 'lobby', vis: 'private', spec: ROWS.lobbyRow, rows: (s) => derive(s).liveLobbies },
    {
        name: 'lobby_member', vis: 'private', spec: 'u32 u32 bool enum bool bool bool o o o u32 u32 o audit',
        rows: (s) => derive(s).liveLobbies * s.membersPerMatch,
    },
    {
        name: 'lobby_preset', vis: 'private',
        spec: 'u32 s16 bool u32 u8 enum enum enum enum enum enum u32 u32 u32 f32 f32 f32 i32 u32 i32 i32 i32 bool bool ' +
            'bool bool enum bool u32 enum o bool bool bool bool bool bool bool bool u8 audit',
        rows: (s) => 1 + 0.2 * s.activeUsers * s.verifiedShare,
    },
    { name: 'lobby_password', vis: 'private', spec: 'u32 s60 audit', rows: (s) => 0.3 * derive(s).liveLobbies },
    {
        name: 'lobby_member_account', vis: 'private', spec: 'u32 u32 u32',
        rows: (s) => derive(s).liveLobbies * s.playersPerMatch,
    },
    { name: 'lobby_ban', vis: 'private', spec: 'u32 u32 u32 u32 audit', rows: () => 0 },
    { name: 'lobby_cursor_event', vis: 'public event', spec: ROWS.cursorEvent, rows: () => 0 },
    {
        name: 'lobby_cursor_stamp', vis: 'private', spec: 'u32 u32 ts audit',
        rows: (s) => derive(s).liveLobbies * s.pointers,
    },
    { name: 'lobby_gc_job', vis: 'private', spec: 'u64 schedule', rows: () => 1 },
    { name: 'referee_transfer_check', vis: 'private', spec: 'u64 schedule u32 u32', rows: () => 0 },
    {
        name: 'chat_message', vis: 'private', spec: 'u32 u32 u32 enum s40 o o:s7 audit',
        rows: (s) => derive(s).liveLobbies * MATCH_FLOW.chatLines,
    },
    {
        name: 'match_session', vis: 'private', spec: `${ROWS.sessionView} audit`,
        rows: (s) => derive(s).liveLobbies,
    },
    {
        name: 'match_session_step', vis: 'private', spec: 'u32 u32 u32 u32 enum enum 20 ts audit',
        rows: (s) => derive(s).liveLobbies * derive(s).stepsRecorded,
    },
    { name: 'match_lineup', vis: 'private', spec: 'u32 u32 enum s120 u32 u32 audit', rows: (s) => 2 * derive(s).liveLobbies },
    { name: 'match_result_record', vis: 'private', spec: `${ROWS.resultView} audit`, rows: (s) => derive(s).liveLobbies },
    { name: 'match_result_game', vis: 'private', spec: `${ROWS.gameView} audit`, rows: (s) => derive(s).liveLobbies },
    {
        name: 'match_result_participant', vis: 'private', spec: 'u32 u32 enum bool f64 audit',
        rows: (s) => derive(s).liveLobbies * s.playersPerMatch,
    },
    {
        name: 'match_result_group_score', vis: 'private', spec: 'u32 u32 enum u8 u32 audit',
        rows: (s) => 4 * derive(s).liveLobbies,
    },
    { name: 'match_result_adjustment', vis: 'private', spec: 'u32 u32 enum i32 o u32 audit', rows: () => 0 },
    // Match history (private, grows with every match)
    {
        name: 'match_session_history', vis: 'private',
        spec: 'u32 s6 ts enum enum s10 s10 44 enum o:f32 o:f32 o:i32 o o o o o o enum o:enum audit',
        rows: (s, mo) => s.matchesPerMonth * mo,
    },
    {
        name: 'match_session_step_history', vis: 'private', spec: 'u32 u32 u32 s10 enum enum o:s10 o audit',
        rows: (s, mo) => s.matchesPerMonth * mo * derive(s).stepsRecorded,
    },
    {
        name: 'match_participant_history', vis: 'private', spec: 'u32 u32 enum s10 bool bool bool audit',
        rows: (s, mo) => s.matchesPerMonth * mo * (s.playersPerMatch + 2),
    },
    {
        name: 'match_result_game_history', vis: 'private',
        spec: 'u32 enum o:s80 o:s80 o:u32 o:u32 o:u64 o:u64 u8 u8 o:i32 o:i32 o enum audit',
        rows: (s, mo) => s.matchesPerMonth * mo,
    },
    {
        name: 'match_lineup_history', vis: 'private', spec: 'u32 u32 enum s120 u32 u32 audit',
        rows: (s, mo) => 2 * s.matchesPerMonth * mo,
    },
    // Admin and abuse controls (private)
    {
        name: 'abuse_config', vis: 'private',
        spec: 'u32 u32 u32 u32 u32 u32 u32 u32 bool bool u32 u32 bool u32 u32 audit', rows: () => 1,
    },
    { name: 'abuse_counter', vis: 'private', spec: 's18 ts u32 audit', rows: () => 2 },
    {
        name: 'gc_result', vis: 'private', spec: 'u32 s5 ts u32 u32 s40 audit',
        rows: (s, mo) => Math.min(s.matchesPerMonth * 0.5, MEASURED.lobbyGcRunsPerMonth) * mo, // a row when a run deletes
    },
];

/** Bytes per row of a TABLES entry. */
export const tableRowBytes = (t) => t.bytes ?? rowBytes(t.spec);

/** Storage after `months`: { totalBytes, tables: [{ name, vis, rows, bytesPerRow, bytes }] }, largest first. */
export function storageAfter(s, months) {
    const tables = TABLES.map((t) => {
        const rows = t.rows(s, months);
        const bytesPerRow = tableRowBytes(t);
        return { name: t.name, vis: t.vis, rows, bytesPerRow, bytes: rows * bytesPerRow };
    }).sort((a, b) => b.bytes - a.bytes);
    return { totalBytes: tables.reduce((sum, t) => sum + t.bytes, 0), tables };
}

// ─── The whole model ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Energy of one month for a scenario: per class { amount, tev, share } plus every item with its TeV, and the three
 * largest single items across the classes. Storage is the bill of month `months`.
 */
export function computeModel(s, months) {
    const calls = reducerCallItems(s).map((i) => ({ ...i, cls: 'calls', tev: tevForCalls(i.calls) }));
    const egress = egressItems(s).map((i) => ({ ...i, cls: 'egress', tev: tevForEgress(i.bytes) }));
    const storage = storageAfter(s, months);
    const storageItems = storage.tables.map((t) => ({
        label: `Storage: ${t.name}`, cls: 'storage', bytes: t.bytes, tev: tevForStorage(t.bytes),
    }));
    const totalCalls = calls.reduce((sum, i) => sum + i.calls, 0);
    const totalEgress = egress.reduce((sum, i) => sum + i.bytes, 0);
    const classes = {
        calls: { amount: totalCalls, tev: tevForCalls(totalCalls) },
        egress: { amount: totalEgress, tev: tevForEgress(totalEgress) },
        storage: { amount: storage.totalBytes, tev: tevForStorage(storage.totalBytes) },
    };
    const total = classes.calls.tev + classes.egress.tev + classes.storage.tev;
    for (const c of Object.values(classes)) c.share = budgetShare(c.tev);
    const top3 = [...calls, ...egress, ...storageItems].sort((a, b) => b.tev - a.tev).slice(0, 3);
    return { scenario: s, months, calls, egress, storage, classes, total, share: budgetShare(total), top3 };
}

/** Cursor TeV a month (calls and event egress) for each send rate and pointer count. */
export function cursorSensitivity(s, rates = [5, 10, 20], pointerCounts = [2, 3, 8]) {
    return rates.map((sendRateHz) => ({
        sendRateHz,
        cells: pointerCounts.map((pointers) => {
            const c = cursorMonthly({ ...s, sendRateHz, pointers });
            return { pointers, calls: c.calls, callsTev: c.callsTev, egressTev: c.egressTev, tev: c.tev };
        }),
    }));
}

/**
 * The commit log question (not in the totals): event rows are written to the commit log even though no table
 * holds them. Whether log bytes count as billed storage is not stated on the pricing page ("table storage").
 */
export function cursorLogBytesPerMonth(s) {
    return cursorMonthly(s).accepted * rb('cursorEvent');
}

// ─── Command line ────────────────────────────────────────────────────────────────────────────────────────────────

const NUMBER_FLAGS = {
    '--months': { key: 'months', integer: true, min: 1 },
    '--users': { key: 'activeUsers', min: 0 },
    '--matches-per-day': { key: 'matchesPerDay', min: 0 },
    '--matches': { key: 'matchesPerMonth', min: 0 },
    '--concurrent': { key: 'concurrentUsers', min: 0 },
    '--drafting-minutes': { key: 'draftingMinutes', min: 0 },
    '--pointers': { key: 'pointers', min: 0 },
    '--send-rate': { key: 'sendRateHz', min: 0 },
    '--moving-share': { key: 'movingShare', min: 0, max: 1 },
    '--members': { key: 'membersPerMatch', min: 1 },
};

/**
 * Parses the command line: { mode: 'summary' | 'detail' | 'all' | 'help', scenario, months, overrides }.
 * Throws an Error with a readable message on an unknown flag, scenario or value.
 */
export function parseArgs(argv) {
    const out = { mode: 'summary', scenario: undefined, months: 6, overrides: {} };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--help' || arg === '-h') return { ...out, mode: 'help' };
        if (arg === '--all') {
            out.mode = 'all';
            continue;
        }
        if (arg === '--scenario') {
            const name = argv[++i];
            if (!name || !getScenario(name)) {
                throw new Error(`Unknown scenario "${name ?? ''}". Available: ${Object.keys(SCENARIOS).join(', ')} ` +
                    '(current = today).');
            }
            out.scenario = SCENARIO_ALIASES[name] ?? name;
            continue;
        }
        const flag = NUMBER_FLAGS[arg];
        if (!flag) throw new Error(`Unknown option "${arg}". Run with --help for the options.`);
        const raw = argv[++i];
        const value = Number(raw);
        const bad = raw === undefined || raw.trim() === '' || !Number.isFinite(value) || value < flag.min ||
            (flag.max !== undefined && value > flag.max) || (flag.integer && !Number.isInteger(value));
        if (bad) throw new Error(`${arg} needs a number${flag.max !== undefined ? ` from ${flag.min} to ${flag.max}` : ''}.`);
        if (flag.key === 'months') out.months = value;
        else if (flag.key === 'matchesPerDay') out.overrides.matchesPerMonth = value * 30;
        else out.overrides[flag.key] = value;
    }
    const hasOverrides = Object.keys(out.overrides).length > 0;
    if (out.mode !== 'all' && (out.scenario || hasOverrides)) out.mode = 'detail';
    if (out.mode === 'detail' && !out.scenario) out.scenario = 'today';
    return out;
}

/** The scenario a parsed command line asks for, overrides applied. */
export function scenarioFor(name, overrides = {}) {
    const s = { ...getScenario(name), ...overrides };
    const keys = Object.keys(overrides);
    if (keys.length > 0) {
        s.label = `${s.label} (custom: ${keys.map((k) => `${k} ${overrides[k]}`).join(', ')})`;
        s.about = `the preset before the overrides: ${s.about}`;
    }
    return s;
}

// ─── Report ──────────────────────────────────────────────────────────────────────────────────────────────────────

const int = (x) => Math.round(x).toLocaleString('en-US');
const dec = (x, digits) => x.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (share) => `${dec(share * 100, share < 0.001 && share > 0 ? 2 : 1)}%`;
const gbText = (bytes) => `${dec(bytes / GB, bytes / GB < 0.1 ? 3 : 2)} GB`;
const millions = (calls) => `${dec(calls / 1e6, 2)} M calls`;
const pad = (text, width) => String(text).padEnd(width);
const lpad = (text, width) => String(text).padStart(width);
const rule = (title) => `\n-- ${title} ${'-'.repeat(Math.max(3, 106 - title.length))}`;

function assumptionLines(s) {
    const r = s.routeShares;
    return [
        `  Matches        ${int(s.matchesPerMonth)} a month; ${pct(s.auctionShare)} auctions; ${s.membersPerMatch} members ` +
            `in each room, ${s.playersPerMatch} players; ${s.classicDraftSteps} Classic steps, ${s.auctionActions} auction actions`,
        `  Cursor         ${s.draftingMinutes} drafting min a match x ${s.pointers} pointers x ${s.sendRateHz} Hz send rate x ` +
            `${pct(s.movingShare)} moving (server cap ${MEASURED.serverCursorCapHz} Hz)`,
        `  People         ${int(s.activeUsers)} active users (${pct(s.verifiedShare)} verified), ${s.sessionsPerUserPerDay} ` +
            `session a user a day, ${int(s.visitorSessionsPerMonth)} visitor sessions a month,`,
        `                 ${int(s.newGuestsPerMonth)} new guests a month, ${s.reconnectsPerSession} reconnects a session, ` +
            `${s.concurrentUsers} online at once`,
        `  Routes         share of sessions: /costs or /teambuilder ${pct(r.costsOrTeambuilder)}, reference set only ` +
            `${pct(r.baseReferenceOnly)}, /lobbies ${pct(r.lobbies)};`,
        `                 signed in: /profile ${pct(r.profile)}, stats ${pct(r.stats)}, loadouts ${pct(r.loadouts)}`,
        `  Tournaments    ${s.tournamentsPerMonth} a month, ${s.participantsPerTournament} participants, ` +
            `${s.bracketMatchesPerTournament} bracket matches; ${s.publishedCostSets} published cost sets`,
    ];
}

function classTable(model) {
    const c = model.classes;
    const lines = [`  ${pad('Class', 16)}${pad('Amount', 24)}${lpad('TeV a month', 12)}${lpad('Share of 100,000', 19)}`];
    lines.push(`  ${pad('Reducer calls', 16)}${pad(millions(c.calls.amount), 24)}${lpad(int(c.calls.tev), 12)}` +
        `${lpad(pct(c.calls.share), 19)}`);
    lines.push(`  ${pad('Egress', 16)}${pad(gbText(c.egress.amount), 24)}${lpad(int(c.egress.tev), 12)}` +
        `${lpad(pct(c.egress.share), 19)}`);
    lines.push(`  ${pad('Storage', 16)}${pad(`${gbText(c.storage.amount)} (month ${model.months})`, 24)}` +
        `${lpad(int(c.storage.tev), 12)}${lpad(pct(c.storage.share), 19)}`);
    lines.push(`  ${pad('Total', 16)}${pad('', 24)}${lpad(int(model.total), 12)}${lpad(pct(model.share), 19)}`);
    if (model.total > ENERGY.MONTHLY_BUDGET) {
        lines.push(`  !! Over the budget by ${int(model.total - ENERGY.MONTHLY_BUDGET)} TeV`);
    }
    return lines;
}

const CLASS_NAMES = { calls: 'reducer calls', egress: 'egress', storage: 'storage' };

function topLines(model) {
    return model.top3.map((item, i) => `  ${i + 1}. ${pad(`${item.label} (${CLASS_NAMES[item.cls]})`, 48)}` +
        `${lpad(int(item.tev), 10)} TeV${lpad(pct(budgetShare(item.tev)), 9)}`);
}

function sensitivityLines(names, overrides = {}) {
    const lines = ['  Cursor TeV a month (calls + event egress) by client send rate and pointers; other inputs from the ' +
        'preset (members at least the pointers); the server cap is 20 Hz.'];
    for (const name of names) {
        const s = scenarioFor(name, overrides);
        lines.push(`  ${s.label}: ${int(s.matchesPerMonth)} matches, ${s.draftingMinutes} min, ${pct(s.movingShare)} ` +
            `moving, ${s.membersPerMatch} members`);
        lines.push(`    ${pad('Send rate', 11)}${[2, 3, 8].map((p) => lpad(`${p} pointers`, 20)).join('')}`);
        for (const row of cursorSensitivity(s)) {
            const cells = row.cells.map((c) => lpad(`${int(c.tev)} (${pct(budgetShare(c.tev))})`, 20)).join('');
            lines.push(`    ${pad(`${row.sendRateHz} Hz`, 11)}${cells}`);
        }
    }
    return lines;
}

function notLines(s) {
    return [
        `  - Event rows go to the commit log: ${dec(cursorLogBytesPerMonth(s) / 1e6, 0)} MB of cursor rows a month ` +
            `(${s.key}). ` +
            'The pricing page bills "table storage"; if the log counted, it would add storage every month it is kept.',
        '  - Every call is billed at the average 840 TeV per million; a dropped cursor call (throttle, spectator, ' +
            'outsider) is assumed to cost a full call. Client-to-server bytes are assumed free.',
        '  - Admin tabs, the stats views during a match (not subscribed there) and images (UploadThing) are not ' +
            'SpacetimeDB energy and are left out.',
    ];
}

/** The detailed report of one scenario, as lines. */
export function detailReport(s, months) {
    const model = computeModel(s, months);
    const lines = ['', '='.repeat(110), `  ENERGY MODEL: ${s.label}`, `  ${s.about}`,
        `  Rates: 840 TeV per million calls, 200 TeV per GB of egress, 2,592 TeV per GB a month; storage of month ` +
        `${months}; budget 100,000 TeV a month`, '='.repeat(110)];
    lines.push(rule('Assumptions (this preset; MATCH_FLOW and the measured inputs: --help)'), ...assumptionLines(s));
    lines.push(rule('Energy by class'), ...classTable(model));
    lines.push(rule('Three largest items'), ...topLines(model));
    lines.push(rule('Reducer calls'));
    for (const i of [...model.calls].sort((a, b) => b.tev - a.tev)) {
        lines.push(`  ${pad(i.label, 32)}${lpad(int(i.calls), 14)} calls${lpad(int(i.tev), 9)} TeV   ${i.reducers}`);
    }
    lines.push(rule('Egress'));
    for (const i of [...model.egress].sort((a, b) => b.tev - a.tev)) {
        lines.push(`  ${pad(i.label, 32)}${lpad(gbText(i.bytes), 13)}${lpad(int(i.tev), 9)} TeV   ${i.basis}`);
    }
    lines.push(rule(`Storage after ${months} month(s), largest tables`));
    lines.push(`  ${pad('Table', 30)}${pad('Visibility', 14)}${lpad('Rows', 12)}${lpad('B/row', 8)}${lpad('MB', 10)}`);
    for (const t of model.storage.tables.slice(0, 12)) {
        lines.push(`  ${pad(t.name, 30)}${pad(t.vis, 14)}${lpad(int(t.rows), 12)}${lpad(int(t.bytesPerRow), 8)}` +
            `${lpad(dec(t.bytes / 1e6, 2), 10)}`);
    }
    lines.push(rule('Storage by month (calls and egress steady)'));
    const marks = [1, 2, 3, 6, 9, 12];
    if (!marks.includes(months)) marks.push(months);
    for (const m of marks.sort((a, b) => a - b)) {
        const st = storageAfter(s, m);
        const total = model.classes.calls.tev + model.classes.egress.tev + tevForStorage(st.totalBytes);
        lines.push(`  M${pad(m, 4)}${lpad(dec(st.totalBytes / 1e6, 1), 10)} MB${lpad(int(tevForStorage(st.totalBytes)), 9)} ` +
            `TeV   total ${pct(budgetShare(total))} of the budget`);
    }
    lines.push(rule('Cursor sensitivity'), ...sensitivityLines([s.key], overridesOf(s)));
    lines.push(rule('Not in the totals'), ...notLines(s));
    return lines;
}

function overridesOf(s) {
    const base = SCENARIOS[s.key];
    const out = {};
    for (const k of Object.keys(s)) {
        if (k !== 'label' && k !== 'key' && k !== 'routeShares' && s[k] !== base[k]) out[k] = s[k];
    }
    return out;
}

/** The default report: the three presets side by side, their largest items and the cursor sensitivity. */
export function summaryReport(months) {
    const names = Object.keys(SCENARIOS);
    const models = names.map((n) => computeModel(scenarioFor(n), months));
    const lines = ['', '='.repeat(110), '  ENERGY MODEL: the three presets (budget 100,000 TeV a month)',
        `  Rates: 840 TeV per million calls, 200 TeV per GB of egress, 2,592 TeV per GB a month; storage of month ${months}`,
        '='.repeat(110)];
    lines.push(rule('Assumptions'));
    for (const m of models) lines.push(`  ${m.scenario.label}: ${m.scenario.about}`, ...assumptionLines(m.scenario), '');
    lines.push(rule('TeV a month by class (share of the budget)'));
    lines.push(`  ${pad('Class', 16)}${models.map((m) => lpad(m.scenario.key, 24)).join('')}`);
    const row = (label, pick) => `  ${pad(label, 16)}${models.map((m) => lpad(`${int(pick(m).tev)} (${pct(pick(m).share)})`, 24)).join('')}`;
    lines.push(row('Reducer calls', (m) => m.classes.calls), row('Egress', (m) => m.classes.egress),
        row('Storage', (m) => m.classes.storage), row('Total', (m) => ({ tev: m.total, share: m.share })));
    lines.push(rule('Three largest items'));
    for (const m of models) lines.push(`  ${m.scenario.label}`, ...topLines(m));
    lines.push(rule('Cursor sensitivity'), ...sensitivityLines(['today', 'growth']));
    lines.push(rule('Not in the totals'), ...notLines(scenarioFor('growth')));
    lines.push('', '  Breakdown of one preset: --scenario today|growth|worst; all three: --all; inputs and sources: --help', '');
    return lines;
}

export const HELP = `
SpacetimeDB energy model (tools/energy-model.js, corrected in ENG1, 2026-11-26)

Monthly Maincloud energy in three classes: reducer calls, egress and storage, against the hard budget of 100,000 TeV
a month (CLAUDE.md section 2). Rates: 840 TeV per million calls, 2,000 TeV per 10 GB of egress, 2,592 TeV per GB of
storage a month (consistent with https://spacetimedb.com/pricing on 2026-11-26).

Usage:
  node tools/energy-model.js                     the three presets side by side, the cursor sensitivity table
  node tools/energy-model.js --scenario <name>   one preset in detail: today, growth, worst (current = today)
  node tools/energy-model.js --all               the three presets in detail
  node tools/energy-model.js --help

Options:
  --months <n>             storage after n months of the preset's activity (default 6)
  --users <n>              active users                 --matches <n>           matches a month
  --matches-per-day <n>    matches a day (x 30)         --concurrent <n>        users online at once
  --drafting-minutes <n>   minutes a match with pointers shown (Drafting and Equipping)
  --pointers <n>           pointers sending per room (players and coaches; the room holds at most 8)
  --send-rate <hz>         the client's cursor send rate while the pointer moves (the server accepts 20)
  --moving-share <0..1>    share of the drafting time a pointer moves
  --members <n>            members in each room who receive the match traffic (at most 20)
  Overrides apply to --scenario's preset, or to today without it, and print that preset in detail.

The cursor:
  calls a month  = matches x drafting minutes x 60 x pointers x send rate x moving share   (each call is billed)
  events a month = the same with the send rate capped at 20 Hz (AbuseConfig.cursorMinIntervalMs = 50 ms,
                   spacetimedb/src/helpers/lobby/abuseControls.ts, enforced in reducers/lobby/cursor.ts)
  event egress   = events x members x 72 B (the event message, computed) + the sender's reply

Measured (dev egress meter on test1, bytes received; a visitor or a new guest):
  cold /                   626 B       docs/frontend/subscriptions.md, Decision 6 (S14.4p)
  cold /costs              40.8 kB     docs/frontend/subscriptions.md, Decision 1 (S14.2), reference set + costs
  cold /teambuilder        41,434 B    docs/frontend/subscriptions.md, Decision 1 (S14.3a)
  reference set, no costs  +16.9 kB    docs/frontend/pages.md, "Profile (S14.5a)", the avatar picker
  cold /profile            1,683 B     docs/frontend/pages.md, "Profile (S14.5a)"
  cold /profile/stats      17.1 kB     docs/frontend/pages.md, "Profile: stats view (S14.5d2)"
  cold /lobbies            803 B       docs/frontend/subscriptions.md, Decision 6 (S14.5a2)
  guest creation           609 B       docs/frontend/pages.md, "Create lobby (S14.4c)"
  Discord sign-in          338 B       docs/frontend/pages.md, "Sign in (M5b)"
  reference row sizes      1,855 rows, 154.5 kB raw: docs/frontend/subscriptions.md, Decision 1
  code values              cursor cap 20 Hz; run_lobby_gc every 15 min; run_identity_gc weekly; 50-line chat;
                           20 Classic steps for the system preset; 8 pointer seats, 20 members a lobby

Computed (not measured): row sizes from the module's column types (BSATN), message framing from the SDK's
  message types, so the bytes per member of a cursor event (72 B), a match action, a setup call, a chat line, a
  room download; a verified user's own rows (roster, stats, loadouts). The match page does not exist yet.

Assumed: every usage figure of the presets and MATCH_FLOW (users, sessions, routes, matches, drafting minutes,
  pointers, send rate, moving share, members, actions a match); each call costs the average rate whatever its work
  and whether the module drops it; client-to-server bytes are free; storage counts table rows (no indexes, no
  commit log); small server messages go uncompressed.

To measure for real (lobby room and match page, a local test): the send rate a real pointer produces, the moving
  share, drafting minutes per match, members per room, bytes per cursor event and per match action on the dev
  meter, the room's download, and whether a throttled call is billed like an accepted one.
`;

/** Runs the command line; returns the exit code. */
export function main(argv, print = console.log) {
    let opts;
    try {
        opts = parseArgs(argv);
    } catch (err) {
        print(`energy-model: ${err.message}`);
        return 1;
    }
    if (opts.mode === 'help') {
        print(HELP);
        return 0;
    }
    if (opts.mode === 'summary') {
        print(summaryReport(opts.months).join('\n'));
        return 0;
    }
    const names = opts.mode === 'all' ? Object.keys(SCENARIOS) : [opts.scenario];
    for (const name of names) print(detailReport(scenarioFor(name, opts.overrides), opts.months).join('\n'));
    if (opts.mode === 'all') print([rule('Cursor sensitivity'), ...sensitivityLines(['today', 'growth'], opts.overrides), ''].join('\n'));
    return 0;
}

const startedAsScript = process.argv[1] !== undefined &&
    path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (startedAsScript) process.exitCode = main(process.argv.slice(2));
