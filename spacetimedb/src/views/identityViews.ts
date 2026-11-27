// ─── Identity Views ───────────────────────────────────────────────────────────
// Views exposing user identity / profile data plus public roster account rows.
//
// 1. view_my_identity          — per-user, own UserIdentity mapping (identity + userId)
// 2. view_my_profile           — per-user, the caller's User row for the profile page (D-04; S9b row; A77 shape kept)
// 3. view_public_hsr_accounts  — anonymous, HsrAccount rows where isRosterPublic=true (D-22; S9b: is_roster_public index)
// 4. view_admin_user_private   — Moderator+, the provider link of every linked user (D-05; A77: read from User)
// 5. (view_user_by_username, the anonymous exact-match lookup: removed in S14.5v, A233 item 22)
// 6. view_my_achievements      — per-user, the caller's own titles (S14.5v, A233 item 21; was view_user_achievements(userId))
// 7. view_admin_users          — Moderator+, every User row without the provider columns (A77(1), S11a)
// 8. view_my_link_request      — per-user, the caller's link request: code, expiry, awaiting confirmation, pending name (M5a, M5a2)
// 9. view_my_suspension        — per-user, one row (user id only) while the caller's account is suspended (suspension-s1)
// 10. view_admin_suspensions   — Admin only, every suspended account with its reason (suspension-s1 fix pass)
// 11. view_username_taken      — per-user arg view (username): taken or free only, signed-in callers only (S14.5u, A231 item 5)
// 12. view_admin_user_achievements — Moderator+ arg view (userId): one user's titles (S14.5v, A233 item 21)
//
// suspension-s1 (A195(2), A214(6)): every per-user view resolves its caller through callerUserId / callerMapping
// (helpers/identity/viewAnonymity.ts), which treats a suspended caller as a visitor with no account; only
// view_my_suspension reads the mapping itself.
//
// `User` is private since S11a (A77): these views and the denormalized names / avatars of the other views are the only
// way user data reaches a client. No full scan in any view a non-staff client can read (S9b). The Moderator+ listings
// read the whole table after the role check (A37 exemption for admin views: small tables, tab-gated).

import spacetimedb from '@module/schema';
import { t } from 'spacetimedb/server';
import { Role } from '@module/types/enums';
import { callerMapping, callerUserId, staffCaller } from '@module/helpers/identity/viewAnonymity';
import { DISCORD_LOGIN_METHOD } from '@module/helpers/lobby/banHelper';
import { isAwaitingConfirm } from '@module/helpers/identity/linkCode';
import { isSuspended } from '@module/helpers/identity/suspension';
import { isRoleAtLeast } from '@module/helpers/identity/ensurePermissions';
import { SYSTEM_USER_ID } from '@module/helpers/admin/auditColumns';
import { normalizeUsername, USERNAME_MAX_LENGTH } from '@shared/identity';

/** A77(2) (S11a): `hasDiscordLinked` is no longer stored; a user is Discord-linked when its login method is Discord. */
const hasDiscordLinked = (user: any): boolean => user.loginMethod === DISCORD_LOGIN_METHOD;

// ---------------------------------------------------------------------------
// 1. My Identity (per-user view) — the caller's own identity mapping (callerMapping: none when suspended).
//    S9b: identity + userId only (no audit columns, no lastSeenAt: a connect no longer rewrites the client row).
// ---------------------------------------------------------------------------
const MyIdentityRow = t.object('MyIdentityRow', {
    identity: t.identity(),
    userId: t.u32(),
});

// Phase 15 D-01/D-02: moved from securityViews.ts
export const view_my_identity = spacetimedb.view(
    { name: 'view_my_identity', public: true },
    t.option(MyIdentityRow),
    (ctx) => {
        const mapping = callerMapping(ctx); // suspension-s1: none for a suspended caller
        if (!mapping) return undefined;
        return { identity: mapping.identity, userId: mapping.userId };
    }
);

