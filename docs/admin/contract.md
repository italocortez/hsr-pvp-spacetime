# Admin & Server Operations

**Architecture:** [architecture.md](architecture.md)

## Feature Overview

Admin and server operations handle privileged actions: server identity registration (Owner by `init`, Delegates by the owner), Discord account linking, user role management, bulk game data seeding, user deletion cascades, and field-level user updates. All admin reducers require `ensureAdmin(ctx)`, all server reducers require `requireServer(ctx)`.

## Reducers

### init (lifecycle hook, Phase M2)

**Purpose:** Register the publisher as the Owner server identity and create the SYSTEM user

**Permission:** Runs only on the first publish and every `--delete-data` republish (`ctx.sender` = publisher)

**Flow:**
1. If `ServerIdentity` is empty: insert `ctx.sender` with `kind=Owner`, `label='owner'`
2. Create SYSTEM user (`username='SYSTEM'`, id=autoInc, role=Admin)
3. Link the owner identity → UserIdentity for SYSTEM user

### server_register_delegate

**Purpose:** Register a Delegate server identity (bootstrap / auth-function token)

**Permission:** Owner server identity only

**Parameters:** `identityHex: string`, `label: string`

**Flow:**
1. `requireOwner(ctx)`
2. Reject an identity already in `ServerIdentity` or already linked to a user
3. Insert `ServerIdentity` (`kind=Delegate`, `label`) and `UserIdentity` → SYSTEM user

**Error Cases:**
| Condition | Error Message |
|-----------|--------------|
| Caller is not a server identity | "Forbidden: caller is not a registered server identity." |
| Caller is a Delegate | "Forbidden: only the owner server identity may do this." |
| Identity already registered | "Already registered." |

### server_revoke_delegate

**Purpose:** Revoke a Delegate (leaked token, rotation by bootstrap) without a wipe

**Permission:** Owner server identity only

**Parameters:** `identityHex: string`

**Flow:** `requireOwner(ctx)`; reject unknown identities ("Not a registered server identity.") and the Owner ("Only delegates can be revoked."); delete the delegate's `ServerIdentity` and `UserIdentity` rows.

### server_link_discord

> **Superseded (Phase S10 execution, DECISIONS.md A46, A76):** the reducer is `server_link_provider(callerIdentityHex, provider, providerId, providerName)` (`provider` = `discord` at launch); `UserPrivate.loginMethod` + `providerId` and the `BanRecord` key replace `discordId`. The purpose, parameter table, flow, error table and the two "Discord Link" scenarios below describe the old reducer; the implemented texts are in the S10 row of Phase History.

**Purpose:** Link a Discord account to a user — upgrades guest to verified, re-points identity for returning users

**Permission:** Server identity

**Parameters:**
| Param | Type | Required | Description |
|-------|------|----------|-------------|
| discordId | string | Yes | Discord user ID _Superseded in Phase S10 execution (DECISIONS.md A76)._ |
| discordUsername | string | Yes | Discord username |
| callerIdentityHex | string | Yes | Hex string of the client's SpacetimeDB identity |

**Flow:**
1. Validate required params (discordId, discordUsername, callerIdentityHex)
2. Parse caller identity from hex
3. Look up existing user by discordId
4. If returning user → re-point their UserIdentity to the new caller identity, clean orphaned guest
5. If new user → find guest user by caller identity → upgrade (set discordId, username, isGuest=false)
6. If no guest found → create new verified user

**Error Cases:**
| Condition | Error Message |
|-----------|--------------|
| Missing discordId | "discordId is required" _Superseded in Phase S10 execution (DECISIONS.md A76)._ |
| Missing discordUsername | "discordUsername is required" |
| Missing callerIdentityHex | "callerIdentityHex is required" |
| Caller identity not registered | "Identity not registered. Call login_as_guest first." |

### server_set_role

**Purpose:** Set a user's role by username

**Permission:** Server identity

**Parameters:**
| Param | Type | Required | Description |
|-------|------|----------|-------------|
| username | string | Yes | Target user's username |
| roleTag | string | Yes | Role name (User, Moderator, TournamentHost, Admin) |

**Error Cases:**
| Condition | Error Message |
|-----------|--------------|
| Missing username | "username is required" |
| Invalid role | "Invalid role \"{roleTag}\". Must be one of: User, Moderator, TournamentHost, Admin" |
| User not found | "User \"{username}\" not found" |
| Account pending deletion (`deletedAt` set) | "This account is pending deletion, so its role cannot be changed." _(Phase S14.5w fix pass execution, scenario S14.5w-AD4)_ |

### server_delete_user

**Purpose:** Delete a user by username via `performUserDeletion`

**Permission:** Server identity

**Parameters:**
| Param | Type | Required | Description |
|-------|------|----------|-------------|
| username | string | Yes | Target user's username |

