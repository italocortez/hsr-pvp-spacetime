import spacetimedb from '@module/schema';
import { t, SenderError } from 'spacetimedb/server';
import { Identity, Timestamp } from 'spacetimedb';
import { auditUpdate, SYSTEM_USER_ID } from '@module/helpers/admin/auditColumns';
import { insertWithAudit, updateWithAudit } from '@module/helpers/admin/auditHelpers';
import { performUserDeletion } from '@module/helpers/identity/userDeletionHelper';
import { isRoleAtLeast } from '@module/helpers/identity/ensurePermissions';
import { handOverMatchEventsOfFormerStaff } from '@module/helpers/calendar/calendarCascade';
import { refreshSystemLobbyPreset, seedSystemLobbyPreset } from '@module/helpers/lobby/systemPreset';
import { setGuestCreationEnabled, setGuestLobbyCreationEnabled, setMaintenanceMode } from '@module/helpers/lobby/abuseControls';
import { cleanProviderName, planProviderLink } from '@module/helpers/identity/providerLink';
import { requireLinker, trustedServerRow } from '@module/helpers/identity/serverIdentities';
import {
    CONFIRM_HASH_INVALID_TEXT,
    CONFIRM_WINDOW_MICROS,
    DISCORD_ID_SHAPE,
    LINK_CODE_REFUSED_TEXT,
    NOT_A_DISCORD_ID_TEXT,
    ensureStillTheRequestingGuest,
    isBase64Url32,
} from '@module/helpers/identity/linkCode';
import { DISCORD_LOGIN_METHOD } from '@module/helpers/lobby/banHelper';
import { liftSuspension, suspendUser } from '@module/helpers/identity/suspensionActions';
import { findUserByReference, lowercaseAllUsernames } from '@module/helpers/identity/usernames';
import { ROLE_PENDING_DELETION_TEXT } from '@module/helpers/identity/adminProtection';

/**
 * Guard: the caller is a trusted server identity (Owner or Delegate, §C.4). A Linker (M5a3) is refused with the same
 * text: it may only present sign-in codes (linker_present_code).
 * Used by every server_* reducer (S14.4p: exported for the partner server twins in reducers/admin/partnerServers.ts).
 */
export function requireServer(ctx: any) {
    const server = trustedServerRow(ctx, ctx.sender);
    if (!server) {
        throw new SenderError('Forbidden: caller is not a registered server identity.');
    }
    return server;
}

/**
 * Guard: the caller is the Owner server identity (the publisher, registered by `init`).
 * Only the owner may register or revoke delegates.
 */
function requireOwner(ctx: any) {
    const server = requireServer(ctx);
    if (server.kind.tag !== 'Owner') {
        throw new SenderError('Forbidden: only the owner server identity may do this.');
    }
    return server;
}

/**
 * Guard for the test-only reducers (D-C1). Default-deny: anything but 'test' rejects, including a
 * database published without STDB_TARGET (the value is then absent and reads as undefined).
 * Must be the FIRST line of server_set_datetime, server_set_online, server_set_mmr, server_nuke_test_data.
 */
// ctx.env.STDB_TARGET is typed `string` on SDK 2.18.0 + TypeScript 7.1.2 (the t.enum literal union is not surfaced).
function requireTestDatabase(ctx: { readonly env: { readonly STDB_TARGET: string } }) {
    if (ctx.env.STDB_TARGET !== 'test') throw new SenderError('Not a test database.');
}

function parseIdentityHex(identityHex: string): Identity {
    if (!identityHex || identityHex.length === 0) {
        throw new SenderError('identityHex is required');
    }
    try {
        return Identity.fromString(identityHex);
    } catch {
        throw new SenderError('identityHex is not a valid identity');
    }
}

// USERNAME_MAX_LENGTH and uniqueUsername (S10e, identity audit #3) live in helpers/identity/usernames.ts (S10h: shared
// with login_as_guest).

/**
 * Owner-only: register a delegate server identity (the bootstrap script's fresh token; since M5a3 the Vercel auth
 * function holds a Linker instead). The delegate is linked to the SYSTEM user through UserIdentity so
 * its connections pass the getAuthenticatedUser / ensureAdmin checks (admin_bulk_upsert, seeding).
 *
 * Run via: scripts/stdb/bootstrap.ts --target <test|prod>
 */