// ---------------------------------------------------------------------------
// 2. My Profile (per-user view, layer 0) — the caller's User row (D-04), the profile page's row
//    (PAGE-MAP profile): id, username ("IPC Battleground UID"), displayName, avatarCharacterName,
//    displayedAchievementId, hasDiscordLinked, isGuest, role, and the provider fields (A46) when linked.
//    S9b (S3 hand-off): no presence (UserPresence, A48), no email / discordId / discordUsername (gone in S3),
//    no deletedAt, no audit columns. One row, PK `id` (updates in place: display name, avatar, title).
//    A77 (S11a): same row shape; the provider fields come from the User row (UserPrivate merged) and
//    `hasDiscordLinked` is derived (loginMethod 'discord'). linkedAt is not sent.
// ---------------------------------------------------------------------------
const MyProfileRow = t.row('MyProfileRow', {
    id: t.u32().primaryKey(),
    username: t.string(),
    displayName: t.string(),
    avatarCharacterName: t.string(),
    displayedAchievementId: t.u32().optional(),
    hasDiscordLinked: t.bool(),
    isGuest: t.bool(),
    role: Role,
    // Provider fields (only visible to the user themselves; A46 provider generalization; on User since A77)
    loginMethod: t.string().optional(),
    providerId: t.string().optional(),
    providerUsername: t.string().optional(),
});

// Phase 15 D-01/D-02: moved from securityViews.ts
export const view_my_profile = spacetimedb.view(
    { name: 'view_my_profile', public: true },
    t.array(MyProfileRow),
    (ctx) => {
        const userId = callerUserId(ctx); // suspension-s1: none for a suspended caller
        if (userId === undefined) return [];
        const user = ctx.db.User.id.find(userId);
        if (!user) return [];
        return [{
            id: user.id,
            username: user.username,
            displayName: user.displayName,
            avatarCharacterName: user.avatarCharacterName,
            displayedAchievementId: user.displayedAchievementId,
            hasDiscordLinked: hasDiscordLinked(user),
            isGuest: user.isGuest,
            role: user.role,
            loginMethod: user.loginMethod,
            providerId: user.providerId,
            providerUsername: user.providerUsername,
        }];
    }
);

// ---------------------------------------------------------------------------
// 8. view_my_link_request (per-user) — M5a (A44(3), A46), M5a2: the caller's own link request (LinkRequest is
//    private). At most one row (LinkRequest.identity is unique); nothing for another caller. Columns:
//      code                 the live code to hand to the auth function; unset once the code was presented (it is spent
//                           for presentation, so the view stops carrying it)
//      expiresAt            the code's 5-minute expiry, or the 2-minute confirm window once presented
//      awaitingConfirm      true once the auth function presented the code (confirm_link is the next step)
//      pendingProviderName  the Discord name about to be linked (only while awaiting confirmation)
//    Never confirmHash, never pendingProviderId. No primary key: one row per caller, and `code` is optional. A view has
//    no clock (ViewCtx carries no timestamp in SDK 2.16.3), so an expired row is still returned until the sweep removes
//    it; the client compares expiresAt with its own clock, and the reducers refuse an expired row anyway. No row at all
//    when the caller's user is gone, not a guest, linked or soft-deleted (M5a2 review).
// ---------------------------------------------------------------------------
const MyLinkRequestRow = t.row('MyLinkRequestRow', {
    code: t.string().optional(),
    expiresAt: t.timestamp(),
    awaitingConfirm: t.bool(),
    pendingProviderName: t.string().optional(),
});

export const view_my_link_request = spacetimedb.view(
    { name: 'view_my_link_request', public: true },
    t.array(MyLinkRequestRow),
    (ctx) => {
        const row = ctx.db.LinkRequest.identity.find(ctx.sender);
        if (!row) return [];
        // M5a2 review: a row the caller can never use or replace (request_link_code refuses a linked or soft-deleted
        // user) is not shown: no row when the caller's user is gone, no longer a guest, linked, or soft-deleted. Two
        // primary-key reads; the row itself is left to the sweep (no deletion on read).
        const userId = callerUserId(ctx); // suspension-s1: none for a suspended caller
        const user = userId !== undefined ? ctx.db.User.id.find(userId) : undefined;
        if (!user || !user.isGuest || user.loginMethod !== undefined || user.deletedAt !== undefined) return [];
        const awaiting = isAwaitingConfirm(row);
        return [{
            code: row.usedAt === undefined ? row.code : undefined,
            expiresAt: row.expiresAt,
            awaitingConfirm: awaiting,
            pendingProviderName: awaiting ? row.pendingProviderName : undefined,
        }];
    }
);

// ---------------------------------------------------------------------------
// 9. view_my_suspension (per-user) — suspension-s1 (A195, A213, A214): one row when the caller's account is suspended,
//    none otherwise. The one per-caller view that does not go through callerUserId (it must answer a suspended caller).
//    The row carries the user id only: no reason, no staff id, no date (A213(5), A214(1)(5)); the client step shows the
//    suspended screen while the row exists. Two primary-key reads (UserIdentity, UserSuspension); nothing is sent to a
//    caller who is not suspended.
// ---------------------------------------------------------------------------
const MySuspensionRow = t.row('MySuspensionRow', {
    userId: t.u32().primaryKey(),
});