**Error Cases:**
| Condition | Error Message |
|-----------|--------------|
| Missing username | "username is required" |
| User not found | "User \"{username}\" not found" |

### server_set_mmr

**Purpose:** Upsert an MmrRating row for a user + game mode

**Permission:** Server identity

**Parameters:**
| Param | Type | Required | Description |
|-------|------|----------|-------------|
| userId | u32 | Yes | Target user ID |
| gameMode | string | Yes | Game mode (MemoryOfChaos, ApocalypticShadow, AnomalyArbitration) |
| rating | f64 | Yes | New MMR rating value |

**Error Cases:**
| Condition | Error Message |
|-----------|--------------|
| User not found | "User #{userId} not found" |
| Invalid game mode | "Invalid gameMode \"{gameMode}\". Must be one of: MemoryOfChaos, ApocalypticShadow, AnomalyArbitration" |

### admin_delete_row

**Purpose:** Generic row deletion with table-specific guards

**Permission:** Admin

**Parameters:**
| Param | Type | Required | Description |
|-------|------|----------|-------------|
| tableName | string | Yes | Target table name |
| primaryKeyJson | string | Yes | JSON-encoded primary key value |

**Flow:**
1. `ensureAdmin(ctx)`
2. Switch on tableName — each table has its own deletion logic
3. User: soft-delete (sets deletedAt, schedules UserDeletionJob)
4. Lobby/MatchSession: blocking guard if active _Superseded in Phase S10e execution (backend audit 2026-11-09, identity finding 4)._
5. All others: direct delete by PK

**Error Cases:**
| Condition | Error Message |
|-----------|--------------|
| Not admin | ensureAdmin throws |
| Row not found | "Row not found" |
| User already pending deletion | "User #{id} is already pending deletion." |
| Active lobby blocking | "Cannot delete lobby #{id}: lobby is currently active..." _Superseded in Phase S10e execution (backend audit 2026-11-09, identity finding 4)._ |
| Active match blocking | "Cannot delete match session for lobby #{id}: match is active..." _Superseded in Phase S10e execution (backend audit 2026-11-09, identity finding 4)._ |
| Unknown table | "Unknown table: {tableName}" |

### admin_bulk_upsert

**Purpose:** Bulk upsert rows into game data tables (HsrCharacter, HsrLightcone, costs, archetypes)

**Permission:** Admin

**Parameters:**
| Param | Type | Required | Description |
|-------|------|----------|-------------|
| tableName | string | Yes | Target table (HsrCharacter, HsrLightcone, HsrCharacterCost, HsrLightconeCost, HsrSynergyCost, Archetype, HsrCharacterArchetype) |
| jsonData | string | Yes | JSON array of row objects |

**Flow:**
1. `ensureAdmin(ctx)`
2. Parse jsonData as JSON array
3. Validate each row's keys against `EXPECTED_KEYS[tableName]`
4. For each row: find existing by PK → update if exists, insert if not
5. Table-specific side effects (e.g., HsrCharacter upsert triggers accountRating recomputation)
6. Phase 15.4 shape for cost tables (HsrCharacterCost, HsrLightconeCost, HsrSynergyCost): each row object in jsonData must include the new `draftMode` key ("Classic" or "Auction") and the unified `costs` struct (replacing the prior separate `classicCosts` + `auctionBaseBid` keys). `EXPECTED_KEYS` enforcement rejects rows missing `draftMode`; `ENUM_VARIANTS.draftMode` is validated against `Object.keys(DraftMode.variants)`. Existence match for upsert uses a full tuple comparison: character/lightcone = `(name, gameMode.tag, draftMode.tag, costSetId)`, synergy = `(sourceName, targetName, gameMode.tag, draftMode.tag, costSetId)`. Tuple-filter with tagged-union enum values is unsupported by current bindings (A2_FALLBACK_ITER, extends Phase 15.1 precedent) so the match is implemented via `ctx.db.<Table>.iter()` with an extended predicate, not via multi-column btree filter. Character/lightcone upserts use delete+insert on the composite tuple; synergy upsert uses `id.update()` (autoInc PK) after the tuple-iter predicate match.

**Error Cases:**
| Condition | Error Message |
|-----------|--------------|
| Not admin | ensureAdmin throws |
| jsonData not an array | "jsonData must be a JSON array" |
| Unsupported table | "Bulk upsert not supported for table: {tableName}" |

### admin_update_user

**Purpose:** Field-level user updates (role, displayName, avatarCharacterName, etc.)

**Permission:** Admin

**Parameters:**
| Param | Type | Required | Description |
|-------|------|----------|-------------|
| userId | u32 | Yes | Target user ID |
| fieldsJson | string | Yes | JSON object with fields to update |

