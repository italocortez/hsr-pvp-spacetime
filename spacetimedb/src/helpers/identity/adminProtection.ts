import { SenderError } from 'spacetimedb/server';
import { isRoleAtLeast } from './ensurePermissions';

// ─── Admin accounts: what only the server may do (A215, A216; S14.5v, A233 items 25, 26) ────────────────────────
// From the app no caller bans or deletes an Admin (or SYSTEM, an Admin too); the server keeps the power
// (server_delete_user through `manage-user delete`; there is no server ban reducer). Suspension has its own check
// (suspensionActions.ts, A215) and the role rules live in admin_update_user (A216, A233 item 25).

/** S14.5v (A233 item 26): the refusal of a ban that would hit an Admin's account (admin_ban_user). */
export const ADMIN_BAN_FROM_APP_TEXT = 'An Admin cannot be banned from the app.';

/**
 * S14.5v (A233 item 26): the refusal of an app deletion of an Admin's account (admin_delete_row 'User' and
 * 'UserIdentity', delete_my_account).
 */
export const ADMIN_DELETE_FROM_APP_TEXT = 'An Admin cannot be deleted from the app.';

/**
 * S14.5w fix pass (review-v L1): server_set_role, the one path that grants Admin, refuses an account pending deletion
 * (`deletedAt` set), so its deletion job cannot remove a freshly promoted Admin.
 */
export const ROLE_PENDING_DELETION_TEXT =
    'This account is pending deletion, so its role cannot be changed.';

/** True for an Admin and for the SYSTEM user (whose role is Admin; checked by name too, as everywhere else). */
export function isProtectedAdmin(user: any): boolean {
    return user.username === 'SYSTEM' || isRoleAtLeast(user.role, 'Admin');
}

/** Throws ADMIN_DELETE_FROM_APP_TEXT when `user` is an Admin or SYSTEM (an app path is about to delete the account). */
export function ensureNotAdminDeletion(user: any): void {
    if (isProtectedAdmin(user)) throw new SenderError(ADMIN_DELETE_FROM_APP_TEXT);
}