export const view_my_suspension = spacetimedb.view(
    { name: 'view_my_suspension', public: true },
    t.array(MySuspensionRow),
    (ctx) => {
        const mapping = ctx.db.UserIdentity.identity.find(ctx.sender);
        if (!mapping || !isSuspended(ctx, mapping.userId)) return [];
        return [{ userId: mapping.userId }];
    }
);

// ---------------------------------------------------------------------------
// 10. view_admin_suspensions (Admin only) — suspension-s1 fix pass: the list of suspended accounts, for the
//    `manage-user suspended` command and a later admin tab. Not in Layer 0. The caller is resolved through staffCaller
//    (so through callerUserId: a suspended Admin gets nothing, the list holds their own reason), then an Admin role is
//    required (a Moderator gets nothing). The script's delegate maps to the SYSTEM user (Admin, never suspended) and
//    passes. Only after the role check is UserSuspension read in full (A37 exemption for admin views: small, tab-gated).
//    One row per suspended user, PK `userId`: username and display name (User is private, so denormalized here), the
//    reason, `suspendedById` (0 = SYSTEM_USER_ID, a server call) with that user's username (`SYSTEM` for 0; unset when
//    the staff user no longer exists), and `suspendedAt` (the row's createdDate). A user pending deletion (deletedAt set,
//    or the User row already gone) gives no row: the deletion removes the suspension within seconds.
// ---------------------------------------------------------------------------
const AdminSuspensionRow = t.row('AdminSuspensionRow', {
    userId: t.u32().primaryKey(),
    username: t.string(),
    displayName: t.string(),
    reason: t.string(),
    suspendedById: t.u32(),
    suspendedByUsername: t.string().optional(),
    suspendedAt: t.timestamp(),
});

export const view_admin_suspensions = spacetimedb.view(
    { name: 'view_admin_suspensions', public: true },
    t.array(AdminSuspensionRow),
    (ctx) => {
        const staff = staffCaller(ctx); // through callerUserId: none for a suspended caller
        if (!staff || !isRoleAtLeast(staff.role, 'Admin')) return [];
        const rows: any[] = [];
        // Admin-only full read after the role check (A37 exemption for admin views: small table, tab-gated)
        for (const s of ctx.db.UserSuspension.iter()) {
            const user = ctx.db.User.id.find(s.userId);
            if (!user || user.deletedAt !== undefined) continue; // pending deletion: the row goes with the account
            const byUsername = s.suspendedById === SYSTEM_USER_ID
                ? 'SYSTEM'
                : ctx.db.User.id.find(s.suspendedById)?.username;
            rows.push({
                userId: s.userId,
                username: user.username,
                displayName: user.displayName,
                reason: s.reason,
                suspendedById: s.suspendedById,
                suspendedByUsername: byUsername,
                suspendedAt: s.createdDate,
            });
        }
        return rows;
    }
);

// ---------------------------------------------------------------------------
// 3. view_public_hsr_accounts — anonymous view over HsrAccount rows the owner made public (isRosterPublic),
//    through the S9b `is_roster_public` btree index (no scan). Characters included; the rating only when the
//    owner also set isRatingPublic. Flat rows (one per character); an account with no characters emits one row
//    with characterName / eidolonLevel undefined. The owner's `userId` is present: a public roster is
//    identified by the owner's choice (not an anonymous context, A37); the residual risk that a public roster
//    fingerprints an anonymized seat under OpenRoster is the one A40 accepts for ratings.
// ---------------------------------------------------------------------------
const PublicHsrAccountRow = t.object('PublicHsrAccountRow', {
    accountId: t.u32(),
    userId: t.u32(),
    uid: t.string(),
    region: t.string(),
    displayLabel: t.string(),
    accountRating: t.u32().optional(),
    characterName: t.string().optional(),
    eidolonLevel: t.u8().optional(),
});