**Error Cases:**
| Condition | Error Message |
|-----------|--------------|
| Not admin | ensureAdmin throws |
| User not found | "User not found" |
| Username taken | "Username \"{username}\" is already taken" |
| Role change of another Admin (A216; the caller's own role and an Admin's other fields stay editable) | "Only the server can change an Admin's role." |

### run_user_deletion (scheduled)

**Purpose:** Execute the user deletion cascade after the 5-second delay

**Permission:** Scheduled (not user-callable)

**Flow:**
1. Find UserDeletionJob for userId
2. Call `performUserDeletion` — cascade-delete UserIdentity, HsrAccountCharacter, HsrAccount, AvailabilitySlot, SavedCalendar, CalendarEventInvite, CalendarEvent
3. If user has history references → soft-delete (username='deleted_{id}', discordId=undefined, displayName preserved)
4. If guest with no history → hard-delete User row
5. Delete the UserDeletionJob row

## Acceptance Scenarios

### Owner Registration (First Publish)
**Given:** No ServerIdentity row exists
**When:** The module is published (`init` runs)
**Then:** ServerIdentity inserted for the publisher with `kind=Owner`. SYSTEM user created with role=Admin. UserIdentity links the owner identity to SYSTEM user.

### Delegate Registration
**Given:** Caller is the Owner
**When:** `server_register_delegate(identityHex, 'vercel-auth-test')` is called with a fresh identity
**Then:** ServerIdentity row with `kind=Delegate` inserted; UserIdentity links it to SYSTEM. The delegate can call `server_link_provider`, `server_set_role`, `server_delete_user`.

### Delegate Registration by a Non-Owner
**Given:** Caller is a Delegate
**When:** `server_register_delegate` or `server_revoke_delegate` is called
**Then:** Throws "Forbidden: only the owner server identity may do this."

### Discord Link (New User from Guest)
**Given:** Guest user exists with identity matching callerIdentityHex
**When:** `server_link_discord(discordId="123", discordUsername="player1", callerIdentityHex="{hex}")` _Superseded in Phase S10 execution (DECISIONS.md A76)._
**Then:** Guest user upgraded: `discordId="123"`, `username="player1"`, `isGuest=false`

### Discord Link (Returning User)
**Given:** Verified user exists with discordId="123", connecting from a new device (new identity)
**When:** `server_link_discord(discordId="123", discordUsername="player1", callerIdentityHex="{newHex}")` _Superseded in Phase S10 execution (DECISIONS.md A76)._
**Then:** UserIdentity re-pointed to new identity. Old orphaned guest (if any) cleaned up.

### Role Assignment
**Given:** User "player1" exists with role=User
**When:** `server_set_role(username="player1", roleTag="TournamentHost")`
**Then:** `User.role = TournamentHost`

### Role Assignment (Invalid Role)
**Given:** User "player1" exists
**When:** `server_set_role(username="player1", roleTag="SuperAdmin")`
**Then:** Throws "Invalid role \"SuperAdmin\". Must be one of: User, Moderator, TournamentHost, Admin"

### Bulk Upsert (HsrCharacter)
**Given:** HsrCharacter table has 80 rows
**When:** `admin_bulk_upsert(tableName="HsrCharacter", jsonData="[{name:'newchar',...}]")`
**Then:** New character inserted (81 rows). Existing characters with matching name updated.

### Bulk Upsert (Unsupported Table)
**Given:** Admin user
**When:** `admin_bulk_upsert(tableName="User", jsonData="[...]")`
**Then:** Throws "Bulk upsert not supported for table: User"

### User Deletion (Verified User with History)
**Given:** Verified user id=5 with MatchParticipantHistory references
**When:** `admin_delete_row(tableName="User", primaryKeyJson="5")`
**Then:** `User.deletedAt` set. UserDeletionJob scheduled for 5s. After job runs: UserIdentity, HsrAccountCharacter, HsrAccount, calendar rows cascade-deleted. User soft-deleted: `username="deleted_5"`, `discordId=undefined`, `displayName` preserved.

### User Deletion (Guest with No History)
**Given:** Guest user id=10 with no history references
**When:** `admin_delete_row(tableName="User", primaryKeyJson="10")`
**Then:** `User.deletedAt` set. UserDeletionJob scheduled. After job runs: all linked rows cascade-deleted. User row hard-deleted (removed entirely).

### User Deletion (Already Pending)
**Given:** User id=5 already has `deletedAt` set
**When:** `admin_delete_row(tableName="User", primaryKeyJson="5")`
**Then:** Throws "User #5 is already pending deletion."

### Admin Update User (Role Change)
**Given:** User id=5, role=User
**When:** `admin_update_user(userId=5, fieldsJson='{"role":"TournamentHost"}')`
**Then:** `User.role = TournamentHost`

### Admin Update User (Username Conflict)
**Given:** User id=5 username="alice", User id=6 username="bob"
**When:** `admin_update_user(userId=5, fieldsJson='{"username":"bob"}')`
**Then:** Throws "Username \"bob\" is already taken"

