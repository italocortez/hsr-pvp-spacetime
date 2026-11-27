import { SenderError } from 'spacetimedb/server';
import { updateWithAudit } from '@module/helpers/admin/auditHelpers';

/** Map of UID first digit to HSR region name */
const REGION_MAP: Record<string, string> = {
    '6': 'America',
    '7': 'Europe',
    '8': 'Asia',
    '9': 'TW_HK_MO',
};

/**
 * Validates that a UID is exactly 9 digits and starts with a valid region digit.
 * Throws SenderError on failure.
 */
export function validateUid(uid: string): void {
    if (!/^\d{9}$/.test(uid)) {
        throw new SenderError('UID must be exactly 9 digits');
    }
    if (!REGION_MAP[uid[0]]) {
        throw new SenderError(`Invalid UID: first digit must be 6, 7, 8, or 9`);
    }
}

/**
 * Derives the HSR region string from the first digit of the UID.
 * Must be called AFTER validateUid().
 */
export function deriveRegion(uid: string): string {
    const region = REGION_MAP[uid[0]];
    if (!region) {
        throw new SenderError(`Invalid UID: first digit "${uid[0]}" does not map to a known region`);
    }
    return region;
}

/** S10f (roster audit #5): HsrAccount.displayLabel cap, the same 32 characters as User.displayName (profile.ts). */
export const MAX_DISPLAY_LABEL_LENGTH = 32;

/** Rejects a trimmed display label longer than MAX_DISPLAY_LABEL_LENGTH (the label reaches public roster views). */
export function ensureDisplayLabelLength(trimmedLabel: string): void {
    if (trimmedLabel.length > MAX_DISPLAY_LABEL_LENGTH) {
        throw new SenderError(`Display label cannot exceed ${MAX_DISPLAY_LABEL_LENGTH} characters`);
    }
}

/**
 * S14.5v (A233 item 12): create_hsr_account's refusal of a UID another of the caller's own game accounts holds. The
 * roster page's sentence for the same case starts with it (`ownDuplicate` in web/src/pages/profile/rosterText.ts).
 */
export const OWN_DUPLICATE_UID_TEXT = 'You already have a game account with this UID.';

/**
 * S14.5v (A233 item 12): the staff tools' refusal of the same case, for the target player (admin_create_hsr_account,
 * mod_update_hsr_account_uid).
 */
export const PLAYER_DUPLICATE_UID_TEXT = 'This player already has a game account with this UID.';

/**
 * S14.5v (A233 item 12): true when a game account of `userId` other than `exceptAccountId` holds `uid`. One user never
 * gets the same UID on two accounts through the reducers; the same UID on accounts of different users stays allowed and
 * flagged (recalcDuplicateUid). Rows written before this rule are left as they are. Index: HsrAccount.user_id (at most
 * five rows).
 */
export function userHoldsUid(ctx: any, userId: number, uid: string, exceptAccountId?: number): boolean {
    for (const acc of ctx.db.HsrAccount.user_id.filter(userId)) {
        if (acc.uid === uid && acc.id !== exceptAccountId) return true;
    }
    return false;
}

/**
 * Recalculates isDuplicateUid for ALL accounts sharing the given UID.
 * Called after account creation or deletion.
 * If 2+ accounts share the UID, all get isDuplicateUid = true.
 * If only 1 account has the UID, it gets isDuplicateUid = false.
 */
export function recalcDuplicateUid(ctx: any, uid: string, actorId: number): void {
    const accounts = [...ctx.db.HsrAccount.uid.filter(uid)];
    const isDuplicate = accounts.length > 1;
    for (const acc of accounts) {
        if (acc.isDuplicateUid !== isDuplicate) {
            ctx.db.HsrAccount.id.update(
                updateWithAudit(ctx, acc, { isDuplicateUid: isDuplicate }, actorId),
            );
        }
    }
}