// Phase 15 D-01/D-02: moved from anonymousViews.ts
// Phase 15.5 D-04: renamed from view_public_accounts — underlying table is HsrAccount; name now names the source.
export const view_public_hsr_accounts = spacetimedb.anonymousView(
    { name: 'view_public_hsr_accounts', public: true },
    t.array(PublicHsrAccountRow),
    (ctx) => {
        const results: any[] = [];
        for (const account of ctx.db.HsrAccount.is_roster_public.filter(true)) {
            const base = {
                accountId: account.id,
                userId: account.userId,
                uid: account.uid,
                region: account.region,
                displayLabel: account.displayLabel,
                accountRating: account.isRatingPublic ? account.accountRating : undefined,
            };
            const characters = [...ctx.db.HsrAccountCharacter.hsr_account_id.filter(account.id)];
            if (characters.length === 0) {
                results.push({ ...base, characterName: undefined, eidolonLevel: undefined });
            } else {
                for (const char of characters) {
                    results.push({ ...base, characterName: char.characterName, eidolonLevel: char.eidolonLevel });
                }
            }
        }
        return results;
    }
);

// ---------------------------------------------------------------------------
// 4. Admin User Private (Moderator+) — the provider link of every linked user, so staff can look up the provider
//    name / id for moderation and the ban form (D-05). `[]` for anyone below Moderator. S9b: a staff-only full read
//    after the role check, no audit columns. PK `userId` (a relink updates the row in place).
//    A77 (S11a): same row shape, read from User (UserPrivate merged): one row per user with a provider linked
//    (loginMethod and providerId set); guests and never-linked users give no row, as they had no UserPrivate row.
// ---------------------------------------------------------------------------
const AdminUserPrivateRow = t.row('AdminUserPrivateRow', {
    userId: t.u32().primaryKey(),
    loginMethod: t.string(),
    providerId: t.string(),
    providerUsername: t.string(),
});

// Phase 15 D-01/D-02: moved from securityViews.ts
export const view_admin_user_private = spacetimedb.view(
    { name: 'view_admin_user_private', public: true },
    t.array(AdminUserPrivateRow),
    (ctx) => {
        if (!staffCaller(ctx)) return [];
        const rows: any[] = [];
        // staff-only full read (A37 exemption for admin views: small tables, tab-gated)
        for (const u of ctx.db.User.iter()) {
            if (u.loginMethod === undefined || u.providerId === undefined) continue;
            rows.push({
                userId: u.id,
                loginMethod: u.loginMethod,
                providerId: u.providerId,
                providerUsername: u.providerUsername ?? '',
            });
        }
        return rows;
    }
);

// ---------------------------------------------------------------------------
// 7. view_admin_users (Moderator+) — A77(1) (S11a): the admin panel's Users tab, which subscribed the public `User`
//    table before A77 (PAGE-MAP D6). Every User row with the columns the tab read then: id (PK), username, displayName,
//    isGuest, role, hasDiscordLinked (derived, A77(2)), avatarCharacterName, displayedAchievementId?, deletedAt? and the
//    four audit columns (the mockup's hidden-by-default columns). The provider columns stay in
//    view_admin_user_private (row shape kept, A77(2)); linkedAt is not sent. `[]` for anyone below Moderator
//    (staffCaller); a staff-only full read after the role check (A37 exemption for admin views: tab-gated).
// ---------------------------------------------------------------------------
const AdminUserRow = t.row('AdminUserRow', {
    id: t.u32().primaryKey(),
    username: t.string(),
    displayName: t.string(),
    isGuest: t.bool(),
    role: Role,
    hasDiscordLinked: t.bool(),
    avatarCharacterName: t.string(),
    displayedAchievementId: t.u32().optional(),
    deletedAt: t.timestamp().optional(),
    createdById: t.u32(),
    createdDate: t.timestamp(),
    lastModifiedById: t.u32(),
    lastModifiedDate: t.timestamp(),
});

export const view_admin_users = spacetimedb.view(
    { name: 'view_admin_users', public: true },
    t.array(AdminUserRow),
    (ctx) => {
        if (!staffCaller(ctx)) return [];
        const rows: any[] = [];
        // staff-only full read (A37 exemption for admin views: small tables, tab-gated)
        for (const u of ctx.db.User.iter()) {
            rows.push({
                id: u.id,
                username: u.username,
                displayName: u.displayName,
                isGuest: u.isGuest,
                role: u.role,
                hasDiscordLinked: hasDiscordLinked(u),
                avatarCharacterName: u.avatarCharacterName,
                displayedAchievementId: u.displayedAchievementId,
                deletedAt: u.deletedAt,
                createdById: u.createdById,
                createdDate: u.createdDate,
                lastModifiedById: u.lastModifiedById,
                lastModifiedDate: u.lastModifiedDate,
            });
        }
        return rows;
    }
);

// 5. view_user_by_username(username) (S9b, the anonymous exact-match lookup) was removed in S14.5v (A233 item 22): the
//    taken check is view_username_taken (S14.5u); the calendar's exact-match search gets its own signed-in lookup when
//    the calendar page is built (docs/calendar/architecture.md).