### MMR Override
**Given:** User id=5 exists, no MmrRating for MemoryOfChaos
**When:** `server_set_mmr(userId=5, gameMode="MemoryOfChaos", rating=1500)`
**Then:** MmrRating row inserted with userId=5, gameMode=MemoryOfChaos, rating=1500

### MMR Override (Invalid Mode)
**Given:** User id=5 exists
**When:** `server_set_mmr(userId=5, gameMode="InvalidMode", rating=1500)`
**Then:** Throws "Invalid gameMode \"InvalidMode\". Must be one of: MemoryOfChaos, ApocalypticShadow, AnomalyArbitration"

### Abuse Config Update (Phase S5 execution, A43, D-B5)
**Given:** `AbuseConfig.cursorMinIntervalMs = 50`; an Admin
**When:** The Admin calls `admin_update_abuse_config({ cursorMinIntervalMs: 200 })`
**Then:** Only that column changes (lastModifiedById = admin). The next `broadcast_cursor` calls are throttled at 200 ms. `admin_update_abuse_config({ chatMinIntervalMs: 0 })` is rejected: "chatMinIntervalMs must be greater than 0." A non-admin is rejected: "Forbidden: Requires Admin privileges."

### Guest Lobby Kill Switch (Phase S5 execution, A42(1))
**Given:** An Admin
**When:** The Admin calls `admin_set_guest_lobby_creation(false)`, later `(true)`
**Then:** `AbuseConfig.guestLobbyCreationEnabled` follows; while false, guest `create_lobby` calls are rejected (docs/lobby/contract.md "Guest Kill Switch").

### Circuit Breaker Trips (Phase S5 execution, A42(2))
**Given:** `guestLobbyBurstThreshold = 20`, `guestLobbyBurstWindowMinutes = 10`, the switch on; 21 lobbies hosted by guests were created in the last 10 minutes
**When:** `run_abuse_breaker` fires
**Then:** The next `AbuseBreakerJob` row is scheduled 5 minutes out; `guestLobbyCreationEnabled = false`; one `AdminAlert { kind: 'guest_lobby_burst', count: 21, threshold: 20, windowEndAt - windowStartAt = 10 min, isAcknowledged: false }` with SYSTEM audit columns and no user id. The next run inserts no second alert while the switch is off. With exactly 20 lobbies, or with lobbies older than the window, nothing trips.
_Superseded in Phase S6 execution (DECISIONS.md A57, A58): the scheduled reducer, its job table and its `init` seed were removed; the breaker now runs inline, next scenario._

### Circuit Breaker Trips, inline (Phase S6 execution, A57 / A58)
**Given:** `guestLobbyBurstThreshold = 50` (A58 default), `guestLobbyBurstWindowMinutes = 10`, the switch on; 50 guest `create_lobby` calls succeeded inside the current 10-minute window (`AbuseCounter['guest_lobby_create'].count = 50`)
**When:** A 51st guest calls `create_lobby` inside the same window
**Then:** That creation succeeds; in the same transaction `guestLobbyCreationEnabled = false` and one `AdminAlert { kind: 'guest_lobby_burst', count: 51, threshold: 50, windowStartAt = the counter's window start, windowEndAt = now, isAcknowledged: false }` is written with SYSTEM audit columns and no user id. A 52nd guest creation is rejected ("Guest lobby creation is temporarily disabled") and writes no second alert. With exactly 50 creations nothing trips; a creation 10 minutes after the window start opens a new window at count 1; verified users are not counted. (S5 wording: a scheduled breaker counted surviving guest-hosted lobbies every 5 minutes; that reducer and its job table are deleted.)

### Acknowledge Alert (Phase S5 execution, A42(3))
**Given:** Unacknowledged `AdminAlert` #1
**When:** An Admin calls `admin_acknowledge_alert(1)`
**Then:** `isAcknowledged = true`, `acknowledgedAt = now`, `lastModifiedById = 0` (SYSTEM); the admin's id appears only in the module log. Unknown id: "Alert N not found."; a non-admin is rejected.

### Admin Corrects a Closed Game (Phase S7b execution, A60(7))
**Given:** a Ranked lobby whose deciding game closed; the record is Submitted and waits for force-finalize
**When:** an Admin corrects a group score, an adjustment, an eidolon, a light cone or the lineup of that game
**Then:** accepted without a stage check; the game stays closed and confirmed, the series is recomputed (an edit that ties the game or undoes the series result is rejected). A Moderator gets "This game is closed."; after finalization nothing is editable. Details and the staff close (`close_game`): `docs/match-results/contract.md` "Game Confirmation, Close and Series Submission".

