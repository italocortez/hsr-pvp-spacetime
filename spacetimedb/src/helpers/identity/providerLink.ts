import { SenderError } from 'spacetimedb/server';
import type { Identity } from 'spacetimedb';
import { updateWithAudit } from '@module/helpers/admin/auditHelpers';
import { SYSTEM_USER_ID } from '@module/helpers/admin/auditColumns';
import { performUserDeletion } from '@module/helpers/identity/userDeletionHelper';
import { providerUsername, USERNAME_MAX_LENGTH } from '@module/helpers/identity/usernames';
import { moveTournamentTiesToUser } from '@module/helpers/tournament/entryTransfer';
import { rejectIfBanned, DISCORD_LOGIN_METHOD } from '@module/helpers/lobby/banHelper';
import { LIVE_STAGES, slotIsCoach, slotIsSpectator } from '@module/helpers/lobby/lobbyHelpers';
import { isSuspended, SUSPENDED_SIGN_IN_TEXT } from './suspension';

// The guest -> verified merge of a provider link. Since M5a3 only confirm_link runs it (the identity is the caller,
// found through its LinkRequest row); linker_present_code runs planProviderLink as a pre-check, and the direct
// identity-hex reducer server_link_provider is removed. Moved out of reducers/identity/server.ts in M5a
// unchanged. It runs in two steps so a caller can catch a refusal without leaving a half-written merge behind:
//   planProviderLink   every check; throws a SenderError and writes nothing;
//   applyProviderLink  every write; its one possible SenderError is NO_FREE_USERNAME_TEXT (providerUsername, A228
//                      item 2), when the handle and all 9 `user_<digits>` fallback candidates are taken. Practically
//                      unreachable: since the second S14.5s fix pass the `user_` prefix is reserved, so no player can
//                      choose a fallback name; only another sign-in with the same last 8 Discord digits, or a name
//                      from before the rule, can hold one. confirm_link does not catch it: the whole transaction rolls
//                      back, so no half-written merge is left and the link request stays.

/** A113(4) (S10m): the refusal of a sign-in to an existing account while the guest plays a live game. */
export const FINISH_GAME_BEFORE_SIGN_IN_TEXT = 'Finish your current game before signing in to an existing account.';

/** The terminal refusal of an identity with no UserIdentity mapping (Cases 2 and 3). */
export const IDENTITY_NOT_REGISTERED_TEXT = 'Identity not registered. Call login_as_guest first.';

/**
 * A113(4): the user holds a player seat (BluePlayer / RedPlayer; coach and spectator seats do not count) that is not
 * abandoned (A68(4): an away seat still counts, its holder may return) in a lobby whose stage is Drafting, Equipping or
 * Scoring (LIVE_STAGES). Waiting and AwaitingResult lobbies do not count.
 */
function isSeatedInLiveGame(ctx: any, userId: number): boolean {
    for (const m of ctx.db.LobbyMember.user_id.filter(userId)) {
        if (slotIsSpectator(m.lobbySlot) || slotIsCoach(m.lobbySlot) || m.abandonedAt !== undefined) continue;
        const lobby = ctx.db.Lobby.id.find(m.lobbyId);
        if (lobby && LIVE_STAGES.includes(lobby.stage.tag)) return true;
    }
    return false;
}

/**
 * C0 controls, DEL and C1 controls; and (M5a2 review) the Unicode bidi controls and zero-width format characters:
 * U+061C, U+180E, U+200B-U+200F, U+202A-U+202E, U+2060-U+2064, U+2066-U+2069, U+FEFF.
 */
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F؜᠎​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