export const server_register_delegate = spacetimedb.reducer({
    identityHex: t.string(),
    label: t.string(),
}, (ctx, { identityHex, label }) => {
    requireOwner(ctx);
    const identity = parseIdentityHex(identityHex);
    if (!label || label.length === 0) {
        throw new SenderError('label is required');
    }
    if (ctx.db.ServerIdentity.identity.find(identity)) {
        throw new SenderError('Already registered.');
    }
    if (ctx.db.UserIdentity.identity.find(identity)) {
        throw new SenderError('Identity is already linked to a user; mint a fresh identity for the delegate.');
    }

    // SYSTEM_USER_ID is the audit sentinel (0), not the SYSTEM row's id: User.id is autoInc,
    // so the SYSTEM row created by `init` is found by its unique username.
    const systemUser = ctx.db.User.username.find('SYSTEM');
    if (!systemUser) {
        throw new SenderError('SYSTEM user missing; the database was not initialized by init.');
    }

    ctx.db.ServerIdentity.insert({
        identity,
        kind: { tag: 'Delegate' },
        label,
        registeredAt: ctx.timestamp,
    });
    ctx.db.UserIdentity.insert(insertWithAudit(ctx, {
        identity,
        userId: systemUser.id,
        lastSeenAt: ctx.timestamp,
    }, SYSTEM_USER_ID));
});

/**
 * Owner-only: revoke a delegate server identity (a leaked token is revoked here and a new one
 * minted by bootstrap, without a wipe). Deletes the ServerIdentity row and the delegate's
 * UserIdentity row. The Owner row cannot be revoked.
 */
export const server_revoke_delegate = spacetimedb.reducer({
    identityHex: t.string(),
}, (ctx, { identityHex }) => {
    requireOwner(ctx);
    const identity = parseIdentityHex(identityHex);
    const row = ctx.db.ServerIdentity.identity.find(identity);
    if (!row) {
        throw new SenderError('Not a registered server identity.');
    }
    if (row.kind.tag !== 'Delegate') {
        throw new SenderError('Only delegates can be revoked.');
    }
    ctx.db.ServerIdentity.identity.delete(identity);
    ctx.db.UserIdentity.identity.delete(identity);
    // S10e (identity audit #5): the identity's UserPresence row goes with its mapping; client_disconnected returns
    // before touching presence once the mapping is gone, so a live row would stay online for the SYSTEM user.
    if (ctx.db.UserPresence.identity.find(identity)) ctx.db.UserPresence.identity.delete(identity);
});

/**
 * M5a3: Owner-only: register the Linker identity of the Vercel auth function (bootstrap mints it). Unlike a delegate, a
 * linker gets no UserIdentity row (it is not mapped to the SYSTEM user): it passes no user, admin or server_* guard
 * and may only call linker_present_code. A sibling of server_register_delegate rather than a kind argument on it, so
 * the delegate reducer's signature and its callers stay as they are.
 */
export const server_register_linker = spacetimedb.reducer({
    identityHex: t.string(),
    label: t.string(),
}, (ctx, { identityHex, label }) => {
    requireOwner(ctx);
    const identity = parseIdentityHex(identityHex);
    if (!label || label.length === 0) {
        throw new SenderError('label is required');
    }
    if (ctx.db.ServerIdentity.identity.find(identity)) {
        throw new SenderError('Already registered.');
    }
    if (ctx.db.UserIdentity.identity.find(identity)) {
        throw new SenderError('Identity is already linked to a user; mint a fresh identity for the linker.');
    }
    ctx.db.ServerIdentity.insert({
        identity,
        kind: { tag: 'Linker' },
        label,
        registeredAt: ctx.timestamp,
    });
});

/**
 * M5a3: Owner-only: revoke a Linker identity (a leaked function token is revoked here and a new one minted by
 * bootstrap). Deletes the ServerIdentity row only: a linker has no UserIdentity or UserPresence row.
 */
export const server_revoke_linker = spacetimedb.reducer({
    identityHex: t.string(),
}, (ctx, { identityHex }) => {
    requireOwner(ctx);
    const identity = parseIdentityHex(identityHex);
    const row = ctx.db.ServerIdentity.identity.find(identity);
    if (!row) {
        throw new SenderError('Not a registered server identity.');
    }
    if (row.kind.tag !== 'Linker') {
        throw new SenderError('Only linkers can be revoked here.');
    }
    ctx.db.ServerIdentity.identity.delete(identity);
});

/**
 * M5a (A44(3), A46), M5a2 (the second lock), M5a3 (linker only; was server_link_by_code): the auth function's one call,
 * accepted only from the registered Linker identity (requireLinker: not the Owner, not a Delegate). The browser asked
 * for a one-time code with request_link_code and sent only that code to the function; after Discord confirms the user,
 * the function (linker token) presents the code here with the Discord account and the hash of a one-time confirm token it
 * hands to the browser that finished Discord. Nothing is linked here: the requesting identity links with confirm_link.
 *
 * - Input checks first (before the code is looked at): a Discord providerId is a snowflake (NOT_A_DISCORD_ID_TEXT);
 *   confirmHash is the canonical base64url of 32 bytes (CONFIRM_HASH_INVALID_TEXT).
 * - A missing, already presented (usedAt set) or expired code is refused with one text (LINK_CODE_REFUSED_TEXT), so
 *   the function cannot tell them apart; the reason goes to the module log (never the code, token or hash).
 * - Pre-check of the link as it would run now: the account-changed check and planProviderLink. A refusal (ban, input,
 *   the A113(4) live-game rule, no mapping, account changed) throws its own text; the code stays live.
 * - Otherwise the row records the pending account (provider, id, cleaned name), confirmHash, usedAt = now and
 *   expiresAt = now + 2 minutes (the confirm window). One presentation per code. Nothing is written to User.
 */
