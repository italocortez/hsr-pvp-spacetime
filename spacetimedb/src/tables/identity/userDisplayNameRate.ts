import { table, t } from 'spacetimedb/server';

// S14.5u (A231 item 2): the time of a user's last accepted display name change, one row per user, created on the first
// accepted update_display_name (consumeDisplayNameChangeAllowance, helpers/identity/usernames.ts; once per hour,
// DISPLAY_NAME_CHANGE_INTERVAL_MS in @shared/identity). Guests have one too. A table of its own instead of a column on
// User or UserUsernameRate, so the change stays additive on a live database (the UserUsernameRate precedent). Private,
// no view reads it; deleted with the user (performUserDeletion) and cleared by server_nuke_test_data. Staff renames
// (admin_update_user) and the display name a Discord sign-in sets do not count.
export const userDisplayNameRateColumns = {
    userId: t.u32().primaryKey(),
    lastChangeAt: t.timestamp(),
    createdById: t.u32(),
    createdDate: t.timestamp(),
    lastModifiedById: t.u32(),
    lastModifiedDate: t.timestamp(),
};

export const UserDisplayNameRate = table({
    name: 'user_display_name_rate',
    public: false,
}, userDisplayNameRateColumns);