/** The first `max` UTF-16 units of `s`, one fewer when the cut would leave a lone high surrogate. */
export function capOnCodePoint(s: string, max: number): string {
    if (s.length <= max) return s;
    const code = s.charCodeAt(max - 1);
    return s.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

/** The provider name as the merge stores it: control characters stripped, trimmed, capped on a code point boundary. */
export function cleanProviderName(providerName: string | undefined): string {
    return capOnCodePoint((providerName ?? '').replace(CONTROL_CHARS, '').trim(), USERNAME_MAX_LENGTH);
}

export interface ProviderLinkInput {
    provider: string;       // 'discord' -- extensible for future providers
    providerId: string;
    providerName: string;
}

/** What applyProviderLink writes; built only by planProviderLink. */
export type ProviderLinkPlan =
    | { kind: 'repoint'; callerIdentity: Identity; userMapping: any; currentUser: any; providerOwner: any }
    | { kind: 'upgrade'; userMapping: any; currentUser: any; loginMethod: string; providerId: string; name: string };

/**
 * Every check of the merge, in the order the former server_link_provider ran them. Writes nothing.
 * `resolveIdentity` is called after the ban check.
 */
export function planProviderLink(ctx: any, input: ProviderLinkInput, resolveIdentity: () => Identity): ProviderLinkPlan {
    const { provider, providerId, providerName } = input;

    // Validate inputs. S10e (identity audit #3): the provider name is trimmed and capped like a username
    // (USERNAME_MAX_LENGTH, update_username / update_display_name). M5a review: C0 / C1 control characters (and DEL) are
    // stripped first, and the cap never splits a surrogate pair.
    // M5a3: reached only by linker_present_code with a provider other than Discord (a Discord id is shape-checked
    // first, and the merge then refuses the provider anyway); confirm_link never gets here with an empty id.
    if (!providerId || providerId.length === 0) {
        throw new SenderError('providerId is required');
    }
    const name = cleanProviderName(providerName);
    if (name.length === 0) {
        throw new SenderError('providerName is required');
    }

    // Validate provider (A46: the token's login_method; Discord-only policy at launch)
    const validProviders = [DISCORD_LOGIN_METHOD];
    if (!validProviders.includes(provider)) {
        throw new SenderError(`Invalid provider "${provider}". Must be one of: ${validProviders.join(', ')}`);
    }
    const loginMethod = provider;

    // Ban check (D-08 enforcement point 1: link-time)
    rejectIfBanned(ctx, loginMethod, providerId);

    // Resolve the end-user's identity -> UserIdentity -> User
    const callerIdentity = resolveIdentity();
    const userMapping: any = ctx.db.UserIdentity.identity.find(callerIdentity);

    let currentUser: any = null;
    if (userMapping) {
        currentUser = ctx.db.User.id.find(userMapping.userId);
    }

    // Check if a user already holds this provider identity (A77: the provider columns are on User)
    // Still open (not done in M5a): switch to the composite by_method_and_provider index, filter([loginMethod, providerId]),
    // once the multi-column filter is re-verified on this SDK (banHelper notes the same for BanRecord).
    const existingByProvider = [...ctx.db.User.provider_id.filter(providerId)]
        .filter((u: any) => u.loginMethod === loginMethod);
    const providerOwner = existingByProvider.length > 0 ? existingByProvider[0] : null;

    // suspension-s1 (A195, A214): no sign-in to a suspended account. Covers linker_present_code (the pre-check) and
    // confirm_link (run again before the merge). The requesting side is checked too, for one rule (a guest is never
    // suspended, A213(7)). One short line with no date: the auth function shows it after "Sign-in refused." (A178(6)).
    // Every holder of the Discord id is tested, not only the first (review M9; two holders should never exist).
    const anyHolderSuspended = existingByProvider.some((u: any) => isSuspended(ctx, u.id));
    if (anyHolderSuspended || (currentUser && isSuspended(ctx, currentUser.id))) {
        throw new SenderError(SUSPENDED_SIGN_IN_TEXT);
    }

    // M5a3: both reducers that run the merge first require the live, unlinked guest that asked
    // (ensureStillTheRequestingGuest), so the non-guest sides below (a verified currentUser: re-point without the
    // live-game check, or Case 1c, the refresh of an already linked identity) are no longer reached by any reducer.
    // Kept, and pinned by direct tests (__tests__/identity/provider-link-direct.test.ts).
    if (currentUser) {
        if (providerOwner && providerOwner.id !== currentUser.id) {
            // A113(4) (S10m): the guest is deleted by the re-point when this identity is its only link. On that path,
            // refuse before any change while the guest holds a player seat (not coach, not spectator, not abandoned) in
            // a lobby that is Drafting, Equipping or Scoring: its game would lose a player.
            if (currentUser.isGuest && [...ctx.db.UserIdentity.user_id.filter(currentUser.id)].length <= 1 && isSeatedInLiveGame(ctx, currentUser.id)) {
                throw new SenderError(FINISH_GAME_BEFORE_SIGN_IN_TEXT);
            }
            return { kind: 'repoint', callerIdentity, userMapping, currentUser, providerOwner };
        }
        return { kind: 'upgrade', userMapping, currentUser, loginMethod, providerId, name };
    }

    // No UserIdentity mapping exists for this identity yet (Case 2, cross-device login with a known provider, and
    // Case 3, a fresh identity, alike): the client must call login_as_guest first.
    // M5a3: confirm_link refuses an unmapped caller before the merge; only linker_present_code still gets here, when the
    // requesting identity's mapping was removed after the request (admin_delete_row('UserIdentity') while the guest
    // lives on through another identity).
    throw new SenderError(IDENTITY_NOT_REGISTERED_TEXT);
}

/** Every write of the merge for a plan from planProviderLink. Audit actor: SYSTEM. */
export function applyProviderLink(ctx: any, plan: ProviderLinkPlan): void {
    const systemUserId = SYSTEM_USER_ID;

    if (plan.kind === 'repoint') {
        // Case 1b: Identity currently points to a different user (guest),
        // but the provider account belongs to an existing verified user.
        // Re-point identity to the provider owner, clean up orphaned guest.
        const { callerIdentity, userMapping, currentUser, providerOwner } = plan;
        const oldGuestId = currentUser.id;
        const wasGuest = currentUser.isGuest;

        ctx.db.UserIdentity.identity.update(updateWithAudit(ctx, userMapping, {
            userId: providerOwner.id,
            lastSeenAt: ctx.timestamp,
        }, systemUserId));

        // A48 (S3 review M3): client_connected does not re-run after a mid-connection re-point, so the
        // identity's UserPresence row follows the mapping here (userId + lastLoginAt), before the guest's
        // own presence rows go with performUserDeletion below. M5 owns the rest of the link flow.
        const presence = ctx.db.UserPresence.identity.find(callerIdentity);
        if (presence) {
            ctx.db.UserPresence.identity.update(updateWithAudit(ctx, presence, {
                userId: providerOwner.id,
                lastLoginAt: ctx.timestamp,
            }, systemUserId));
        }

        // M5a3: always a guest through the reducers (see planProviderLink); the non-guest side is unreachable, kept.
        if (wasGuest) {
            const remainingLinks = [...ctx.db.UserIdentity.user_id.filter(oldGuestId)];
            if (remainingLinks.length === 0) {
                // A112 (S10l): the guest's entries in unfinished tournaments move to the existing user first; the
                // ones it cannot hold are settled by the deletion (A94(2)).
                moveTournamentTiesToUser(ctx, oldGuestId, providerOwner.id, systemUserId);
                performUserDeletion(ctx, oldGuestId, systemUserId);
            }
        }
        return;
    }

    // Case 1a / 1c: Upgrade guest or refresh provider info
    // S10e (identity audit #3): a guest upgrade takes the provider name, or a derived free one on a collision.
    // A77 (S11a): the provider columns are written on the User row (formerly the UserPrivate upsert). linkedAt is
    // the time the current provider account was linked: set on the first link and when the provider id or login
    // method changes; a refresh of the same link (Case 1c) keeps it and updates the provider name only.
    // M5a3: Case 1c and the non-guest sides of the ternaries below are no longer reached by any reducer (kept).
    const { userMapping, currentUser, loginMethod, providerId, name } = plan;
    const sameLink = currentUser.loginMethod === loginMethod && currentUser.providerId === providerId;
    ctx.db.User.id.update(updateWithAudit(ctx, currentUser, {
        // A228 item 2 (S14.5s fix pass): the name follows the shared username rule (lowercase, reserved names refused,
        // a suffix or a fallback base when needed); the display name keeps the provider name as it comes.
        username: currentUser.isGuest ? providerUsername(ctx, name, providerId, currentUser.id) : currentUser.username,
        displayName: currentUser.isGuest ? name : currentUser.displayName,
        isGuest: false,
        loginMethod,
        providerId,
        providerUsername: name,
        linkedAt: sameLink && currentUser.linkedAt !== undefined ? currentUser.linkedAt : ctx.timestamp,
    }, systemUserId));
    // S14.5u fix pass (review S2): the sign-in replaced the guest's own display name, so the hour that change
    // started is dropped with it; the new member may pick a name at once. Only when the name actually changes.
    if (currentUser.isGuest && name !== currentUser.displayName && ctx.db.UserDisplayNameRate.userId.find(currentUser.id)) {
        ctx.db.UserDisplayNameRate.userId.delete(currentUser.id);
    }
    ctx.db.UserIdentity.identity.update(updateWithAudit(ctx, userMapping, {
        lastSeenAt: ctx.timestamp,
    }, systemUserId));
}