export const linker_present_code = spacetimedb.reducer({
    linkCode: t.string(),
    provider: t.string(),
    providerId: t.string(),
    providerName: t.string(),
    confirmHash: t.string(),
}, (ctx, { linkCode, provider, providerId, providerName, confirmHash }) => {
    requireLinker(ctx);
    // A Discord user id is a snowflake: digits only, 17 to 20 long. Checked before the code is looked at.
    if (provider === DISCORD_LOGIN_METHOD && !DISCORD_ID_SHAPE.test(providerId)) {
        throw new SenderError(NOT_A_DISCORD_ID_TEXT);
    }
    if (!isBase64Url32(confirmHash)) throw new SenderError(CONFIRM_HASH_INVALID_TEXT);

    const refuse = (reason: string) => {
        console.log(`[LINK] linker_present_code refused: ${reason}`);
        return new SenderError(LINK_CODE_REFUSED_TEXT);
    };
    const row = linkCode ? ctx.db.LinkRequest.code.find(linkCode) : undefined;
    if (!row) throw refuse('unknown code');
    if (row.usedAt !== undefined) throw refuse('code already presented');
    if (row.expiresAt.microsSinceUnixEpoch <= ctx.timestamp.microsSinceUnixEpoch) throw refuse('code expired');

    ensureStillTheRequestingGuest(ctx, row);
    planProviderLink(ctx, { provider, providerId, providerName }, () => row.identity);

    ctx.db.LinkRequest.code.update(updateWithAudit(ctx, row, {
        usedAt: ctx.timestamp,
        expiresAt: new Timestamp(ctx.timestamp.microsSinceUnixEpoch + CONFIRM_WINDOW_MICROS),
        pendingProvider: provider,
        pendingProviderId: providerId,
        pendingProviderName: cleanProviderName(providerName),
        confirmHash,
    }, SYSTEM_USER_ID));
});

/**
 * Server-only reducer: set a user's role.
 * Called via: npm run stdb:manage-user -- --target <test|prod> set-role <user> <role>
 * A228 item 4 (S14.5s fix pass): `username` (name kept, so existing callers keep working) is a user reference: a
 * username, `id:<n>` or `discord:<id>` (findUserByReference, the same for the four manage-user reducers). The script
 * resolves the reference through view_admin_users first, prints the account and then passes `id:<n>`.
 */
export const server_set_role = spacetimedb.reducer({
    username: t.string(),
    roleTag: t.string(),
}, (ctx, { username, roleTag }) => {
    requireServer(ctx);
    const systemUserId = SYSTEM_USER_ID;

    if (!username || username.length === 0) {
        throw new SenderError('username is required');
    }

    const validRoles = ['Admin', 'Moderator', 'TournamentHost', 'User'];
    if (!validRoles.includes(roleTag)) {
        throw new SenderError(`Invalid role "${roleTag}". Must be one of: ${validRoles.join(', ')}`);
    }

    // A228 item 4: `username` is a user reference (a username, id:<n> or discord:<id>; findUserByReference).
    const targetUser = findUserByReference(ctx, username);
    // S10e (identity audit #9): the server identities' admin rights come from the SYSTEM user's role.
    if (targetUser.username === 'SYSTEM') {
        throw new SenderError('The SYSTEM user cannot be changed.');
    }
    // S14.5w fix pass (review-v L1): an account pending deletion (an admin deletion or a ban set `deletedAt`; its
    // scheduled run_user_deletion follows in 5 s) is not given a role, so the job never removes a freshly promoted
    // Admin. The same line as admin_update_user (S10r, A122(1)).
    if (targetUser.deletedAt !== undefined) {
        throw new SenderError(ROLE_PENDING_DELETION_TEXT);
    }

    ctx.db.User.id.update(updateWithAudit(ctx, targetUser, {
        role: { tag: roleTag, value: {} } as any,
    }, systemUserId));
    // A163(2) (S11a): demoted below Moderator → match events of tournaments where they hold no bracket permission go to
    // each tournament's organizer.
    if (isRoleAtLeast(targetUser.role, 'Moderator') && !isRoleAtLeast({ tag: roleTag }, 'Moderator')) {
        handOverMatchEventsOfFormerStaff(ctx, targetUser.id, systemUserId);
    }
});