### Staff Correct a Tournament Bracket (Phase S8c execution, A24(3), A25)
**Given:** an InProgress tournament; a bracket match Decided for team A whose next match is not yet Decided; the caller is the organizer, a Moderator+, or an assistant with `canResolveResults`
**When:** the caller calls `resolve_bracket_match(bracketMatchId, B, reason)`, or `rollback_bracket_match(bracketMatchId, reason)`
**Then:** resolve: the result is rolled back and re-applied for B (decidedBy Staff, 0-0); rollback: the match returns to Ready. Both are refused while a downstream match is Decided ("roll that back first") and for a caller without `results`. `admin_set_bracket_winner` no longer exists. Details: `docs/brackets/contract.md` S8c-12 to S8c-14.

## Edge Cases

| Case | Expected Behavior | Notes |
|------|-------------------|-------|
| Bulk upsert with empty array | No-op — no rows inserted or updated | jsonData="[]" is valid |
| Bulk upsert with unknown fields | SenderError — EXPECTED_KEYS validation rejects | Per-table key allowlist |
| Delete user who owns active lobby | Blocked — "Cannot delete lobby" guard | Must close lobby first |
| server_link_discord for already-verified user | Re-links identity, updates discordUsername | Supports account migration _Superseded in Phase S10 execution (DECISIONS.md A76)._ |
| run_user_deletion for non-existent job | No-op — UserDeletionJob not found | Race condition safe |

## Integration Points

| This Feature | Connects To | How | Direction |
|-------------|------------|-----|-----------|
| `admin_bulk_upsert` | HsrCharacter, HsrLightcone, costs, archetypes | Direct table writes | writes |
| `admin_bulk_upsert` (HsrCharacter) | accountRating recomputation | Auto-triggers rating update when maxPossible changes | writes |
| `performUserDeletion` | HsrAccount, Calendar, UserIdentity | Cascade deletes | writes |
| `server_link_discord` | Auth (User, UserIdentity) | Upgrades guest → verified | writes _Superseded in Phase S10 execution (DECISIONS.md A76)._ |
| `server_set_mmr` | MMR (MmrRating) | Direct upsert | writes |
| `ensureAdmin` / `ensureTournamentHost` | All privileged reducers | Permission gate | reads |

## Acceptance Scenarios (Phase S8d execution)

### S8d-A1 Admin tools refuse tournament lobbies (D.8.3)
**Given** a tournament lobby parked in AwaitingResult
**When** a Moderator calls `admin_force_finalize` or `admin_void_match`
**Then** rejected: "This is a tournament lobby: use resolve_bracket_match(bracketMatchId, winnerTeamId, reason) or validate_match_result(matchResultId) (results permission)." / "This is a tournament lobby: use rollback_bracket_match(bracketMatchId, reason) (results permission)."; nothing changes

### S8d-A2 A Moderator restarts a stopped finalize job (A24(7))
**Given** a Completed tournament whose finalize job stopped (a tick threw): `finalizedAt` unset, no job row
**When** a Moderator calls `admin_restart_tournament_finalize(tournamentId)`
**Then** one job row is scheduled now and finalization resumes at the first surviving record; a non-Moderator, an InProgress tournament, a finalized one or one with a scheduled job is rejected


## Acceptance Scenarios (Phase S8e execution)

### S8e-A1 Override of a tournament game (A67(4))
**Given** a Submitted, Disputed or Validated record of a Ready bracket match, its lobby parked
**When** `results` staff call `override_match_result` with Validated(winner) or Rejected
**Then** Validated: the record is Validated for that side, the tally is recomputed and the match is decided when a side reaches ceil(bestOf / 2) (decidedBy Staff); Rejected: the record stays Rejected, its lobby is hard-deleted, the tally is recomputed without it

### S8e-A2 A decided match is rolled back first (A67(4))
**Given** a Decided bracket match
**When** staff override one of its records
**Then** rejected: "<position> is already decided; roll back first."
_Superseded in Phase S8e execution (S8e review, DECISIONS.md A67(4), TD-13/14): the override reverts the decision itself (no game record voided; refused only while a downstream match is Decided) and re-decides the match from the new tally (decidedBy Staff)._

### S8e-A3 Step-history row key (A67(3))
**When** an Admin deletes a `MatchSessionStepHistory` row through the admin row tool
**Then** the key is the JSON pair `[matchHistoryId, sequence]`

## Acceptance Scenarios (Phase S9b execution)

