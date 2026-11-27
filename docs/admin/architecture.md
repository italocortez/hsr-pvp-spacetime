# Admin & Server Operations -- Architecture

Last updated: 2026-11-06

## Overview

The admin feature covers privileged server operations: server identity bootstrapping, user management, ban enforcement, and generic row deletion/bulk upsert for game data tables. Trusted server identities gate all `server_*` reducers: the **Owner** (the publisher, registered by `init`) and the **Delegates** the owner registers with `server_register_delegate` (the bootstrap / auth-function token). Admin match tools (`admin_force_finalize`, `admin_void_match`) provide override capabilities for stuck or disputed matches; for tournament bracket matches the staff tools are `resolve_bracket_match` and `rollback_bracket_match` (`results` permission, Phase S8c execution, see below).

The SYSTEM user (`username='SYSTEM'`, id from autoInc, usually 1) is created by `init` and serves as the audit trail identity for bootstrap and server-initiated operations. Owner and delegates are linked to it through `UserIdentity`.

## Table Relationships

```
ServerIdentity (identity: Identity PK)  [PRIVATE -- public: false]
  +-- identity -> SpacetimeDB sender identity (hex)
  +-- kind: ServerIdentityKind (Owner | Delegate)
  +-- label: string
  +-- registeredAt: Timestamp

UserDeletionJob (scheduledId: u64 autoInc PK)  -- scheduled table
  +-- scheduledAt: ScheduleAt
  +-- userId -> User.id (user to cascade-delete)
  +-- audit columns

BanRecord (id: u32 autoInc PK)  [PRIVATE -- public: false]
  +-- banType: BanType (DiscordId)
  +-- providerId: string (the banned Discord snowflake)
  +-- reason: string
  +-- bannedByUserId -> User.id (admin who issued ban)
  +-- audit columns
  Indexes: ban_record_provider_id (btree, providerId)
```

## Reducer Flows

### init (lifecycle hook)
1. Runs on the first publish and every `--delete-data` republish; `ctx.sender` is the publisher
2. If `ServerIdentity` is empty: insert `ctx.sender` as `kind=Owner`, `label='owner'`
3. Create SYSTEM user: `username="SYSTEM"`, role=Admin, id from autoInc (audit actor `SYSTEM_USER_ID=0`)
4. Insert `UserIdentity` linking the owner identity -> SYSTEM user.id
5. Abuse controls (Phase S5 execution, D-B5 / A42), on every init, only when absent: `AbuseConfig` id 1 with the defaults (`seedAbuseConfigDefaults`, SYSTEM actor). Phase S6 execution (A57): no breaker job is seeded any more; the breaker runs inline in `create_lobby`
6. System lobby preset (Phase S6 execution, A33a / CH-S4): one `LobbyPreset` with `isSystemPreset = true`, `creatorUserId = SYSTEM_USER_ID (0)`, name "Tournament default" (`seedSystemLobbyPreset`, helpers/lobby/systemPreset.ts; values in docs/lobby/architecture.md). Inserted when absent; Phase S14.4s execution: a row no Admin has edited (`lastModifiedById` still 0) is brought to the code's current constants, an Admin-edited row is left alone (`refreshSystemLobbyPreset`; the same refresh runs in `create_tournament` without a preset, `server_nuke_test_data` and `server_refresh_system_preset`, below)