/**
 * Server-only reducer: delete a user by user reference (A228 item 4: username, id:<n> or discord:<id>).
 * Called via: npm run stdb:manage-user -- --target <test|prod> delete <user>
 * Guest users with no history references are hard-deleted; others are soft-deleted.
 */
export const server_delete_user = spacetimedb.reducer({
    username: t.string(),
}, (ctx, { username }) => {
    requireServer(ctx);

    if (!username || username.length === 0) {
        throw new SenderError('username is required');
    }

    // A228 item 4: `username` is a user reference (a username, id:<n> or discord:<id>; findUserByReference).
    const targetUser = findUserByReference(ctx, username);
    // S10e (identity audit #9): deleting SYSTEM would remove every server identity's mapping.
    if (targetUser.username === 'SYSTEM') {
        throw new SenderError('The SYSTEM user cannot be deleted.');
    }

    // S10s fix pass (A124): a server deletion cancels the user's unfinished tournaments (explicit signal).
    performUserDeletion(ctx, targetUser.id, SYSTEM_USER_ID, { serverDeletion: true });
});

/**
 * suspension-s1 (A195, A213(8), A214): server-only suspension by username, the server twin of admin_suspend_user.
 * Called via: npm run stdb:manage-user -- --target <test|prod> suspend <user> [--reason "<text>"]
 * A228 item 4: `username` is a user reference (username, id:<n> or discord:<id>).
 * Accepts any verified user except SYSTEM, an Admin included (user ruling 2026-11-17: the app cannot suspend an Admin,
 * the server can). Audit actor and suspendedById: SYSTEM (SYSTEM_USER_ID). Checks and side effects: suspendUser.
 */
export const server_suspend_user = spacetimedb.reducer({
    username: t.string(),
    reason: t.string(),
}, (ctx, { username, reason }) => {
    requireServer(ctx);
    if (!username || username.length === 0) {
        throw new SenderError('username is required');
    }
    // A228 item 4: `username` is a user reference (a username, id:<n> or discord:<id>; findUserByReference).
    const targetUser = findUserByReference(ctx, username);
    suspendUser(ctx, targetUser, reason, SYSTEM_USER_ID, { fromApp: false });
});

/**
 * suspension-s1: server-only lift by user reference (A228 item 4: username, id:<n> or discord:<id>), the server twin
 * of admin_lift_suspension.
 * Called via: npm run stdb:manage-user -- --target <test|prod> unsuspend <user>
 */
export const server_lift_suspension = spacetimedb.reducer({
    username: t.string(),
}, (ctx, { username }) => {
    requireServer(ctx);
    if (!username || username.length === 0) {
        throw new SenderError('username is required');
    }
    // A228 item 4: `username` is a user reference (a username, id:<n> or discord:<id>; findUserByReference).
    const targetUser = findUserByReference(ctx, username);
    liftSuspension(ctx, targetUser, SYSTEM_USER_ID);
});

/**
 * A228 item 3 (S14.5s fix pass, review S2): server-only, once: lowercases every username except SYSTEM's, guests
 * included since the second fix pass (user ruling of 2026-11-18) (lowercaseAllUsernames: an already lowercase name is
 * never renamed; the others by createdDate, id as tie-break; a collision gets the first free `_2` ... `_9`, a name
 * with no free candidate is left and logged). Idempotent: a second run writes nothing. Does not count on any username limit.
 * Called via: npm run stdb:manage-user -- --target <test|prod> lowercase-usernames. Audit actor: SYSTEM.
 */
export const server_lowercase_usernames = spacetimedb.reducer((ctx) => {
    requireServer(ctx);
    const { changed, suffixed, leftAsIs } = lowercaseAllUsernames(ctx, SYSTEM_USER_ID);
    console.log(`[USERNAME] Lowercased ${changed} username(s), ${suffixed} with a suffix; ${leftAsIs.length} left as they are${leftAsIs.length > 0 ? ` (${leftAsIs.map((n) => JSON.stringify(n)).join(', ')})` : ''} (by a server identity)`);
});

/**
 * A109(3): server-only switch of the guest creation breaker (login_as_guest for a new identity), the server-side twin of
 * admin_set_guest_creation, for when no Admin can sign in (while the switch is off a new browser cannot start a session).
 * Re-enabling drops the breaker's window counter. Audit actor: SYSTEM.
 */
export const server_set_guest_creation = spacetimedb.reducer({
    enabled: t.bool(),
}, (ctx, { enabled }) => {
    requireServer(ctx);
    setGuestCreationEnabled(ctx, enabled, SYSTEM_USER_ID);
    console.log(`[ABUSE] Guest creation ${enabled ? 'enabled' : 'disabled'} by a server identity`);
});