### S9b-AD1 Admin panel data is staff-only (PAGE-MAP D6, §A.4 P4)
**Given** a Moderator, an Admin and a plain User
**When** each reads `view_admin_user_identities`, `view_admin_ban_records`, `view_admin_deleted_users`, `view_admin_presence`, `view_admin_lobby_bans`, `view_admin_abuse_config` and `view_admin_user_private`
**Then** the Moderator and the Admin receive every row of each (real ids and names, anonymous lobbies' bans included); the User receives no row from any of them.

### S9b-AD2 Presence counts (A48)
**Given** a user connected on two devices, one of which disconnects
**When** a Moderator reads `view_admin_presence`
**Then** the user has two rows, one `isOnline = true`; the panel counts the user online.

### S9b-AD3 Kill switch state (A42)
**When** an Admin calls `admin_set_guest_lobby_creation(false)` (or the breaker trips)
**Then** the `view_admin_abuse_config` row updates in place with `guestLobbyCreationEnabled = false`; the row carries no audit column. A Moderator sees the state but cannot change it.

## Acceptance Scenarios (Phase S14.4p execution)

Partner servers: the public `partner_server` table behind the landing page's partner tiles (user ruling 2026-11-17). Tables, rules and texts: [architecture](architecture.md#phase-s144p-execution-user-ruling-2026-11-17).

### S14.4p-P1 An Admin lists a partner server
**Given** an Admin
**When** they call `admin_add_partner_server("Genius Society", "https://discord.gg/HbXErzYVQ5", "Relic manipulators and build makers", 0)`
**Then** one row exists with `inviteCode = "HbXErzYVQ5"` (the bare code), the trimmed name and description and position 0; the landing page shows its tile without a redeploy. The row has no audit columns.

### S14.4p-P2 The script edits the list
**Given** the delegate token (`npm run stdb:manage-partners -- --target <t> add|update|remove|list`)
**When** it calls `server_add_partner_server`, `server_update_partner_server` or `server_remove_partner_server`
**Then** the same rules apply as for the Admin reducers.

### S14.4p-P3 Bad input is refused, nothing is written
**When** the name is empty or over 50 characters, the description over 80, or the invite is anything but a code of letters, digits and hyphens (2 to 32) or one of the two link forms
**Then** the call is refused with its text and no row changes. Another host, `http://`, a query string, an extra path or a scheme like `javascript:` are all refused.

### S14.4p-P4 Duplicates and the limit
**When** a code already listed is added (bare or as a link), or another row is updated to it, or a 13th row is added
**Then** "A partner server with this invite is already listed." or "At most 12 partner servers can be listed."; an update of a row at the limit is accepted.

### S14.4p-P5 Callers
**When** a plain user, a Moderator or the Linker calls an `admin_*` partner reducer, or anyone but the Owner or a Delegate calls a `server_*` one (an Admin included)
**Then** it is refused ("Forbidden: Requires Admin privileges.", "Unauthorized: No user linked to this identity." for the Linker, "Forbidden: caller is not a registered server identity."). A suspended Admin is refused ("Your account is suspended.") until the suspension is lifted.

### S14.4p-P6 Test wipe
**When** `server_nuke_test_data` runs on test1
**Then** the partner list survives (site content, like the config rows).

| Edge case | Expected behavior |
|---|---|
| Update with the row's own code | Accepted (not a duplicate of itself) |
| Unknown id on update or remove | "Partner server not found." |
| Description only spaces | Stored as empty |

## Acceptance Scenarios (Phase S14.5v execution)

### S14.5v-AD1 Nobody is made an Admin from the app (A233 item 25)
**Given** an Admin and a user whose role is User, TournamentHost or Moderator, or a guest
**When** the Admin calls `admin_update_user` with the role Admin for that user
**Then** "Only the server can make a user an Admin." Nothing changes. An Admin who stepped down cannot take the role back from the app. Moderator and the lower roles stay settable for non-Admins, and an Admin's other fields stay editable with the role sent as Admin. `server_set_role` (`manage-user set-role`) promotes to Admin. `mod_promote_to_host` sets TournamentHost only, and only from User.

### S14.5v-AD2 An Admin is not banned from the app (A233 item 26)
**Given** an Admin's Discord id (another Admin's or the caller's own)
**When** an Admin calls `admin_ban_user` with it
**Then** "An Admin cannot be banned from the app." No ban record is written and nobody is soft-deleted. A Moderator's, a User's or an unlinked Discord id is banned as before. No server ban exists: the server demotes the Admin first, or deletes the account.

### S14.5v-AD3 An Admin is not deleted from the app (A233 item 26)
**Given** an Admin account
**When** another Admin calls `admin_delete_row('User', <id>)`, or deletes the last identity of a guest who is an Admin with `admin_delete_row('UserIdentity', ...)`, or the Admin calls `delete_my_account`, or a server identity calls `delete_my_account`
**Then** "An Admin cannot be deleted from the app." Nothing changes (SYSTEM keeps its own "The SYSTEM user cannot be deleted." in `admin_delete_row`). A Moderator is still deleted from the app; `server_delete_user` (`manage-user delete`) deletes an Admin.

## Acceptance Scenarios (Phase S14.5w fix pass execution)

### S14.5w-AD4 The server gives no role to an account pending deletion (review-v L1)
**Given** an account pending deletion: an Admin deleted it (`admin_delete_row('User', <id>)`) or banned its Discord id, and its deletion job is scheduled
**When** the server calls `server_set_role` for it (`manage-user set-role`, by username or `id:<n>`), with any role, Admin included
**Then** "This account is pending deletion, so its role cannot be changed." Nothing changes, and the job still deletes the account, so it never deletes a freshly promoted Admin. The SYSTEM user keeps its own refusal first; an account not pending deletion is promoted as before.

## Phase History

| Decision | Source | Date |
|----------|--------|------|
| First-come-first-served server registration + SYSTEM user (replaced in M2) | Phase 1 execution | 2026-03-16 |
| server_link_discord with guest upgrade + returning user re-point | Phase 1 execution | 2026-03-16 |
| admin_bulk_upsert with EXPECTED_KEYS validation | Phase 1 execution | 2026-03-16 |
| User deletion soft-delete pattern with 5s scheduled cascade | Phase 2 execution | 2026-03-16 |
| admin_update_user field-level updates | Phase 3 execution | 2026-03-17 |
| Calendar cascade in performUserDeletion | Phase 8 execution | 2026-03-28 |
| Auth/Admin doc separation | Pre-Phase 11 cleanup | 2026-04-06 |
| Full hydration from codebase | Phase 13 normalization | 2026-04-09 |
| `admin_bulk_upsert` HsrCharacterCost/HsrLightconeCost/HsrSynergyCost EXPECTED_KEYS updated: new `draftMode` key, unified `costs` struct replaces separate `classicCosts`+`auctionBaseBid` keys | Phase 15.4 execution | 2026-04-15 |
| HsrCharacterCost+HsrLightconeCost upsert branches: delete+insert pattern retained; A2_FALLBACK_ITER (SpacetimeDB 2.1.0 enum-struct btree limitation) extends Phase 15.1 precedent | Phase 15.4 execution | 2026-04-15 |
| HsrSynergyCost upsert uses `id.update()` (autoInc PK) — tuple match via iter()+predicate follows the Phase 15.4 reducer pattern | Phase 15.4 execution | 2026-04-15 |
| `init` registers the Owner + SYSTEM user; `server_register_delegate` / `server_revoke_delegate` (owner-only); test-only `server_*` reducers default-deny unless module env `STDB_TARGET=test` | Phase M2 execution | 2026-11-06 |
| Abuse controls: `admin_update_abuse_config`, `admin_set_guest_lobby_creation`, `admin_acknowledge_alert`, scheduled `run_abuse_breaker`; scenarios "Abuse Config Update", "Guest Lobby Kill Switch", "Circuit Breaker Trips", "Acknowledge Alert" added | Phase S5 execution (DECISIONS.md A42, A43) | 2026-11-06 |
| "Circuit Breaker Trips" restated for the inline breaker: evaluated in `create_lobby` on the 51st guest creation inside the window (default 50 in 10 minutes), the crossing creation succeeds and trips the switch in the same transaction, one alert per trip | Phase S6 execution (DECISIONS.md A57, A58) | 2026-11-06 |
| Admin edits of a closed game and the staff close listed as admin tools; scenario "Admin Corrects a Closed Game" added | Phase S7b execution (DECISIONS.md A60) | 2026-11-07 |
| `admin_set_bracket_winner` removed; scenario "Staff Correct a Tournament Bracket" (`resolve_bracket_match` / `rollback_bracket_match`) added | Phase S8c execution (DECISIONS.md A23, A24(3), A25) | 2026-11-07 |
| Scenario S8d-A1: admin tools redirect tournament lobbies to the bracket reducers | Phase S8d execution (D.8.3) | 2026-11-07 |
| Scenarios S8e-A1..A3: override recomputes the derived tally, decided matches must be rolled back first, step-history key without a game number; supersedes the S8d override rule "rollback + re-apply" | Phase S8e execution (DECISIONS.md A67(3)(4)) | 2026-11-08 |
| Scenarios S9b-AD1..AD3: admin views staff-only, per-identity presence rows, kill-switch state through `view_admin_abuse_config` | Phase S9b execution (DECISIONS.md A37, A40, A43, A44, A48) | 2026-11-08 |
| `server_link_discord` → `server_link_provider(callerIdentityHex, provider, providerId, providerName)` (A46): guest upgrade and returning-user re-point unchanged in substance; validation texts "providerId is required" etc.; link-time ban "This <provider> account is banned and cannot be linked." (tests `s10-identity`; residue `test/live/scheduler-chains`) | Phase S10 execution (DECISIONS.md A46, A76) | 2026-11-09 |
| `admin_delete_row`: `Lobby` runs the full lobby clean-up cascade, refused for a tournament lobby ("This is a tournament lobby: use rollback_bracket_match or the tournament result reducers (results permission).") and for a lobby whose result is Validated or processed ("This lobby's match result is Validated or already processed: use admin_void_match or override_match_result."); `LobbyMember` goes through the member-removal path (flags, counts, account rows), refused for a seated player once the draft has started; `MatchSession` / `MatchSessionStep` rows are refused while their lobby exists; `UserIdentity` also deletes the presence row, takes the user's memberships offline when no live identity remains, removes a guest left with no identity, and refuses server identities and SYSTEM mappings; the SYSTEM user cannot be deleted or changed; malformed keys get "Invalid primary key for {table}: expected JSON" | Phase S10e execution (backend audit 2026-11-09, identity findings 4, 5, 9, 14) | 2026-11-09 |
| Identity clean-up never removes an identity that has a `ServerIdentity` row or belongs to the SYSTEM user. Re-enabling guest lobby creation resets the breaker counter, so the next creation does not trip it again | Phase S10e execution (backend audit 2026-11-09, identity findings 1, 6) | 2026-11-09 |
| `server_set_guest_creation(enabled)` and `server_set_guest_lobby_creation(enabled)`: callable by a server identity only (Owner or Delegate; any other caller gets "Forbidden: caller is not a registered server identity."); each writes its `AbuseConfig` switch with the system actor and resets the matching counter when it turns the switch on, like the admin reducers | Phase S10i execution (DECISIONS.md A109) | 2026-11-10 |
| The Admin roster tools (`admin_batch_upsert_characters`, `admin_batch_remove_characters`) are refused while the account is selected in an active lobby, as the owner's own edits are ("This account is selected in active lobby <code>; its roster cannot be edited until the player's membership in that lobby ends or the lobby closes."). An Admin insert, change or delete of a character, light-cone or synergy cost row is refused while a lobby on that cost set is in Drafting, Equipping or Scoring. In `admin_bulk_upsert` a cost row equal to the stored row is skipped (no write, no refusal); `costSetId` must be absent or a whole number from 0 to 4294967295 | Phase S10w execution (DECISIONS.md A142) | 2026-11-10 |
| `view_admin_users` (Moderator and above) lists every user with id, username, display name, guest flag, role, Discord-linked flag, avatar, displayed achievement, deletion time and audit columns; it replaces the read of the public `User` table | Phase S11a execution (DECISIONS.md A77) | 2026-11-12 |
| `server_set_mmr` (test database only) writes the rating row of the active season (season 0 when none is active). Admin cost upserts and deletes find rows through indexes; behaviour is unchanged. A role change from Moderator or Admin to below Moderator hands the match events that user organizes to the tournament organizers | Phase S11a execution (DECISIONS.md A163(2); triage L5, L92) | 2026-11-12 |
| An Admin cannot change another Admin's role from the app: `admin_update_user` refuses it with "Only the server can change an Admin's role."; only `server_set_role` (the script, as SYSTEM) can. An Admin's own role change and every other edit of an Admin stay as before | DECISIONS.md A216 (user ruling 2026-11-17) | 2026-11-17 |
| Partner servers: an Admin-editable public list (name, invite code; no audit columns) behind the landing page's tiles | DECISIONS.md A222 (user ruling 2026-11-17) | 2026-11-17 |
| Scenarios S14.4p-P1..P6 and edge cases: the `description` column (brief's addition), link forms normalised to the code, refusal texts, 12-row limit, callers, the nuke keeps the table | Phase S14.4p execution | 2026-11-17 |
| Maintenance mode can be switched by a server identity: `server_set_maintenance(on)` is callable by the Owner or a Delegate only (any other caller, an Admin client and the Linker included, gets "Forbidden: caller is not a registered server identity."); it writes `AbuseConfig.maintenanceMode` with the system actor and has exactly the effect of the Admin's switch (no socket is dropped; new non-Admin connections and the actions of connected non-Admins are refused while it is on); setting the value it already has succeeds and writes nothing. While maintenance is on, server identities still connect and their reducers still run. Script: `npm run stdb:maintenance -- --target test|prod on|off|status` | Phase MNT1 execution (user ruling 2026-11-18) | 2026-11-18 |
| Scenarios S14.5v-AD1 to AD3. User decisions: A233 item 25 (promotion to Admin server only), item 26 (banning or deleting an Admin server only). Execution choices: the texts, `delete_my_account` of an Admin's own account refused as well, the guest Admin's last identity, no server ban built (none existed) | Phase S14.5v execution (DECISIONS.md A233) | 2026-11-26 |
| Scenario S14.5w-AD4: `server_set_role` refuses an account pending deletion, for every role ("This account is pending deletion, so its role cannot be changed."), after the SYSTEM check. Execution choices (review-v L1): the text, and every role refused rather than Admin only (the same line as `admin_update_user`, which edits no account pending deletion) | Phase S14.5w fix pass execution | 2026-11-26 |