// ---------------------------------------------------------------------------
// 11. view_username_taken(username) — S14.5u (A231 item 5): the profile's "is this name taken" check while typing.
//    Answers only taken or free: at most one row `{ username, taken: true }`, where `username` is the normalised query
//    (trimmed and lowercased, so the stored lowercase name is found; the rule itself refuses upper case, so the page
//    runs usernameRuleError first and asks only for a name the rule accepts) and never anything of the holder. A query
//    longer than USERNAME_MAX_LENGTH after trimming gets no row and no index read.
//    Only for a caller who resolves to a user that is not suspended (callerUserId; guests included); a visitor or a
//    suspended caller gets nothing. The caller's own current username is free for them (no row). One read of the
//    unique User.username index plus the caller's two primary-key reads; never a scan. A holder pending deletion
//    still holds the name (the reducers refuse it too), so the answer stays "taken" until the row is gone. Reserved
//    names are the rule's business (usernameRuleError), not this view's. A view has no clock.
//    Per caller (not shared per argument like the anonymous views): the answer depends on who asks.
// ---------------------------------------------------------------------------
const UsernameTakenRow = t.row('UsernameTakenRow', {
    username: t.string(),
    taken: t.bool(),
});

export const view_username_taken = spacetimedb.view(
    { name: 'view_username_taken', public: true },
    { username: t.string() },
    t.array(UsernameTakenRow),
    (ctx, { username }) => {
        const userId = callerUserId(ctx); // none for a visitor or a suspended caller
        if (userId === undefined) return [];
        const name = normalizeUsername(username).toLowerCase();
        // S14.5u fix pass (review L3): no stored name is longer than the rule allows, so a longer query is free with no read.
        if (name.length === 0 || name.length > USERNAME_MAX_LENGTH) return [];
        const holder = ctx.db.User.username.find(name);
        if (!holder || holder.id === userId) return [];
        return [{ username: name, taken: true }];
    }
);

// ---------------------------------------------------------------------------
// 6. view_my_achievements — S14.5v (A233 item 21): the caller's own titles, for the profile's achievements view. Replaces
//    view_user_achievements(userId) (S9b), which answered for any id without a sign-in: since S14.5v `user_achievement`
//    is private and a player's full list of titles is theirs alone; others see only the worn title, carried as
//    `displayedAchievementId` by the profile, member, relationship, card and leaderboard rows. Same row as before:
//    `achievementId` + `awardedAt` (the row's createdDate); no `awardedById`, no userId and no audit columns. A guest
//    reads their own titles too (earned in casual play). A visitor, an unmapped identity and a suspended caller get
//    nothing (callerUserId). Keyless (the row type is shared with the staff view below, and a view with arguments takes
//    no primary key). Index-only: UserIdentity.identity, UserAchievement.by_user.
// ---------------------------------------------------------------------------
const UserAchievementViewRow = t.row('UserAchievementViewRow', {
    achievementId: t.u32(),
    awardedAt: t.timestamp(),
});

/** The user's titles as the two achievement views send them (index UserAchievement.by_user). */
function achievementRowsOf(ctx: any, userId: number): any[] {
    const rows: any[] = [];
    for (const ua of ctx.db.UserAchievement.by_user.filter(userId)) {
        rows.push({ achievementId: ua.achievementId, awardedAt: ua.createdDate });
    }
    return rows;
}

export const view_my_achievements = spacetimedb.view(
    { name: 'view_my_achievements', public: true },
    t.array(UserAchievementViewRow),
    (ctx) => {
        const userId = callerUserId(ctx); // none for a visitor or a suspended caller
        if (userId === undefined) return [];
        return achievementRowsOf(ctx, userId);
    }
);

// ---------------------------------------------------------------------------
// 12. view_admin_user_achievements(userId) — S14.5v (A233 item 21, staff keep access): one user's titles for a Moderator
//    or an Admin (staffCaller: nothing for anyone else, a suspended staff member included). The same row as
//    view_my_achievements. Per caller (not shared per argument): the answer depends on who asks. One argument set at a
//    time on a client. Index-only after the role check: UserAchievement.by_user.
// ---------------------------------------------------------------------------
export const view_admin_user_achievements = spacetimedb.view(
    { name: 'view_admin_user_achievements', public: true },
    { userId: t.u32() },
    t.array(UserAchievementViewRow),
    (ctx, { userId }) => {
        if (!staffCaller(ctx)) return [];
        return achievementRowsOf(ctx, userId);
    }
);