/**
 * A109(3): server-only switch of guest lobby creation (A42(1)), the server-side twin of admin_set_guest_lobby_creation.
 * Re-enabling drops the breaker's window counter. Audit actor: SYSTEM.
 */
export const server_set_guest_lobby_creation = spacetimedb.reducer({
    enabled: t.bool(),
}, (ctx, { enabled }) => {
    requireServer(ctx);
    setGuestLobbyCreationEnabled(ctx, enabled, SYSTEM_USER_ID);
    console.log(`[ABUSE] Guest lobby creation ${enabled ? 'enabled' : 'disabled'} by a server identity`);
});

/**
 * MNT1: server-only switch of maintenance mode (AbuseConfig.maintenanceMode, A163(3)), the server-side twin of the
 * Admin's admin_update_abuse_config({ maintenanceMode }), so the operator can switch it without the admin page
 * (npm run stdb:maintenance). Same row, same effect: connected clients are not dropped; new connections of non-server,
 * non-Admin identities are refused by client_connected and the actions of connected non-Admins by
 * ensureNotInMaintenance. Setting the value it already has writes nothing and succeeds. Audit actor: SYSTEM.
 */
export const server_set_maintenance = spacetimedb.reducer({
    on: t.bool(),
}, (ctx, { on }) => {
    requireServer(ctx);
    const changed = setMaintenanceMode(ctx, on, SYSTEM_USER_ID);
    console.log(`[ABUSE] Maintenance mode ${on ? 'on' : 'off'}${changed ? '' : ' (unchanged)'} by a server identity`);
});

/**
 * S14.4s: server-only refresh of the system lobby preset (refreshSystemLobbyPreset): a row no Admin has edited is
 * brought to the code's current constants, an Admin-edited row is left alone, an absent row is inserted. `init` runs
 * only on the first publish or a wipe, so this is how a live database gets new constants
 * (npm run stdb:system-preset -- --target <t> refresh). The outcome goes to the module log.
 */
export const server_refresh_system_preset = spacetimedb.reducer((ctx) => {
    requireServer(ctx);
    const { row, outcome } = refreshSystemLobbyPreset(ctx);
    const text = {
        inserted: 'was absent and has been inserted',
        updated: 'has been brought to the current constants',
        adminEdited: 'was edited by an Admin and has been left as it is',
        current: 'already has the current constants (nothing written)',
    }[outcome];
    console.log(`[PRESET] System lobby preset #${row.id} ${text} (by a server identity)`);
});

/**
 * Server-only reducer: set MMR rating for a user.
 * Upserts MmrRating row for the given userId + gameMode.
 * Useful for test seeding and future admin tools.
 *
 * Called via server-token connection (test harness). Test databases only.
 */
/**
 * Server-only reducer: set a datetime field on a supported table.
 * General-purpose timestamp manipulation for testing time-dependent behavior
 * (e.g. aging identities past GC TTL, backdating lobby creation).
 *
 * Supported table/field combos:
 *   user_identity / lastSeenAt    — GC TTL testing
 *   user_identity / createdDate   — creation age testing
 *   lobby / createdDate           — lobby GC age testing
 *
 * Called via server-token connection (test harness scripts).
 *
 * Audit-column handling:
 *   - `lastSeenAt` updates use `updateWithAudit(...)` — lastSeenAt is a domain
 *     column (not an audit column), so the helper correctly bumps
 *     `lastModified*` while preserving `createdById`/`createdDate`.
 *   - `createdDate` updates HAND-ROLL the audit fields (spread row, override
 *     createdDate + lastModified*). `auditUpdate` cannot be used here because
 *     it intentionally preserves `existing.createdDate` (audit invariant) —
 *     which is the exact field this reducer needs to overwrite. Using
 *     `auditUpdate` would silently drop the override and the test setup would
 *     be a no-op. Drift risk: if the audit-column set ever grows, the spread
 *     will preserve the new field via `...row`, but a future field with
 *     special semantics (e.g. requiring SYSTEM_USER_ID as actor) would need
 *     a manual update here. WR-07 reviewed 2026-05-06; auditUpdate fix-path
 *     rejected — kept as documented hand-roll. If this pattern accrues a
 *     third site, extract a `forceAuditOverride(ctx, row, patch, userId)`
 *     helper.
 */