### server_register_delegate(identityHex, label) / server_revoke_delegate(identityHex)
1. `requireOwner(ctx)` -- only the Owner row may manage delegates
2. Register: insert `ServerIdentity` (`kind=Delegate`) + `UserIdentity` -> SYSTEM user; rejects duplicates
3. Revoke: delete the delegate's `ServerIdentity` and `UserIdentity` rows; the Owner cannot be revoked. Phase S10e execution (identity audit #5): the identity's `UserPresence` row is deleted too (a live row would otherwise keep the SYSTEM user online, since `client_disconnected` stops at the missing mapping)
4. Phase S10e execution (identity audit #1): identity GC never collects a `ServerIdentity` identity or a SYSTEM mapping (`docs/auth/architecture.md`)

### server_link_provider -- removed in Phase M5a3
No reducer links an identity by its hex any more. The sign-in is `request_link_code` (the guest), `linker_present_code` (the auth function's Linker identity, which no admin or `server_*` reducer accepts) and `confirm_link` (the guest); the merge rules and the linker are in `docs/auth/architecture.md` ("Server Identity", "Phase M5a3 execution").

### server_register_linker(identityHex, label) / server_revoke_linker(identityHex) -- Owner only (Phase M5a3)
Register inserts a `ServerIdentity` row of kind `Linker` and no `UserIdentity` row (an identity already registered or already mapped to a user is refused); revoke deletes it and refuses a delegate. Details: `docs/auth/architecture.md` "Phase M5a3 execution".

### server_set_role(username, roleTag)
1. `requireServer(ctx)` -- validate caller has a ServerIdentity row (Owner or Delegate)
2. Find user by `User.username.find(username)` -- reject if not found
3. Validate roleTag against Role enum variants
4. `User.id.update()` with new role
Phase S10e execution (identity audit #9): the SYSTEM user is rejected after the lookup ("The SYSTEM user cannot be changed."); the server identities' admin rights come from its role.
S11a rulings pass (A163(2)): a change from Moderator or Admin to a role below Moderator then runs `handOverMatchEventsOfFormerStaff` (audit actor SYSTEM); see `docs/calendar/architecture.md` "Phase S11a execution".
Phase S14.5w fix pass execution (review-v L1): after the SYSTEM check, an account pending deletion (`deletedAt` set by an admin deletion or a ban; its `run_user_deletion` job follows in 5 s) is refused with `ROLE_PENDING_DELETION_TEXT` ("This account is pending deletion, so its role cannot be changed.", `helpers/identity/adminProtection.ts`), whatever the role asked, so the job never deletes a freshly promoted Admin. Nothing is written; the job runs as before. It is the server's only path that grants Admin (A233 item 25), so no other path needs the check. Behaviour only: no parameter, table or view changes, and the publish delta of S14.5v keeps its shape.

### server_delete_user(username)
1. `requireServer(ctx)` -- validate caller has a ServerIdentity row (Owner or Delegate)
2. Find user by `User.username.find(username)` -- reject if not found; the SYSTEM user is rejected ("The SYSTEM user cannot be deleted.", Phase S10e execution, identity audit #9)
3. Call `performUserDeletion(ctx, userId, callerId)` -- same cascade as scheduled path

### server_set_guest_creation(enabled) / server_set_guest_lobby_creation(enabled) (Phase S10i execution, DECISIONS.md A109(3))
The server-side twins of `admin_set_guest_creation` / `admin_set_guest_lobby_creation`, for when no Admin can sign in (while `guestCreationEnabled` is off a new browser cannot start a session, Discord sign-in included). Both databases; not gated by `requireTestDatabase`.
1. `requireServer(ctx)` -- Owner or Delegate; any other caller (an Admin or Moderator client included) is rejected with "Forbidden: caller is not a registered server identity."
2. `setGuestCreationEnabled(ctx, enabled, SYSTEM_USER_ID)` / `setGuestLobbyCreationEnabled(ctx, enabled, SYSTEM_USER_ID)` (`helpers/lobby/abuseControls.ts`, shared with the admin reducers): writes the `AbuseConfig` switch with SYSTEM (0) in the audit columns; a false -> true change deletes `AbuseCounter['guest_create']` / `AbuseCounter['guest_lobby_create']`, so the next creation opens a new window. Turning a switch off keeps the counter.
Called through a server-identity connection (the Owner, or a Delegate token from bootstrap). S11a (triage L12): `npm run stdb:guest-switch -- --target test|prod accounts|lobbies on|off` (`scripts/stdb/guest-switch.ts`, the delegate token of the target's env file; `--dry-run` prints the call) wraps both.

### server_set_maintenance(on) (Phase MNT1 execution, user ruling 2026-11-18)
The server-side twin of the Admin's `admin_update_abuse_config({ maintenanceMode })`, so maintenance can be switched without the admin page. Both databases; not gated by `requireTestDatabase`.
1. `requireServer(ctx)` -- Owner or Delegate; any other caller (an Admin client and the Linker included) is rejected with "Forbidden: caller is not a registered server identity."
2. `setMaintenanceMode(ctx, on, SYSTEM_USER_ID)` (`helpers/lobby/abuseControls.ts`): writes `AbuseConfig.maintenanceMode` (row 1, seeded when absent) with SYSTEM (0) in the audit columns. Setting the value the row already holds writes nothing and succeeds.
Effect, identical to the Admin path: nothing happens to open sockets at write time (a module cannot drop a connection). From the next transaction on, `client_connected` refuses new connections of identities that are neither a trusted server identity nor a live Admin, and `ensureNotInMaintenance` refuses the actions of connected non-Admins (see "Maintenance mode" under Abuse controls). Server identities pass both checks, so the script can turn the mode off again and publish, bootstrap and seed run during maintenance.
Called through a server-identity connection: `npm run stdb:maintenance -- --target test|prod on|off|status` (`scripts/stdb/maintenance.ts`, the delegate token of the target's env file; `--dry-run` prints the call). `status` subscribes `view_admin_abuse_config` as the delegate (mapped to the SYSTEM user, an Admin, so the staff view returns the row) and prints the flag.

### server_refresh_system_preset() (Phase S14.4s execution, user ruling 2026-11-18)
`init` runs only on the first publish or a wipe, so a live database keeps an older system lobby preset after a publish that changes its constants. This reducer brings it up to date. Both databases; not gated by `requireTestDatabase`.
1. `requireServer(ctx)` -- Owner or Delegate; any other caller (a user, an Admin client and the Linker included) is rejected with "Forbidden: caller is not a registered server identity."
2. `refreshSystemLobbyPreset(ctx)` (`helpers/lobby/systemPreset.ts`): absent row inserted; a row an Admin edited (`lastModifiedById` is not 0) left as it is; a row equal to the constants left unwritten; otherwise every `SYSTEM_PRESET_VALUES` column written (same id and creation audit, SYSTEM (0) as modifier). The module log line `[PRESET] System lobby preset #<id> ...` names the outcome (inserted, brought to the current constants, edited by an Admin and left, already current). Lobbies that copied older values are not rewritten.
Called through a server-identity connection: `npm run stdb:system-preset -- --target test|prod refresh` (`scripts/stdb/system-preset.ts`, the delegate token of the target's env file; `--dry-run` prints the call). Run it after the publish that carries new constants. Adding the reducer is an additive publish (a new reducer, no table change).

### server_set_mmr(userId, gameModeTag, rating) -- test databases only
1. `requireTestDatabase(ctx)` -- module env `STDB_TARGET` must be `test` ("Not a test database.")
2. `requireServer(ctx)` -- validate caller is in ServerIdentity table
2. Validate gameModeTag against GameMode enum variants
3. Upsert the `MmrRating` row of (userId, gameMode, the active season: the `Season` row with `isActive`, else 0) through `by_user_mode_season` (S11a, triage L5: the season the views and finalization read; it used to match on the mode only and insert an unset season)

### admin_delete_row(tableName, primaryKeyJson)
1. `ensureAdmin(ctx)` -- requires Admin role
2. Switch on `tableName` with table-specific guards:
   - `User`: soft-delete (set `deletedAt`), block if hosting/in active lobby or match step, schedule `UserDeletionJob` for 5s cascade. Phase S10e: the SYSTEM user is rejected ("The SYSTEM user cannot be deleted."). Phase S14.5v (A233 item 26): an Admin is rejected ("An Admin cannot be deleted from the app."), and so is a `UserIdentity` deletion that would delete a guest Admin
   - `UserIdentity`: Phase S10e execution (identity audit #5): the key is the identity hex, parsed with `Identity.fromString` ("Invalid primary key for UserIdentity: expected an identity hex string") and found by PK; the mapping and the identity's `UserPresence` row are deleted; a guest left with no identity goes through `performUserDeletion` (admin actor). Fix pass (review N9): an identity with a `ServerIdentity` row is refused ("A server identity mapping cannot be deleted."), as is any mapping of the SYSTEM user ("A mapping of the SYSTEM user cannot be deleted."), the rows identity GC also keeps. Fix pass (review F5): when the user is not deleted and has no live `UserPresence` row left, each of the user's memberships that is online and not away / abandoned goes through `markMemberOffline` (admin actor): `isOnline = false`, `disconnectedAt` in a live stage under Standard / Deferred, the 15 s `RefereeTransferCheck` as for a disconnect (`client_disconnected` never runs for the deleted identity)
   - `HsrCharacter`, `HsrLightcone`: delete by name PK
   - `HsrCharacterCost`, `HsrLightconeCost`: iter-find by composite key
   - `HsrSynergyCost`: delete by autoInc id
   - `Archetype`: cascade-delete `HsrCharacterArchetype` junction rows first
   - `HsrCharacterArchetype`: delete single junction row by composite key
   - `Lobby`, `MatchSession`, `MatchSessionStep`, `MatchSessionHistory`, `MatchSessionStepHistory`: direct delete. **Changed in Phase S10e execution (identity audit #4):**
     - `Lobby`: `hardDeleteLobby` (the D-19 cascade close_lobby runs: result rows, lineups, chat, account selections, members, bans, password, steps, session, lobby). Fix pass (review F1, the `admin_void_match` guards, D.8.3 / D-56): a tournament-controlled lobby is refused ("This is a tournament lobby: use rollback_bracket_match or the tournament result reducers (results permission)."), and so is a lobby whose `MatchResultRecord` is Validated or has `mmrProcessedAt` ("This lobby's match result is Validated or already processed: use admin_void_match or override_match_result."); nothing is deleted. Other lobbies keep the full cascade
     - `LobbyMember` (key `{"lobbyId","userId"}`): `removeMemberRow` (flags handed over in the A22(5) order, `LobbyMemberAccount` rows deleted, `currentPlayerCount` decremented; an emptied Waiting lobby is hard-deleted). Fix pass (review F4, A68(6)): a seated player row (a team player seat, not a coach, not a spectator) is refused while the lobby is in Drafting, Equipping, Scoring or AwaitingResult ("Players cannot be removed once the draft has started; the match ends by result, concede or forfeit.", the `kick_member` text); coach and spectator rows, and every row in Waiting, still go through `removeMemberRow`
     - `MatchSession` / `MatchSessionStep`: refused while the lobby exists ("Cannot delete a {table} row of lobby #N while the lobby exists. Delete the Lobby row instead."); allowed for orphans
     - `MatchSessionHistory`: key through `parseNumericPk`. Phase S10r execution (A122(2)): its `MatchParticipantHistory`, `MatchSessionStepHistory`, `MatchResultGameHistory` and `MatchLineupHistory` rows go with it (`by_match_history` on each); `MmrHistory` rows stay
   - Identity audit #14: a malformed JSON key is a `SenderError` ("Invalid primary key for {table}: expected JSON"; fix pass, review N3: also valid JSON that is not an object or array, e.g. `null`, `5`, `"x"`); `admin_bulk_upsert` answers unparsable `jsonData` with "jsonData must be a JSON array"
   - Unknown table: `SenderError`

### admin_update_user(userId, displayName, username, roleTag)
Phase S10e execution (identity audit #9): rejects the SYSTEM user ("The SYSTEM user cannot be changed."). Phase S10r execution (A122(1), identity audit #11 closed): field rules and the solo team-name sync, see "Phase S10r execution" below.

### admin_bulk_upsert(tableName, jsonData)
1. `ensureAdmin(ctx)` -- requires Admin role
2. Parse `jsonData` as JSON array
3. `validateKeys(rows, tableName)` -- every row must have exactly expected keys (audit cols excluded)
4. Switch on `tableName`:
   - `HsrCharacter`: validate path/element/role enums, upsert by name PK. If `maxPossible` changes, auto-recompute all account ratings (D-33)
   - `HsrLightcone`: validate path enum, upsert by name PK
   - `HsrCharacterCost`, `HsrLightconeCost`: validate gameMode enum, delete+insert (composite PK)
   - `HsrSynergyCost`: validate gameMode enum, upsert via id.update() on existing or insert new. Phase S10c execution (audit 2026-11-09): each row's `characterA` and `characterB` must be `HsrCharacter` rows, else `'Character <name> not found.'` (the whole payload is rejected); the seed (`scripts/stdb/_seed.ts`) upserts `HsrCharacter` in an earlier call
   - `Archetype`: upsert by name unique index
   - Unknown table: `SenderError`

### admin_update_user(userId, displayName, username, roleTag)
1. `ensureAdmin(ctx)` -- requires Admin role
2. Find user by id -- reject if not found
3. Validate `roleTag` against Role enum variants
   - A216 (suspension-s1 fix pass): when the target is another Admin (not the caller) and `roleTag` differs from their current role, refused with "Only the server can change an Admin's role." (`ADMIN_ROLE_SERVER_ONLY_TEXT`). Every other field of an Admin, and an Admin's own role, stay editable here. Another Admin's role changes only through `server_set_role` (the `manage-user set-role` script, as SYSTEM), which accepts any user but SYSTEM. `mod_promote_to_host` / `mod_demote_from_host` already refuse any target that is not User / TournamentHost, so no other app reducer can change an Admin's role
   - A233 item 25 (Phase S14.5v execution): `roleTag` `Admin` for a user whose role is below Admin is refused with "Only the server can make a user an Admin." (`ADMIN_PROMOTION_SERVER_ONLY_TEXT`); see "Phase S14.5v execution" below
4. If username changing: check uniqueness via `User.username.find()`
5. `User.id.update()` with new display name, username, role
6. Phase S10r execution (A122(1)): before step 3 a user pending deletion is refused and both names go through the rename rules; after step 5 the solo team names are synced. Details in "Phase S10r execution" below
7. S11a rulings pass (A163(2)): a change from Moderator or Admin to a role below Moderator runs `handOverMatchEventsOfFormerStaff` (audit actor the Admin); see `docs/calendar/architecture.md` "Phase S11a execution"

### admin_ban_user(banTypeTag, providerId, reason)
1. `ensureAdmin(ctx)` -- requires Admin role
2. Validate `banTypeTag` is `'DiscordId'`; validate providerId non-empty and <=32 chars; validate reason non-empty and <=500 chars
3. Check for existing ban: `ban_record_provider_id.filter(providerId)` + in-memory banType filter (D-WR-01: multi-column index causes PANIC)
4. Insert `BanRecord` row
5. Find user via `UserPrivate.user_private_discord_id.filter(providerId)`, soft-delete if found (D-08 enforcement point 3)
6. Phase S14.5v execution (A233 item 26): the linked users are found before step 4, and an Admin or SYSTEM among them refuses the ban ("An Admin cannot be banned from the app."); nothing is written. See "Phase S14.5v execution" below

### admin_unban_user(banRecordId)
1. `ensureAdmin(ctx)` -- requires Admin role
2. Find `BanRecord` by id -- reject if not found
3. Hard-delete the `BanRecord` row

### admin_force_finalize(lobbyId, winnerTeamId)
1. `getAuthenticatedUser(ctx)` + `ensureAdminOrOrganizer(ctx, user, lobby)` -- Moderator+ or tournament organizer/assistant
2. Find lobby -- reject if not in `AwaitingResult` stage (D-52)
3. Find `MatchResultRecord` via `lobby_id` index -- reject if not found
4. Reject if `mmrProcessedAt` already set (D-56)
5. Map `winnerTeamId` to `winnerTeamSide` (Blue/Red) via bracket match team slots
6. Update `MatchResultRecord` with winner and `Validated` status
7. Call `runFinalization(ctx, updatedResult, userId)` -- archives, writes stats/MMR, hard-deletes lobby

### admin_void_match(lobbyId)
1. `getAuthenticatedUser(ctx)` + `ensureAdminOrOrganizer(ctx, user, lobby)` -- Moderator+ or tournament organizer/assistant
2. Find lobby -- reject if not in `AwaitingResult` stage (D-53)
3. Find `MatchResultRecord` -- reject if `mmrProcessedAt` set (D-56)
4. Call `hardDeleteLobby(ctx, lobbyId)` -- erases match result and lobby without finalization

### Bracket corrections: resolve_bracket_match / rollback_bracket_match (Phase S8c execution, A24(3), A25, D.8.3)
`admin_set_bracket_winner` was removed (A23). Staff correct a tournament bracket with `resolve_bracket_match(bracketMatchId, winnerTeamId, reason)` (a Ready match is decided for the team, decidedBy Staff; a Decided match with another winner is rolled back, then decided) and `rollback_bracket_match(bracketMatchId, reason)` (a Decided match returns to Ready). Both need the tournament `results` permission (organizer, Moderator+, or an assistant with `canResolveResults`), an InProgress tournament, and refuse while a downstream match is Decided. They go through the single writer (`helpers/tournament/bracketResults.ts`); the parked record / lobby side (D.8.3) is S8d's. Reference: [brackets/architecture.md](../brackets/architecture.md) "Phase S8c execution".

### run_user_deletion(job) -- scheduled
1. Scheduled reducer, fires 5 seconds after `UserDeletionJob` inserted
2. Calls `performUserDeletion(ctx, job.userId, job.createdById)`:
   - Hard-delete active-state rows: UserIdentity, HsrAccountCharacter, HsrAccount, AvailabilitySlot, SavedCalendar, CalendarEventInvite, CalendarEvent
   - Lobby memberships (S8f fix pass 2, A68(6)(7)): removed as a leave, except a player's row in a live stage, which is kept away + abandoned; see [lobby/architecture.md](../lobby/architecture.md) "User deletion"
   - If user has history references: soft-delete (set username='deleted_\<id\>', clear discordId, preserve displayName)
   - If guest with no history references: hard-delete User row

### Abuse controls (reducers/admin/abuse.ts, helpers/lobby/abuseControls.ts; Phase S5 execution, DECISIONS.md A42, A43)
Tables: `AbuseConfig` (private singleton id 1, tunables + `maintenanceMode` + `guestLobbyCreationEnabled`), `UserRateState` (private, one row per user: chat and lobby-create windows), `AdminAlert` (**public**, counts only, no user ids, audit columns always SYSTEM), `AbuseCounter` (private, Phase S6 execution / A57: `key: string` PK, `windowStart`, `count: u32`, audit columns always SYSTEM; one row `'guest_lobby_create'`).
Defaults (D-B5): cursor 50 ms, chat 700 ms / 30 per minute, lineup 250 ms (no decided value; applied by `arrange_lineup` in S7), 10 lobby creates per hour, 10 presets, 5 cost sets, maintenance off, guest creation on, breaker 50 guest creations in 10 minutes (A58; was 20).
- **Maintenance mode (S11a rulings pass, A163(3), triage L9).** While `maintenanceMode` is on:
  - `client_connected` admits server identities and identities of a live Admin user; every other identity is refused as before (`docs/auth/architecture.md`).
  - A non-Admin who is still connected is refused on every state-changing reducer with `The site is in maintenance. Please try again later.` (`MAINTENANCE_TEXT`). The check is `ensureNotInMaintenance(ctx, user)` (`helpers/identity/ensurePermissions.ts`, one primary-key read of `AbuseConfig` row 1). It runs inside `getAuthenticatedUser`, so every reducer that resolves its caller through it, or through `ensureAdmin` / `ensureModerator` / `ensureTournamentHost` / `ensureVerifiedUser` / `ensureTournamentPermission`, is covered. The client reducers that resolve the caller themselves call it too: `login_as_guest` (`auth.ts`) and the four profile reducers through `resolveUser` (`profile.ts`: `delete_my_account`, `update_display_name`, `update_username`, `update_avatar`). `broadcast_cursor` drops a non-Admin's call silently (the A98 rule of the cursor stream).
  - Not checked, and kept running: the server-identity reducers (`requireServer` / `requireOwner`, `seed_identity_gc_job`, `seed_lobby_gc_job`; the server identities also map to the SYSTEM user, an Admin), the five scheduled reducers, `init` and `client_disconnected`.
  - An Admin connects and acts as usual, and turns the mode off with `admin_update_abuse_config({ maintenanceMode: false })`. Phase MNT1 execution: a server identity switches it with `server_set_maintenance(on)` (`npm run stdb:maintenance`, above).
  - Turning it on drops no socket: a connected client stays connected and is refused on its next action (a non-Admin) or at its next connect.
- `admin_update_abuse_config(...every column optional)`: `ensureAdmin`; omitted fields keep their value; at least one field required; `cursorMinIntervalMs`, `chatMinIntervalMs`, `lineupMinIntervalMs`, `guestLobbyBurstWindowMinutes` must be > 0 (a 0 would switch the guard off); `updateWithAudit` with the admin's id. Readers pick the change up on their next call.
- `admin_set_guest_lobby_creation(enabled)`: `ensureAdmin`; flips `guestLobbyCreationEnabled` (the admin-panel button; also re-enables after a breaker trip). Phase S10e execution (identity audit #6): a false -> true change (here or through `admin_update_abuse_config`) deletes `AbuseCounter['guest_lobby_create']` (`resetGuestLobbyCounter`), so the next guest creation opens a new window instead of re-tripping the breaker on the old count.
- Phase S10e execution (lobby audit #6): `UserRateState` gains `membershipWindowStart` / `membershipCount` (the per-user membership-change window, 20 changes per 10 s; joins, returns and seat moves; a leave is not counted since the fix pass, review N8; `docs/lobby/architecture.md`).
- Phase S10f execution (results audit #7): `UserRateState` gains `resultEntryWindowStart` / `resultEntryCount` (the per-user result-entry window, 30 writes per 10 s, `consumeResultEntryAllowance`; `record_group_scores`, `set_score_adjustment`, `confirm_game`; `docs/match-results/architecture.md`). Full column list: `userId` PK, `chatWindowStart`, `chatCount`, `lobbyWindowStart`, `lobbyCreates`, `membershipWindowStart`, `membershipCount`, `resultEntryWindowStart`, `resultEntryCount`, then the audit columns.
- Phase S10g execution (tournament audit #13): `UserRateState` gains `tournamentWindowStart` / `tournamentCount` after `resultEntryCount` (the per-user tournament-entry window, 10 writes per 60 s, `consumeTournamentAllowance`; `register_for_tournament`, `set_anonymous_alias`, `rename_tournament_team`, `lock_tournament_accounts`; withdrawal never counted; `docs/tournament/architecture.md`).
- `admin_acknowledge_alert(alertId)`: `ensureAdmin`; "Alert N not found." when absent; no-op when already acknowledged; sets `isAcknowledged=true`, `acknowledgedAt=now` with **SYSTEM** audit columns (public row, no user ids); the admin's id goes only to the module log.
- Inline circuit breaker (Phase S6 execution, A57 / A58; replaces the S5 scheduled breaker, which is deleted): `recordGuestLobbyCreation(ctx)` (helpers/lobby/abuseControls.ts) runs inside `create_lobby` for a **guest** caller after the kill-switch check passed. It bumps the fixed window `AbuseCounter['guest_lobby_create']` (a new window, count 1, opens when the stored one is `guestLobbyBurstWindowMinutes` old). When the new count exceeds `guestLobbyBurstThreshold` while the switch is on, the creation still succeeds, `guestLobbyCreationEnabled=false` (SYSTEM actor) and one `AdminAlert { kind: 'guest_lobby_burst', windowStartAt: counter.windowStart, windowEndAt: now, count, threshold, isAcknowledged: false }` is inserted, all in the same transaction. Later guest creations are rejected by the kill switch, so a trip writes one alert. Counts creations, not surviving lobbies; a rejected creation rolls its bump back. Cost: one PK read + one write per guest creation, nothing when idle.
- Guest creation breaker (Phase S10h execution, A95(2)), the same model for `login_as_guest`: three `AbuseConfig` columns before the audit columns (mid-table, no column defaults, so the change is not an additive migration: the deployed databases need the S11 clear-publish), `guestCreationEnabled` (default true), `guestCreationBurstThreshold` (default 100) and `guestCreationBurstWindowMinutes` (default 10; must be > 0 in `admin_update_abuse_config`). `recordGuestCreation(ctx)` runs only when `login_as_guest` is about to create a **new** guest user (an identity already mapped to a user returns before it, so returning guests are never counted or blocked): rejected with "New guest accounts are temporarily disabled. Please try again later." while the switch is off; otherwise it bumps `AbuseCounter['guest_create']` (the shared fixed-window helper `bumpWindowCounter`, also used by the lobby breaker now), and the creation that pushes the count past the threshold still succeeds, turns the switch off (SYSTEM actor) and writes one `AdminAlert { kind: 'guest_create_burst', ... }` (`writeBurstAlert`, shared). Like the lobby breaker it pauses: new guests are refused until an admin re-enables the switch with `admin_set_guest_creation(true)` (new reducer, `ensureAdmin`) or `admin_update_abuse_config({ guestCreationEnabled: true })`; a false -> true change deletes `AbuseCounter['guest_create']` (`resetGuestCreationCounter`). `view_admin_abuse_config` carries the three columns.
- Phase S10i execution (DECISIONS.md A109): the default `guestCreationBurstThreshold` is **300** (was 100), in `ABUSE_CONFIG_DEFAULTS`, the one source of both the row `seedAbuseConfigDefaults` writes (init and the lazy seed of the write paths) and the read-path fallback `readAbuseConfig`; the window stays 10 minutes. A database whose `AbuseConfig` row already exists keeps its stored value until `admin_update_abuse_config` changes it. Re-enabling stays a deliberate action (A109(1)); besides the admin reducers, a server identity can flip either switch with `server_set_guest_creation` / `server_set_guest_lobby_creation` (above). The admin reducers now write through the same helpers (`setGuestCreationEnabled` / `setGuestLobbyCreationEnabled`), behaviour unchanged.
- Cleanup: `performUserDeletion` deletes the user's `UserRateState` row; `server_nuke_test_data` clears `UserRateState`, `AbuseCounter` and `AdminAlert` and keeps `AbuseConfig`.
- Not here: the GitHub Actions notifier that reads `AdminAlert` (S13 companion). `view_admin_abuse_config` landed in Phase S9b execution (below).

### Game close and closed-game edits (Phase S7b execution, DECISIONS.md A60(4)(7))
Two admin-side tools of the game package; the full reference is `docs/match-results/architecture.md` "Game package".
- **Staff close** `close_game(lobbyId, winnerOverride?, winnerOverrideReason?)`: lobby referee, Moderator+, or tournament organizer / assistant with `canResolveResults` (`resultAuthority`) closes the current game at any time, with or without the captains' ready flags; since DECISIONS.md A63 `close_game` is also the captains' submit once both flags are set, but only the staff set may pass `winnerOverride` to decide a level-4 tie (A39 seating rule at the close).
- **Admin edit of a closed game**: role Admin exactly (`isAdminRole`; Moderators are rejected with "This game is closed.") may call `record_group_scores`, `set_score_adjustment`, `set_eidolon`, `equip_lightcone`, `arrange_lineup` on the current game while the record is Pending or Submitted; no stage check, no throttle, confirmations untouched, then `recomputeSeriesAfterAdminEdit` (tie or undone series → reject; Submitted winner follows the tally). _Phase S10b execution (DECISIONS.md A78): `equip_lightcone` and `unequip_lightcone` take `teamSide` on this path too._

## Phase 15 -- Backend pre-work

<!-- Phase 15 D-05a: positioning columns on hsr_character (Spine columns of D-05 dropped by A17, S3) -->

### HsrCharacter positioning columns (D-05a)

Three columns on `hsr_character` support card positioning (image_url rendering):

| Column | Type | Semantics |
|--------|------|-----------|
| `posX` | `i32` | Card positioning X offset (required, default `0`) |
| `posY` | `i32` | Card positioning Y offset (required, default `0`) |
| `width` | `i32` | Card positioning width (required, default `0`) |

Phase 15 (D-05) also added three Spine columns (`skelUrl`, `atlasUrl`, `atlasImgUrls`); DECISIONS.md A17 dropped them in S3 (static images only), so they are absent from the table, the bindings and `admin_bulk_upsert`'s expected keys. `HsrLightcone` already had `posX`/`posY`/`width`; no schema change there; router partial-update fix applies.

### admin_bulk_upsert -- partial-update wire convention (D-08, D-10, D-12)

<!-- Phase 15 D-08: null-preserve semantics on existing rows -->

The router reducer `admin_bulk_upsert` reworked for **true partial updates** across all 5 game-data cases (`HsrCharacter`, `HsrLightcone`, `HsrCharacterCost`, `HsrLightconeCost`, `HsrSynergyCost`). Wire convention:

- Every `EXPECTED_KEYS` entry must appear in the incoming JSON row (strict `validateKeys` contract -- preserved).
- **`null` on an EXISTING row** = "preserve this field" (do not overwrite).
- **`null` on an INSERT row** = "apply schema default" (required columns) OR "stay null" (optional columns).
- **Non-null value** = "set to this value".

Implementation: `mergeForUpdate<T>()` (in `admin.ts`) returns a new row with existing values preserved where incoming is `null` or `undefined`, and asserts every expected key is present (validateKeys defensive guard). `validateEnumIfPresent()` (in `admin.ts`) skips enum validation for null-valued fields on update (preserve-existing path). The insert branch retains its default-injection logic (per D-12) so schema-required fields still get sensible defaults on new rows.

**Before (pre-Plan-03 bug):** the router built full rows with aggressive default injection (`r.imageUrl || ''`) and spread them over existing rows, silently zeroing every unsent field. The reworked router only merges keys whose value is non-null/non-undefined on the update branch.

### Cost-set PK tuple match fix (D-09)

<!-- Phase 15 D-09: full composite tuple on existence check -->

For the three cost tables, the existence check now matches on the full composite tuple including `costSetId`:

- `HsrCharacterCost`: `(characterName, gameMode.tag, costSetId)` -- see `admin.ts` HsrCharacterCost case
- `HsrLightconeCost`: `(lightconeName, gameMode.tag, costSetId)` -- see `admin.ts` HsrLightconeCost case
- `HsrSynergyCost`: `(sourceName, targetName, gameMode.tag, costSetId)` -- see `admin.ts` HsrSynergyCost case

Previous behavior matched on `(characterName, gameMode)` only, silently overwriting non-default cost sets (e.g. `costSetId=5`) when the default set (`costSetId=0`) was upserted. The fix preserves the `costSetId=0` default-set sentinel (v0.5 convention) while allowing an arbitrary number of custom cost sets per `(name, mode)` pair to coexist.

`HsrCharacterCost` / `HsrLightconeCost` use a delete+insert pattern (no direct composite-PK update accessor in the generated bindings) -- audit columns cascade via `auditUpdate`. `HsrSynergyCost` uses `id.update()` because its PK is auto-inc `id`.

### Regression coverage (D-21)

- `test/backend/reducers/admin/partial-update.test.ts` -- asserts unsent null fields on `HsrCharacter` / `HsrLightcone` partial updates preserve originally-seeded values.
- `test/backend/reducers/admin/cost-set-pk.test.ts` -- asserts distinct `costSetId` rows coexist for all three cost tables; specific regression for the "default-set-overwrites-custom-set" live bug.
- `test/backend/seed/round-trip.test.ts` -- D-21a clean-DB reseed round-trip; asserts positioning columns populate on `hsr_character` and all three cost tables contain all 3 game modes.

## Phase S8d execution (ACCESS-SECURITY-OPS §D.8.3, DECISIONS.md A24)

`admin_force_finalize` and `admin_void_match` reject tournament-controlled lobbies before any other check, pointing
at `resolve_bracket_match` / `validate_match_result` (force-finalize) and `rollback_bracket_match` (void), all
`results`. Standalone lobbies keep their behaviour; the force-finalize `winnerTeamId` is 1 = Blue, 2 = Red. Both read
the lobby's one record (`findLobbyResult`, A54). `process_tournament_mmr` is deleted (tournament MMR runs in the
finalize job). New staff reducer: `validate_match_result` (see [../match-results/architecture.md](../match-results/architecture.md)).
New Moderator+ reducer: `admin_restart_tournament_finalize(tournamentId)` re-inserts a stopped finalize job (a tick
that threw); rules in [../tournament/architecture.md](../tournament/architecture.md).


## Phase S8e execution (DECISIONS.md A67(3)(4))

- **override_match_result on a tournament record** (rule as implemented). Preconditions as in S8d (tournament
  InProgress; record Submitted, Disputed or Validated; its lobby present). A Decided bracket match is first reverted by
  `rollbackBracketResult(…, voidDeciding = false, redecide = false)` (every Validated game record and its lobby stay;
  refused while a downstream match is Decided: "<key> is decided; roll that back first."). Then the record is updated as
  before (Validated(winner): status, `winnerTeamSide`, `matchEndReason = Completed`, `settledAt`; Rejected: lobby voided,
  status kept Rejected) and `recordGameSettled(ctx, record, 'Staff', actor)` recomputes the derived tally and re-runs
  the decide check: a Ready match is decided (decidedBy Staff) when a side reaches ceil(bestOf / 2); otherwise only
  the tally changes (TD-13/14: override = revert + re-apply through the single writer). Standalone records unchanged. The Ranked screenshot
  check names "the game" (one game per record).
- **Phase S10g execution** (tournament audit #4, #5): the revert above runs only for a decision the tally can re-derive.
  A match decided by DQ, or by staff for a team the derived tally does not give (`resolve_bracket_match`), is refused:
  "This match was decided by staff or a disqualification; roll the match back first (rollback_bracket_match)." A group
  match is refused once the elimination bracket exists ("Group results are locked: the elimination bracket already
  exists."). Details: [../brackets/architecture.md](../brackets/architecture.md) "Phase S10g execution".
- **admin_delete_row(MatchSessionStepHistory)**: the key is the JSON pair `[matchHistoryId, sequence]` (A67(3)).
- **Admin edits of a closed game (A60(7))**: the edit reducers take no game number; the record's one game is edited
  while the record is Pending or Submitted ([../match-results/architecture.md](../match-results/architecture.md)).

## Phase S9b execution (DECISIONS.md A37, A40, A43, A44, A48)

Staff views for the admin panel (`views/adminViews.ts`; PAGE-MAP D6 and adminpanel "after S9"). Each is per-sender and
returns `[]` unless the caller's role is Moderator or above (`staffCaller` in `helpers/identity/viewAnonymity.ts`); staff
are never an anonymous context, so ids and names are real. Each listing reads its whole table with `.iter()` only after
the role check (A37 exemption for admin views: small tables, tab-gated), so a non-staff caller gets `[]` without touching
the table; the panel subscribes each view while its tab is open. No `.iter()` in any view a non-staff client can subscribe.

| View | Row | Index |
|---|---|---|
| `view_admin_user_identities` | identity (PK), userId, lastSeenAt (UserIdentity has no kind column; the Owner and Delegate server identities appear under the SYSTEM user's id) | full read |
| `view_admin_ban_records` | id (PK), loginMethod, providerId, reason, bannedByUserId, bannedByLabel, createdDate | full read |
| `view_admin_deleted_users` | id (PK), displayName, isGuest, deletedAt | full read |
| `view_admin_presence` | identity (PK), userId, isOnline, lastLoginAt, lastSeenAt (A48: replaces `User.isOnline` / `lastLoginAt`; "online" = any live row of the user) | full read |
| `view_admin_lobby_bans` | lobbyId, bannedUserId, bannedJoinSeq, bannedUserLabel, bannedByUserId, bannedByLabel, createdDate (the In-Cell `lobby_ban` grid lifts a ban with `unban_member(lobbyId, bannedJoinSeq)`, A74(2)) | full read |
| `view_admin_abuse_config` | the `AbuseConfig` singleton (PK `id`), every column but the audit ones, incl. `guestLobbyCreationEnabled` (A42 kill switch) and `maintenanceMode`; Moderator+ reads, only an Admin writes | `AbuseConfig.id` |
| `view_admin_user_private` (identityViews, re-checked) | userId (PK), loginMethod, providerId, providerUsername; no audit columns | full read |
| `view_admin_stuck_games` (matchResultViews, S9a) | unchanged | — |

Not built: `view_admin_lobbies`, `view_admin_match_results`, `view_admin_match_history` (ACCESS-SECURITY-OPS Appendix B
lists them as trimmable; PAGE-MAP's adminpanel section, authoritative by A44(1), does not use them). The Users tab's
public `User` subscription is the only `User` subscription in the app (PAGE-MAP D2). **Superseded by Phase S11a
execution (A77):** `User` is private; the Users tab reads `view_admin_users`.

## Phase S10r execution (DECISIONS.md A122)

- **`admin_update_user` (A122(1), L1).** After the SYSTEM guard: a user with `deletedAt` set (pending deletion after an admin deletion or a ban) is refused ("User #N is pending deletion."). `displayName` and `username` go through the rules of the player's own rename (`checkDisplayName` / `checkUsername`, `helpers/identity/usernames.ts`, now also used by `update_display_name` / `update_username`): trimmed, not empty, at most 32 characters ("Display name cannot be empty", "Display name must be 32 characters or fewer", "Username cannot be empty", "Username must be 32 characters or fewer"); the trimmed values are stored and the uniqueness check reads the trimmed username. After the update, `syncSoloTeamNames` (`helpers/tournament/tournamentHelpers.ts`, the loop `update_display_name` ran inline, moved there) renames the user's solo team in every active, solo, non-anonymous tournament through `soloTeamName`; audit actor = the admin. _Superseded in part in Phase S14.5s execution (DECISIONS.md A226 item 2): a changed username follows the new shared rule (`checkNewUsername`, `@shared/identity`; the user's current name passes unchanged); see docs/auth/architecture.md "Phase S14.5s execution"._
- **`admin_delete_row('MatchSessionHistory')` (A122(2), L4).** Deletes the row's `MatchParticipantHistory`, `MatchSessionStepHistory`, `MatchResultGameHistory` and `MatchLineupHistory` rows (`by_match_history` btree on each) before the history row. `MmrHistory` rows (a user's rating trail, keyed by user) are kept.

## Phase S10w execution (DECISIONS.md A142)

- **Cost rows of a set with a live game.** The three cost tables (`HsrCharacterCost`, `HsrLightconeCost`, `HsrSynergyCost`) are guarded by `ensureNoLiveGameOnCostSet(ctx, costSetId)` (`helpers/draft/costSetGuards.ts`), the A107(4) test of `publish_cost_set` (`liveLobbiesOnCostSet`: a lobby on the set in Drafting, Equipping or Scoring; Waiting and AwaitingResult do not count), applied to the default set 0 too. Refusal: "Cannot change a cost row of cost set N while M lobby using it is / lobbies using it are in Drafting, Equipping or Scoring."
  - `admin_bulk_upsert`: per row, after the key, enum and (synergy) name / duplicate-pair checks, an existing row is merged as before (`mergeForUpdate`, null keeps a field) and then compared with the stored row on its value fields at f32 precision (`sameF32Fields`: `e0..e6`, `s1..s5`, `costModifier`; the columns are f32, so an incoming JSON number is compared as `Math.fround` of it). An identical row is skipped: no write, no refusal, audit columns (`lastModifiedById` / `lastModifiedDate`) kept. A row that would change a value, and every insert (after its enum check), calls the guard. A reducer is one transaction, so a call is all or nothing: one refused row rolls back every row of that call.
  - **The seed (fix pass, review F2).** `scripts/stdb/_seed.ts` sends one `admin_bulk_upsert` call per table, in the order `HsrCharacter`, `HsrLightcone`, `HsrCharacterCost`, `HsrLightconeCost`, `HsrSynergyCost`, `Archetype`, then the archetype assignments and the rest of the bootstrap; each call is its own transaction and the script stops at the first refusal. With games live on set 0: a re-seed with identical prices passes every call (the three cost calls write nothing; the script still logs "N rows upserted"). A re-seed that changes a price commits the calls before the cost call that carries the change (the reference tables `HsrCharacter` / `HsrLightcone`, unguarded, and any cost table with no change), is refused at that cost call as a whole, and stops there: the later tables and steps are not reached. Re-running the seed once no game on set 0 is live completes it: the upserts are idempotent (identical rows are skipped, changed rows written, archetypes only sent when new).
  - **`costSetId` (fix pass, review F1).** In the three cost cases of `admin_bulk_upsert`, and in the `HsrCharacterCost` / `HsrLightconeCost` keys of `admin_delete_row`, `costSetId` must be `null` (the default set 0) or a whole number from 0 to 4294967295 (`parseCostSetId`); anything else (`"0"`, `0.4`, `false`, `[0]`, `4294967296`, `-1`) is refused before any lookup or guard: "Invalid costSetId for <table>: must be a whole number from 0 to 4294967295." Before the fix such a value matched no stored row and no live lobby, then serialized into a real set (a new row in a live set, or a duplicate synergy pair). A `null` key in `admin_delete_row` now means set 0 (before: "Row not found"). JSON has no NaN, so it cannot reach the reducer.
  - `admin_delete_row`: the found `HsrCharacterCost` / `HsrLightconeCost` / `HsrSynergyCost` row's set is checked before the delete.
  - Other behaviour of the upsert is unchanged: the cost cases run no recomputation (the rating recomputation of D-33 belongs to the `HsrCharacter` case, and no completeness check runs after an upsert), the reducer returns nothing and these cases log nothing. The only difference for an identical row outside a live game is that it is no longer rewritten (before S10w its audit columns were bumped and a character / light-cone row was deleted and re-inserted).
  - Details in [../cost-sets/architecture.md](../cost-sets/architecture.md).
- **Roster rows.** The generic editor has no `HsrAccount` / `HsrAccountCharacter` case (`admin_delete_row` and `admin_bulk_upsert` answer "Unknown table" / "Bulk upsert not supported"); the Admin roster reducers refuse a selected account ([../roster/architecture.md](../roster/architecture.md) "Phase S10w execution"). `admin_bulk_upsert('HsrCharacter')` may still recompute every `accountRating` (D-33), which changes no character or cost.

## Phase S11a execution (DECISIONS.md A77)

- **Users tab.** `User` is private; the tab subscribes `view_admin_users` (Moderator+, `views/identityViews.ts`): every
  `User` row with the columns the tab read from the public table (id, username, displayName, isGuest, role,
  hasDiscordLinked derived from `loginMethod`, avatarCharacterName, displayedAchievementId?, deletedAt?, the audit
  columns). The provider link stays in `view_admin_user_private` (same row shape; read from `User` now). Row, size and
  exposure details: [../views/architecture.md](../views/architecture.md) "Phase S11a execution".
- **`admin_ban_user`** (`reducers/admin/banAdmin.ts`) finds the linked user through `User.provider_id` (same login method)
  instead of `UserPrivate.provider_id`; the soft-delete and the 5 s job are unchanged.
- **`admin_update_user`** also rewrites the user's `Leaderboard` card (`syncLeaderboardCard`, after
  `syncSoloTeamNames`), since the public leaderboard carries the display name (A77(1); [../mmr/architecture.md](../mmr/architecture.md)).
- `server_nuke_test_data` has no `UserPrivate` block left; the SYSTEM-preserving blocks are `UserPresence`,
  `UserIdentity`, `User`.

## Phase suspension-s1 execution (DECISIONS.md A195, A213(3), A214)

New file `reducers/admin/suspensionAdmin.ts` ([suspension architecture](../suspension/architecture.md), [contract](../suspension/contract.md)):

- `admin_suspend_user(userId: u32, reason: string)`: `ensureAdmin`; the target by id; `suspendUser` (`helpers/identity/suspensionActions.ts`) with `fromApp: true`, which refuses an Admin target ("An Admin cannot be suspended from the app."; user ruling 2026-11-17). Reason optional, 0 to 500 characters, never shown to the person.
- `admin_lift_suspension(userId: u32)`: `ensureAdmin`; deletes the row of any suspended user, an Admin's included.
- A suspended Admin is refused on every Admin tool ("Your account is suspended."), during maintenance too. The server twins (`server_suspend_user`, `server_lift_suspension`) are in the [auth architecture](../auth/architecture.md).

## Phase S14.4p execution (user ruling 2026-11-17)

The partnered Discord servers on the landing page come from a small public table an Admin edits without a redeploy. Behaviour: [contract](contract.md#acceptance-scenarios-phase-s144p-execution); the page side: [pages.md, Landing](../frontend/pages.md).

```
PartnerServer (id: u32 autoInc PK)  [PUBLIC -- public: true]   tables/admin/partnerServer.ts
  +-- name: string          1..50 characters, trimmed; shown on the tile (never Discord's name)
  +-- inviteCode: string    UNIQUE; the bare Discord invite code, [A-Za-z0-9-]{2,32}; never a URL
  +-- description: string   0..80 characters, trimmed; the tile's one line (may be empty)
  +-- position: u32         tile order (then id)
  NO audit columns
```

- **No audit columns**: a deliberate exception to the audit-columns policy, by the user's explicit ruling ("we dont need audit columns there"). No actor or date is recorded for an edit.
- **`description`** is not in the user's ruling (which named the invite link and the server name); it was added by the orchestrator's brief so the tile keeps its one-line text from the table. Flagged for the user.
- **Size**: at most 12 rows (`PARTNER_SERVER_LIMIT`), so the landing page subscribes the whole table (a few hundred bytes); `docs/frontend/subscriptions.md`.
- **Reducers** (`reducers/admin/partnerServers.ts`, one rule set in `helpers/admin/partnerServers.ts`):
  - `admin_add_partner_server(name, invite, description, position)`, `admin_update_partner_server(id, name, invite, description, position)`, `admin_remove_partner_server(id)`: `ensureAdmin` (a suspended Admin is refused, "Your account is suspended."; a Linker has no user, "Unauthorized: No user linked to this identity.").
  - `server_add_partner_server`, `server_update_partner_server`, `server_remove_partner_server`, same arguments: `requireServer` (Owner or Delegate; now exported from `reducers/identity/server.ts`), used by `npm run stdb:manage-partners`.
  - `invite` takes a bare code or exactly `https://discord.gg/<code>` / `https://discord.com/invite/<code>`, surrounding spaces trimmed; the code is stored. Anything else is refused, so no other address can be stored. Update replaces every column of the row (the script fills an omitted description or position from the current row).
  - Check order on add: name, description, invite, duplicate code, limit. On update: the id first, then the same checks (a row may keep its own code; an update is never refused by the limit).
- **Refusal texts** (constants in `helpers/admin/partnerServers.ts`):

| Case | Text |
|---|---|
| name empty or over 50 after trimming | `Partner server name must be 1 to 50 characters.` |
| description over 80 after trimming | `Partner server description must be at most 80 characters.` |
| invite not a code or one of the two link forms | `Invite must be a Discord invite code (letters, digits and hyphens, 2 to 32 characters) or a link of the form https://discord.gg/<code> or https://discord.com/invite/<code>.` |
| code already listed | `A partner server with this invite is already listed.` |
| a 13th row | `At most 12 partner servers can be listed.` |
| unknown id (update, remove) | `Partner server not found.` |

- **`server_nuke_test_data` keeps the table**: it is site content an Admin keeps, like the config rows the nuke preserves (`AbuseConfig`, `EloConfigTable`, `AccountRatingConfig`), not test state.
- Tests: `spacetimedb/src/__tests__/admin/partner-servers.test.ts`.

## Phase S14.5v execution (DECISIONS.md A233 items 25, 26)

What only the server may do to an Admin, alongside A215 (suspension) and A216 (an Admin's role). No reducer changes its
parameters; the new refusals are behaviour only. Texts and the predicate live in the new
`helpers/identity/adminProtection.ts` (`isProtectedAdmin`: the Admin role, or the username `SYSTEM`).

| Path | Rule | Text |
|---|---|---|
| `admin_update_user` | `roleTag` `Admin` for a user whose role is below Admin is refused, for every caller (an Admin who stepped down included); an Admin's own row may keep `Admin`; Moderator and lower stay settable for non-Admins (A233 item 25). The A216 rule is unchanged | "Only the server can make a user an Admin." (`ADMIN_PROMOTION_SERVER_ONLY_TEXT`, `reducers/admin/admin.ts`) |
| `admin_ban_user` | refused when a user linked to the provider id (same login method) is an Admin or SYSTEM, before anything is written; an unlinked provider id and a non-Admin's are banned as before | "An Admin cannot be banned from the app." (`ADMIN_BAN_FROM_APP_TEXT`) |
| `admin_delete_row('User')` | after the SYSTEM check ("The SYSTEM user cannot be deleted.", kept), an Admin is refused | "An Admin cannot be deleted from the app." (`ADMIN_DELETE_FROM_APP_TEXT`) |
| `admin_delete_row('UserIdentity')` | refused when it would delete the user (a guest's last identity) and that user is an Admin (only the server can make a guest one); a mapping that leaves the user an identity is deleted as before | same |
| `delete_my_account` | refused for an Admin's own account; this also stops a server identity (mapped to SYSTEM) from deleting SYSTEM through it | same |

Server paths kept: `server_set_role` (`manage-user set-role`) promotes to and demotes from Admin; `server_delete_user`
(`manage-user delete`) deletes an Admin. There is no server ban reducer, so an Admin cannot be banned at all now: the
server demotes first (`set-role`), then an Admin bans from the app, or the server deletes the account. Not changed:
`mod_promote_to_host` (sets TournamentHost, only from User: no route to Admin); the guest-only deletion paths of the
identity GC (`admin_gc_identities`, `run_identity_gc`) and of the guest merge on sign-in (`providerLink.ts`), since a
guest becomes an Admin only through the server. Tests: `spacetimedb/src/__tests__/admin/admin-role-guard.test.ts`
(A233 item 25 block), `spacetimedb/src/__tests__/admin/admin-ban-delete-guard.test.ts`.

## Phase History

| Decision | Source | Date |
|----------|--------|------|
| Server registration is first-come-first-served; SYSTEM user id=1 created on bootstrap (replaced in M2) | Phase 01 execution | 2026-02-01 |
| User deletion is always async (5s delay via UserDeletionJob) to avoid blocking transaction | Phase 01 execution | 2026-02-01 |
| admin_bulk_upsert validates field keys per table (EXPECTED_KEYS map) and rejects unknown fields | Phase 02 execution | 2026-02-10 |
| admin_delete_row guards User deletion: blocks if hosting/in active lobby or match | Phase 02 execution | 2026-02-10 |
| admin_force_finalize, admin_void_match, admin_set_bracket_winner added (D-52, D-53, D-54) | Phase 09 execution | 2026-03-28 |
| BanRecord table added [PRIVATE]; ban enforcement at three points (link, reconnect, ban-time) (D-08) | Phase 12 execution | 2026-04-05 |
| Multi-column index on BanRecord causes PANIC in SpacetimeDB TS SDK; use single-column index + in-memory filter (D-WR-01) | Phase 12 execution | 2026-04-05 |
| HsrCharacter bulk upsert auto-triggers account rating recalc if maxPossible changes (D-33) | Phase 11 execution | 2026-04-01 |
| Normalized to standard template | Phase 13 normalization | 2026-04-09 |
| hsr_character: added 6 columns (skelUrl, atlasUrl, atlasImgUrls, posX, posY, width) for Spine + card positioning (D-05, D-05a) | Phase 15 execution | 2026-04-13 |
| hsr_character: Spine columns (skelUrl, atlasUrl, atlasImgUrls) dropped; posX, posY, width remain; character template and its README cleaned | A17 / T-SPINE | 2026-11-12 |
| admin_bulk_upsert: null-preserve partial-update wire convention across 5 cases; mergeForUpdate + validateEnumIfPresent helpers (D-08, D-10, D-12) | Phase 15 execution | 2026-04-13 |
| Cost-table existence checks match on full composite tuple including costSetId; fixes silent default-set overwrite (D-09) | Phase 15 execution | 2026-04-13 |
| `init` registers the Owner + SYSTEM user; owner-only `server_register_delegate` / `server_revoke_delegate`; `server_set_*` test utilities and `server_nuke_test_data` gated by `requireTestDatabase` | Phase M2 execution | 2026-11-06 |
| Abuse controls: `init` seeds `AbuseConfig` + `AbuseBreakerJob`; `admin_update_abuse_config`, `admin_set_guest_lobby_creation`, `admin_acknowledge_alert`; scheduled `run_abuse_breaker` (5 min) trips the guest kill switch and writes one `AdminAlert`; `performUserDeletion` / `server_nuke_test_data` clean the new tables | Phase S5 execution (DECISIONS.md A42, A43) | 2026-11-06 |
| Breaker inline in `create_lobby` on the private `AbuseCounter` fixed window (default 50 in 10 minutes); the S5 scheduled breaker reducer, its job table and its `init` seed deleted; `init` seeds the system lobby preset; `server_nuke_test_data` clears `AbuseCounter` and re-seeds the system preset | Phase S6 execution (DECISIONS.md A57, A58, A33a) | 2026-11-06 |
| Staff close (`close_game`) and Admin edits of a closed game (role Admin, record Pending or Submitted, current game) as admin tools; cross-reference to match-results "Game package" | Phase S7b execution (DECISIONS.md A60) | 2026-11-07 |
| Staff close restated for A63: `close_game` is the submit (captains once both are ready, staff at any time); only staff decide a tie | Phase S7b follow-up (DECISIONS.md A63) | 2026-11-07 |
| `admin_set_bracket_winner` removed; `resolve_bracket_match` / `rollback_bracket_match` (`results`) are the staff bracket tools | Phase S8c execution (DECISIONS.md A23, A24(3), A25) | 2026-11-07 |
| `admin_force_finalize` / `admin_void_match` reject tournament lobbies with a pointer; `process_tournament_mmr` deleted; `validate_match_result` added (D.8.3, A24) | Phase S8d execution | 2026-11-07 |
| `override_match_result` on a tournament record: Decided match rejected ("roll back first"), then `recordGameSettled` recomputes the derived tally (decidedBy Staff); `admin_delete_row` step-history key `[matchHistoryId, sequence]` (A67(3)(4)) | Phase S8e execution | 2026-11-08 |
| Six Moderator+ admin views (`view_admin_user_identities`, `_ban_records`, `_deleted_users`, `_presence`, `_lobby_bans`, `_abuse_config`); `view_admin_user_private` without audit columns (staff-only full reads after the role check); three Appendix B admin views not built | Phase S9b execution (DECISIONS.md A37, A40, A43, A44, A48) | 2026-11-08 |
| `view_admin_lobby_bans` carries `bannedJoinSeq`; the In-Cell `lobby_ban` grid passes it to `unban_member` | Phase S9c execution (DECISIONS.md A74) | 2026-11-08 |
| `admin_delete_row`: Lobby through `hardDeleteLobby`, LobbyMember through `removeMemberRow`, MatchSession / MatchSessionStep only for orphans, UserIdentity by PK with its presence row (guest left without identity deleted), SYSTEM user protected, JSON keys guarded; re-enabling guest lobby creation resets the breaker counter; revoking a delegate deletes its presence row | Phase S10e execution (identity audit #4, #5, #6, #9, #14) | 2026-11-09 |
| Fix pass: `admin_delete_row('Lobby')` refuses tournament lobbies and Validated / processed records; `admin_delete_row('LobbyMember')` refuses a seated player in the live stages and AwaitingResult; `admin_delete_row('UserIdentity')` refuses server identities and SYSTEM mappings and takes a user left with no live presence offline in their lobbies; non-object JSON keys rejected; `admin_delete_hsr_account`'s lobby guard ignores abandoned memberships | Phase S10e execution (review F1, F3, F4, F5, N3, N9; DECISIONS.md A68(6)) | 2026-11-09 |
| `override_match_result` refuses a match decided by DQ or by staff against the tally, and a locked group match; `UserRateState` tournament-entry window | Phase S10g execution (tournament audit #4, #5, #13) | 2026-11-09 |
| Guest creation breaker: `AbuseConfig.guestCreationEnabled` / `guestCreationBurstThreshold` (100) / `guestCreationBurstWindowMinutes` (10), `AbuseCounter['guest_create']`, `AdminAlert` kind `guest_create_burst`, new `admin_set_guest_creation`, the three fields in `admin_update_abuse_config`; identity GC deletes idle history-free guests (`docs/auth/architecture.md`) | Phase S10h execution (DECISIONS.md A95; identity audit #7) | 2026-11-10 |
| Default `guestCreationBurstThreshold` 300; new `server_set_guest_creation(enabled)` / `server_set_guest_lobby_creation(enabled)` (`requireServer`, SYSTEM audit actor, counter reset on re-enable through the helpers shared with the admin reducers) | Phase S10i execution (DECISIONS.md A109) | 2026-11-10 |
| `admin_update_user`: rename rules (trim, non-empty, 32 characters), solo team rename, a user pending deletion refused; `admin_delete_row('MatchSessionHistory')` deletes its participant, step, game and lineup history rows | Phase S10r execution (DECISIONS.md A122) | 2026-11-10 |
| `admin_bulk_upsert` / `admin_delete_row` refuse a character, light-cone or synergy cost row (insert, change, delete) of a set with a lobby in Drafting, Equipping or Scoring (`ensureNoLiveGameOnCostSet`, the A107(4) test; set 0 included); an upsert row equal to the stored one (f32) is skipped with no write and no refusal; the Admin roster reducers refuse a selected account | Phase S10w execution (DECISIONS.md A142) | 2026-11-10 |
| Fix pass: `costSetId` of the cost rows (upsert) and cost keys (delete) must be null (set 0) or a whole number 0..4294967295, refused before any lookup or guard; the seed behaviour under a live game documented per call | Phase S10w execution (DECISIONS.md A142; S10w review F1, F2) | 2026-11-10 |
| Users tab on `view_admin_users` (`User` private); `admin_ban_user` finds the user through `User.provider_id`; `admin_update_user` rewrites the leaderboard card | Phase S11a execution (DECISIONS.md A77) | 2026-11-11 |
| S11a part 2 (closing-triage items): the five scheduled reducers refuse any caller but the scheduler (`ensureScheduler`, `helpers/admin/schedulerGuard.ts`: `ctx.senderAuth.isInternal`, SDK 2.14 `AuthCtx`; "Forbidden: <name> is a scheduled reducer and runs only from the scheduler."; L11); `admin_gc_identities` / `admin_gc_lobbies` restart a stopped job chain (L6); `admin_bulk_upsert` and `admin_delete_row` find character, light-cone and synergy cost rows through `by_character_mode_and_set`, `by_lightcone_mode_and_set` and `by_tuple` (both pair orders) instead of scanning every set (L92; a key with an unknown enum tag or a non-string name matches nothing, "Row not found" on delete); `server_set_mmr` writes the active season (L5); `stdb:guest-switch` wraps the two server guest switches (L12) | Phase S11a execution | 2026-11-11 |
| Maintenance mode: a live Admin connects and acts; a connected non-Admin is refused on every state-changing reducer (`ensureNotInMaintenance` in `getAuthenticatedUser`, `login_as_guest`, the profile reducers; the cursor is dropped); server and scheduled reducers keep running (triage L9). `admin_update_user` and `server_set_role` hand a demoted Moderator's match events to the tournament organizers | Phase S11a execution (DECISIONS.md A163(2), A163(3)) | 2026-11-12 |
| `admin_update_user` refuses a role change of another Admin ("Only the server can change an Admin's role."); self-changes and non-role edits unchanged; `server_set_role` unchanged | Phase suspension-s1 execution (DECISIONS.md A216) | 2026-11-17 |
| `admin_suspend_user` / `admin_lift_suspension` (Admin only; an Admin target refused from the app, user ruling 2026-11-17) | Phase suspension-s1 execution (DECISIONS.md A195, A213(3), A214) | 2026-11-17 |
| Public `PartnerServer` table without audit columns (user ruling); `description` column added by the brief; `admin_*` / `server_*` add, update, remove partner server; at most 12 rows; `server_nuke_test_data` keeps the table; `requireServer` exported | Phase S14.4p execution (user ruling 2026-11-17) | 2026-11-17 |
| New `server_set_maintenance(on)` (`requireServer`, SYSTEM audit actor, same `AbuseConfig.maintenanceMode` column as the Admin path through `setMaintenanceMode`; the same value writes nothing); `stdb:maintenance` script (`on`, `off`, `status`) | Phase MNT1 execution (user ruling 2026-11-18) | 2026-11-18 |
| New `server_refresh_system_preset()` (`requireServer`; `refreshSystemLobbyPreset` brings a never-edited system preset to the constants, leaves an Admin's edit, logs the outcome); `stdb:system-preset` script (`refresh`, `--dry-run`); init item 6 corrected (the seed also refreshes) | Phase S14.4s execution (user ruling 2026-11-18) | 2026-11-18 |
| `admin_update_user` refuses a promotion to Admin ("Only the server can make a user an Admin."); `server_set_role` keeps it | Phase S14.5v execution (DECISIONS.md A233 item 25) | 2026-11-26 |
| `admin_ban_user`, `admin_delete_row('User')`, `admin_delete_row('UserIdentity')` (a guest's last identity) and `delete_my_account` refuse an Admin or SYSTEM ("An Admin cannot be banned from the app." / "An Admin cannot be deleted from the app."; `helpers/identity/adminProtection.ts`); `server_delete_user` keeps the power; no server ban reducer exists | Phase S14.5v execution (DECISIONS.md A233 item 26) | 2026-11-26 |
| `server_set_role` refuses an account pending deletion ("This account is pending deletion, so its role cannot be changed."), so a deletion job never removes a freshly promoted Admin (review-v L1); behaviour only | Phase S14.5w fix pass execution | 2026-11-26 |

---

*Last updated: 2026-11-26 (S14.5w fix pass)*
*Feature owner: Phase 01 / Phase 09 / Phase 12 / Phase 15*

**Behavior specification** (acceptance scenarios, edge cases, phase history): See [contract.md](contract.md)