export const server_set_datetime = spacetimedb.reducer({
    tableName: t.string(),
    primaryKey: t.string(),
    field: t.string(),
    timestampMicros: t.string(),  // BigInt micros as string
}, (ctx, { tableName, primaryKey, field, timestampMicros }) => {
    requireTestDatabase(ctx);
    requireServer(ctx);

    const ts = new Timestamp(BigInt(timestampMicros));

    if (tableName === 'user_identity') {
        const identity = Identity.fromString(primaryKey);
        const row = ctx.db.UserIdentity.identity.find(identity);
        if (!row) throw new SenderError(`UserIdentity not found for identity ${primaryKey.slice(0, 16)}...`);

        if (field === 'lastSeenAt') {
            ctx.db.UserIdentity.identity.update(
                updateWithAudit(ctx, row, { lastSeenAt: ts }, SYSTEM_USER_ID)
            );
        } else if (field === 'createdDate') {
            // Hand-roll: auditUpdate preserves existing.createdDate (audit invariant).
            // See reducer docstring "Audit-column handling".
            ctx.db.UserIdentity.identity.update({
                ...row,
                createdDate: ts,
                lastModifiedById: SYSTEM_USER_ID,
                lastModifiedDate: ctx.timestamp,
            });
        } else {
            throw new SenderError(`Unsupported field "${field}" for user_identity. Supported: lastSeenAt, createdDate`);
        }
    } else if (tableName === 'lobby') {
        const lobbyId = parseInt(primaryKey, 10);
        if (isNaN(lobbyId)) throw new SenderError(`Invalid lobby ID: ${primaryKey}`);
        const row = ctx.db.Lobby.id.find(lobbyId);
        if (!row) throw new SenderError(`Lobby #${lobbyId} not found`);

        if (field === 'createdDate') {
            // Hand-roll: auditUpdate preserves existing.createdDate (audit invariant).
            // See reducer docstring "Audit-column handling".
            ctx.db.Lobby.id.update({
                ...row,
                createdDate: ts,
                lastModifiedById: SYSTEM_USER_ID,
                lastModifiedDate: ctx.timestamp,
            });
        } else {
            throw new SenderError(`Unsupported field "${field}" for lobby. Supported: createdDate`);
        }
    } else {
        throw new SenderError(`Unsupported table "${tableName}". Supported: user_identity, lobby`);
    }
});

/**
 * Server-only reducer: force a user's isOnline flag.
 * Test utility — maincloud disconnect detection can be delayed 30-60s,
 * making it unreliable in test windows. This lets tests explicitly
 * set a user offline before running GC or other online-sensitive logic.
 */
export const server_set_online = spacetimedb.reducer({
    userId: t.u32(),
    isOnline: t.bool(),
}, (ctx, { userId, isOnline }) => {
    requireTestDatabase(ctx);
    requireServer(ctx);

    const user = ctx.db.User.id.find(userId);
    if (!user) throw new SenderError(`User #${userId} not found`);

    // A48: presence is per identity in UserPresence; force every identity row of the user. Kept as the
    // test-side way to correct a stale row (see the staleness rule on the UserPresence table).
    for (const mapping of [...ctx.db.UserIdentity.user_id.filter(userId)]) {
        const presence = ctx.db.UserPresence.identity.find(mapping.identity);
        if (presence) {
            ctx.db.UserPresence.identity.update(updateWithAudit(ctx, presence, { isOnline, lastSeenAt: ctx.timestamp }, SYSTEM_USER_ID));
        } else {
            ctx.db.UserPresence.insert(insertWithAudit(ctx, {
                identity: mapping.identity,
                userId,
                isOnline,
                lastLoginAt: ctx.timestamp,
                lastSeenAt: ctx.timestamp,
            }, SYSTEM_USER_ID));
        }
    }
});

export const server_set_mmr = spacetimedb.reducer({
    userId: t.u32(),
    gameMode: t.string(),
    rating: t.u32(),
}, (ctx, { userId, gameMode, rating }) => {
    requireTestDatabase(ctx);
    requireServer(ctx);
    const systemUserId = SYSTEM_USER_ID;

    const user = ctx.db.User.id.find(userId);
    if (!user) {
        throw new SenderError(`User #${userId} not found`);
    }

    const validModes = ['MemoryOfChaos', 'ApocalypticShadow', 'AnomalyArbitration'];
    if (!validModes.includes(gameMode)) {
        throw new SenderError(`Invalid gameMode "${gameMode}". Must be one of: ${validModes.join(', ')}`);
    }

    // S11a (triage L5): the row of the active season (0 when none is active), the one the views and finalization read
    // (by_user_mode_season); a rating set while a season is active lands in that season.
    const seasonId = [...ctx.db.Season.is_active.filter(true)][0]?.id ?? 0;
    const existing = [...ctx.db.MmrRating.by_user_mode_season.filter([userId, { tag: gameMode } as any, seasonId])][0];

    if (existing) {
        // Delete + re-insert (composite PK) — P4 delete+insert-carry:
        // keep auditUpdate primitive because caller builds the full row here.
        ctx.db.MmrRating.delete(existing);
        ctx.db.MmrRating.insert({
            ...existing,
            rating,
            ...auditUpdate(ctx, existing, systemUserId),
        } as any);
    } else {
        ctx.db.MmrRating.insert(insertWithAudit(ctx, {
            userId,
            gameMode: { tag: gameMode, value: {} } as any,
            rating,
            matchesPlayed: 0,
            globalCompositeRating: undefined,
            seasonId,
        }, systemUserId) as any);
    }
});

/**
 * Server-only reducer: wipe all test state from non-seed tables.
 *
 * Fast alternative to `npm run stdb:publish:test:clear` + `stdb:bootstrap:test`
 * (expected ~100ms vs ~11s) for tests that need a clean slate mid-suite or
 * for suite-level afterAll cleanup.
 *
 * Preserves:
 *   - ServerIdentity
 *   - SYSTEM user (found by username 'SYSTEM'; its row id is autoInc, not 0) and its UserIdentity mappings
 *   - Seed data: HsrCharacter, HsrLightcone, HsrCharacterCost, HsrLightconeCost,
 *     HsrSynergyCost, Archetype, HsrCharacterArchetype
 *   - Starter achievements: Achievement + AchievementCriteria
 *   - Config: EloConfigTable, AccountRatingConfig
 *   - Scheduled jobs: IdentityGcJob, LobbyGcJob (seeded by scripts/stdb/bootstrap.ts)
 *   - PartnerServer (S14.4p): site content an admin keeps, like the config rows; not test state
 *
 * Deletes everything else: users (except SYSTEM), rosters, lobbies, tournaments,
 * match sessions + history, chat, stats, cost sets, calendar events, leaderboards,
 * pending user deletion jobs, bans, gc audit logs, link codes, suspensions.
 *
 * Safety:
 *   - Gated by requireTestDatabase() (STDB_TARGET must be 'test') and requireServer()
 *     (a registered Owner/Delegate identity, e.g. STDB_SERVER_TOKEN from .env.test.local)
 *   - Requires confirmation="NUKE_TEST_DATA" to prevent accidental invocation
 *   - DO NOT CALL IN PRODUCTION
 */
export const server_nuke_test_data = spacetimedb.reducer({
    confirmation: t.string(),
}, (ctx, { confirmation }) => {
    requireTestDatabase(ctx);
    requireServer(ctx);

    if (confirmation !== 'NUKE_TEST_DATA') {
        throw new SenderError(
            'server_nuke_test_data requires confirmation="NUKE_TEST_DATA". ' +
            'This reducer wipes all test state and must never be called in production.'
        );
    }

    let totalDeleted = 0;

    // Whole-table wipes use ctx.db.X.clear() (v2.2.0+, PR #4729).
    // The SYSTEM-preserving blocks below (UserPresence, UserIdentity, User) keep
    // iter+filter+delete because they must skip the SYSTEM row by username='SYSTEM'.

    // Delete order: children before parents is not strictly required
    // (SpacetimeDB does not enforce FKs) but follows the natural dependency
    // graph for readability.

    // ── Match session ephemeral
    ctx.db.MatchSessionStep.clear();
    ctx.db.MatchSession.clear();

    // ── Match result ephemeral
    ctx.db.MatchResultGame.clear();
    ctx.db.MatchResultParticipant.clear();
    ctx.db.MatchResultRecord.clear();

    // ── Match history (permanent under normal ops; wiped on nuke)
    ctx.db.MatchSessionStepHistory.clear();
    ctx.db.MatchSessionHistory.clear();
    ctx.db.MatchParticipantHistory.clear();
    ctx.db.MatchResultGameHistory.clear();
    ctx.db.PlayerRelationship.clear();

    // ── Lobby ephemeral (children first)
    ctx.db.LobbyCursorEvent.clear();
    ctx.db.LobbyCursorStamp.clear(); // S11a (L19): cursor throttle stamps
    ctx.db.RefereeTransferCheck.clear(); // A22a pending grace checks
    ctx.db.LobbyMemberAccount.clear();
    ctx.db.LobbyMember.clear();
    ctx.db.LobbyBan.clear();
    ctx.db.LobbyPassword.clear();
    ctx.db.LobbyPreset.clear();
    seedSystemLobbyPreset(ctx); // A33a: the built-in preset must exist for create_tournament (re-seeded, new id)
    ctx.db.Lobby.clear();

    // ── Bracket (group_phase_record dropped in S3, A23)
    ctx.db.BracketMatch.clear();
    // ── Scoring (A21/A56): live group scores, adjustments and lineups, and the archived lineups
    ctx.db.MatchResultGroupScore.clear();
    ctx.db.MatchResultAdjustment.clear();
    ctx.db.MatchLineup.clear();
    ctx.db.MatchLineupHistory.clear();
    // ── Tournament finalize job (A24(7), S8d): pending ticks of a tournament wiped below.
    ctx.db.TournamentFinalizeJob.clear();
    // ── Link codes (M5a): every pending code goes with the users below.
    ctx.db.LinkRequest.clear();
    // ── Suspensions (suspension-s1): every row goes with the users below.
    ctx.db.UserSuspension.clear();

    // ── Abuse controls (A42, B-7, A57): rate windows, the inline breaker's counters and alerts. AbuseConfig is
    // seeded by init and survives the nuke.
    ctx.db.UserRateState.clear();
    ctx.db.AbuseCounter.clear();
    ctx.db.AdminAlert.clear();

    // ── Tournaments (children first)
    ctx.db.TournamentStandIn.clear();
    ctx.db.TournamentAssistant.clear();
    ctx.db.TournamentTeamRequest.clear();
    ctx.db.TournamentTeamMember.clear();
    ctx.db.TournamentTeam.clear();
    ctx.db.TournamentEnrolled.clear();
    ctx.db.TournamentPlayerAccount.clear();
    ctx.db.Tournament.clear();

    // ── Chat
    ctx.db.ChatMessage.clear();

    // ── Stats, MMR, leaderboard
    ctx.db.MmrHistory.clear();
    ctx.db.MmrRating.clear();
    ctx.db.Leaderboard.clear();
    ctx.db.PlayerCharacterStat.clear();
    ctx.db.PlayerStat.clear();
    ctx.db.GlobalCharacterStat.clear();

    // ── Calendar
    ctx.db.CalendarEventInvite.clear();
    ctx.db.CalendarEvent.clear();
    ctx.db.SavedCalendar.clear();
    ctx.db.AvailabilitySlot.clear();

    // ── Seasons
    ctx.db.Season.clear();

    // ── Cost sets (user-defined; seed data lives in HsrCharacterCost etc.)
    ctx.db.CostSetDraftSynergy.clear();
    ctx.db.CostSetDraftLightcone.clear();
    ctx.db.CostSetDraftCharacter.clear();
    ctx.db.CostSet.clear();

    // ── Rosters
    ctx.db.HsrAccountCharacter.clear();
    ctx.db.HsrAccount.clear();
    ctx.db.UserLoadout.clear(); // S14.3s
    ctx.db.UserLoadoutRate.clear(); // S14.3s-limit
    ctx.db.UserUsernameRate.clear(); // S14.5s
    ctx.db.UserDisplayNameRate.clear(); // S14.5u

    // ── User achievements (keep Achievement/AchievementCriteria seed data)
    ctx.db.UserAchievement.clear();

    // ── GC audit
    ctx.db.GcResult.clear();

    // ── Pending user deletion jobs (would fail referencing deleted users anyway)
    ctx.db.UserDeletionJob.clear();

    // ── Bans
    ctx.db.BanRecord.clear();

    // ── Users: preserve the SYSTEM user and its auth chain.
    // SYSTEM_USER_ID is a SENTINEL (0) used for audit columns during bootstrap,
    // NOT the actual User.id of the SYSTEM row — User.id is autoInc, so the real
    // SYSTEM row gets whatever the first autoInc value was (typically 1). We
    // identify it by its unique username 'SYSTEM'.
    const systemUser = ctx.db.User.username.find('SYSTEM');
    const systemUserRowId = systemUser?.id;

    // A77 (S11a): the provider link columns are on User (UserPrivate merged); they go with the User rows below.
    ctx.db.DeletedUser.clear();

    // A48: presence rows of every non-SYSTEM user; the server identities' rows survive with their chain.
    const presences = [...ctx.db.UserPresence.iter()]
        .filter((p: any) => systemUserRowId === undefined || p.userId !== systemUserRowId);
    for (const p of presences) { ctx.db.UserPresence.delete(p); }
    if (presences.length > 0) console.log(`[NUKE] UserPresence: ${presences.length}`);
    totalDeleted += presences.length;

    const userIdents = [...ctx.db.UserIdentity.iter()]
        .filter((ui: any) => systemUserRowId === undefined || ui.userId !== systemUserRowId);
    for (const ui of userIdents) { ctx.db.UserIdentity.delete(ui); }
    if (userIdents.length > 0) console.log(`[NUKE] UserIdentity: ${userIdents.length}`);
    totalDeleted += userIdents.length;

    const users = [...ctx.db.User.iter()]
        .filter((u: any) => systemUserRowId === undefined || u.id !== systemUserRowId);
    for (const u of users) { ctx.db.User.delete(u); }
    if (users.length > 0) console.log(`[NUKE] User: ${users.length}`);
    totalDeleted += users.length;

    console.log(`[NUKE] server_nuke_test_data complete: ${totalDeleted} rows deleted from filtered blocks; the other tables listed above fully cleared via Table.clear()`);
});
