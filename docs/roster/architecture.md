# Roster Management -- Architecture

Last updated: 2026-04-12

## Overview

Players create HSR account entries (up to 5), add owned characters with eidolon levels, control visibility, and migrate rosters between accounts. Admins can proxy all operations. Archetype tagging enables frontend diversity scoring. `HsrAccount` and `HsrAccountCharacter` are private tables -- clients access roster data via server-side views only.

## Table Relationships

```
User (id: u32 autoInc PK)
  +-- HsrAccount (id: u32 autoInc PK)  [PRIVATE]
  |     userId -> User.id  [btree: user_id]
  |     uid: string (9-digit region UID)
  |     region: string (derived from uid first digit)
  |     displayLabel: string
  |     isActive: bool (default preference; per-lobby selection overrides)
  |     isRosterPublic: bool
  |     isRatingPublic: bool
  |     isDuplicateUid: bool (auto-recalculated when accounts share a UID)
  |     audit columns
  |     Indexes: user_id (btree), uid (btree), is_roster_public (btree, Phase S9b execution)
  |
  |     +-- HsrAccountCharacter (PK: [hsrAccountId, characterName])  [PRIVATE]
  |           hsrAccountId -> HsrAccount.id  [btree: hsr_account_id]
  |           characterName -> HsrCharacter.name
  |           eidolonLevel: u8 (0-6)
  |           audit columns
  |           Indexes: hsr_account_id (btree)

Archetype (id: u32 autoInc PK)  [public: true]
  +-- name: string (unique)
  +-- description: string
  +-- audit columns

  +-- HsrCharacterArchetype (PK: [characterName, archetypeId])  [public: true]
        characterName -> HsrCharacter.name
        archetypeId -> Archetype.id
        audit columns
```

## Reducer Flows

### create_hsr_account(uid, displayLabel)
1. `ensureVerifiedUser(ctx)` -- reject guests
2. `validateUid(uid)` -- 9-digit regex; valid region first digit (6/7/8/9)
3. `deriveRegion(uid)` -- maps first digit to region string
4. Check 5-account cap per user (via `user_id` index count)
5. Auto-default label to "Account N" if empty after trim
6. First account auto-activates (`isActive=true`)
7. Insert `HsrAccount`
8. `recalcDuplicateUid(ctx, uid, userId)` -- updates `isDuplicateUid` for all accounts sharing this UID

### update_hsr_account(hsrAccountId, displayLabel, isRosterPublic, isRatingPublic)
1. `ensureVerifiedUser(ctx)` -- ownership check (`account.userId === caller.id`)
2. Validate `displayLabel` not empty after trim
3. Update `displayLabel`, `isRosterPublic`, `isRatingPublic`
4. UID and region are immutable -- not accepted by this reducer

### set_active_hsr_account(hsrAccountId)
1. `ensureVerifiedUser(ctx)` -- ownership check
2. No-op if account is already active
3. Deactivate all other accounts for this user (iter via `user_id` index)
4. Activate target account (`isActive=true`)
5. Phase 12.3 D-G-01 (WIDE): rejects when the target account OR any of the caller's currently-active accounts is bound to a live `LobbyMemberAccount`. Error cites the conflicting lobby's joinCode.

### delete_hsr_account(hsrAccountId)
1. `ensureVerifiedUser(ctx)` -- ownership check
2. Deletion guard (D-24): reject if account has any `LobbyMemberAccount` rows (active lobby usage)
3. Deletion guard (D-24): reject if account has `TournamentPlayerAccount` rows for non-terminal tournaments (not Completed/Cancelled)
4. Cascade: delete all `HsrAccountCharacter` rows for this account (via `hsr_account_id` index)
5. Delete `HsrAccount` row
6. If was active: auto-activate oldest remaining account (sort by `createdDate` ascending)
7. `recalcDuplicateUid` for the deleted UID

### batch_upsert_characters(hsrAccountId, charactersJson)
1. `ensureVerifiedUser(ctx)` -- ownership check
2. Phase 12.3 D-G-01 (NARROW): rejects when the target `hsrAccountId` is bound to a live `LobbyMemberAccount`
3. Parse JSON array of `{ characterName, eidolonLevel }` objects
4. Phase 12.3 D-D-02: body is a thin wrapper delegating to `applyBatchUpsert` from `spacetimedb/src/helpers/roster/rosterMutations.ts`
5. Helper: Phase 1 validate ALL entries (`characterName` exists in `HsrCharacter`; `eidolonLevel` in 0-6 range), Phase 2 upsert ALL via composite-PK delete+insert, then call `updateAccountRating`
6. Atomic: any validation failure rejects entire batch

### batch_remove_characters(hsrAccountId, characterNamesJson)
1. `ensureVerifiedUser(ctx)` -- ownership check
2. Phase 12.3 D-G-01 (NARROW): rejects when the target `hsrAccountId` is bound to a live `LobbyMemberAccount`
3. Parse JSON array of character name strings
4. Phase 12.3 D-D-02: body is a thin wrapper delegating to `applyBatchRemove` from `spacetimedb/src/helpers/roster/rosterMutations.ts`
5. Helper: Phase 1 validate ALL names exist on this account, Phase 2 delete ALL matching `HsrAccountCharacter` rows, then call `updateAccountRating`
6. Atomic: any name not found rejects entire batch

### migrate_roster(sourceAccountId, targetAccountId, mode)
1. `ensureVerifiedUser(ctx)` -- both accounts must belong to same user
2. Validate `sourceAccountId !== targetAccountId`
3. Phase 12.3 D-G-01: rejects when EITHER source OR target account is bound to a live `LobbyMemberAccount`
4. Phase 12.3 D-D-03: copy mode calls `applyBatchUpsert` on target (validates + upserts + recomputes target rating); move mode additionally calls `applyBatchRemove` on source (deletes + recomputes source rating)
5. Phase 12.3 D-D-04 (latent bug fix): previously never called `updateAccountRating` on either account, leaving stale ratings until another mutation triggered a recompute. The helper-based implementation closes this gap.

### Admin proxy reducers
All mirror user variants with `ensureAdmin(ctx)` and `targetUserId` parameter (no ownership checks):
- `admin_create_hsr_account(targetUserId, uid, displayLabel)`
- `admin_update_hsr_account(hsrAccountId, displayLabel, isRosterPublic, isRatingPublic)`
- `admin_delete_hsr_account(hsrAccountId)` -- same deletion guard as user variant (D-24)
- `admin_batch_upsert_characters(hsrAccountId, charactersJson)` -- refused for a selected account (A142, Phase S10w below)
- `admin_batch_remove_characters(hsrAccountId, characterNamesJson)` -- same (A142)

### mod_update_hsr_account_uid(hsrAccountId, uid) -- staff UID correction (Phase S14.5s execution, A226 item 4)
`ensureModerator` (Moderator or Admin; a suspended or deleted staff member is refused by `getAuthenticatedUser`). The owner's `update_hsr_account` still takes no UID: the UID stays fixed for the owner. In `reducers/roster/rosterAdmin.ts`; no server variant (none of the file's neighbours has one).
1. `HsrAccount.id.find` (missing: "HSR account not found")
2. `validateUid(uid)` and `deriveRegion(uid)`, as `create_hsr_account` ("UID must be exactly 9 digits", "Invalid UID: first digit must be 6, 7, 8, or 9")
3. The same UID as now: no-op, nothing written
4. `ensureAccountRosterEditable(ctx, id, 'its UID cannot be changed')` (S10w, A142): refused while the account is selected in a lobby (`accountLobbyLocks`: a non-abandoned membership's `LobbyMemberAccount` row), naming the lobby's join code; since the fix pass the text says "its UID cannot be changed" (the helper's optional `what`, default "its roster cannot be edited")
4b. Fix pass (A228 item 5, D-25): refused for every staff role while a `TournamentPlayerAccount` row of the account (`by_user` of the owner, filtered on the account id) belongs to a tournament that is not Completed or Cancelled, the delete reducers' check: "Cannot change the UID of an account locked in an active tournament. Wait for the tournament to complete or be cancelled." (`UID_TOURNAMENT_LOCKED_TEXT`)
5. Update `uid` and `region` (`updateWithAudit`, actor the staff member)
6. Duplicate handling as on creation: a UID other accounts hold is allowed and flagged; `recalcDuplicateUid` runs for the old UID (its other holders may lose the flag) and for the new one
7. Log line `[ROSTER] HSR account #<id> of user #<owner>: UID <old> changed to <new> by staff user #<staff>`; no other trail (A228 item 7)

Behaviour: [contract](contract.md) "Staff UID Correction".

### Phase 12.3: rosterMutations.ts helpers and lobby guards

New file `spacetimedb/src/helpers/roster/rosterMutations.ts` exports two helpers that
centralize the "mutate characters + recompute accountRating" sequence previously
duplicated across `batch_upsert_characters`, `batch_remove_characters`, and
`migrate_roster`:

- `applyBatchUpsert(ctx, accountId, items, actingUserId)` -- validates items against
  HsrCharacter + eidolon 0..6, upserts `HsrAccountCharacter` rows via composite-PK
  delete+insert with audit columns, then calls `updateAccountRating`.
- `applyBatchRemove(ctx, accountId, names, actingUserId)` -- validates all names
  exist, deletes them, then calls `updateAccountRating`.

Both helpers take pre-validated inputs (Pitfall 5): the calling reducer owns
auth and account-ownership checks; the helper owns content validation and the
mutate+recompute sequence. `migrate_roster` previously did the mutations inline
without calling `updateAccountRating`, leaving both source and target with stale
ratings until another mutation triggered a recompute -- D-D-04 closed this latent bug.

**D-G-01 lobby guards** (defense-in-depth UX layer on top of the Phase 12.3 MMR snapshot):
Four reducers reject when the caller has an active `LobbyMemberAccount` binding:
- `set_active_hsr_account` -- WIDE predicate: rejects when the target account OR
  any of the caller's currently-active accounts is bound to a lobby.
- `batch_upsert_characters`, `batch_remove_characters` -- NARROW predicate:
  rejects when the specific target `hsrAccountId` is bound to a lobby.
- `migrate_roster` -- rejects when EITHER source or target is bound to a lobby.

All four reuse the existing `LobbyMemberAccount.by_account` index; no new index
was introduced. Error messages cite the conflicting lobby's `joinCode` (fallback:
lobby id). The guards exist for UX clarity -- the snapshot from Phase 12.3's D-A
capture already makes the MMR system correct even if every guard were bypassed
by an admin reducer.

Phase S10e execution (lobby audit #12, review F3): these guards and the two D-24 deletion
guards (`delete_hsr_account`, `admin_delete_hsr_account`) read `accountLobbyLocks(ctx,
hsrAccountId)` (`helpers/lobby/lobbyHelpers.ts`): the `by_account` rows minus those whose
`LobbyMember` row is abandoned (`abandonedAt`, A68(4)). An abandoned player's accounts are free
for their roster while the rows stay for the match (`docs/lobby/architecture.md`).

### Phase S6 execution: rating over a character set (helpers/stats/accountRating.ts, backlog #10)
- `computeRosterRating(ctx, characters)` holds the Phase 11 formula over an explicit set of `{ characterName, eidolonLevel }` (vertical mean, archetype coverage, cached or on-the-fly `maxPossible` denominator, unchanged).
- `computeAccountRating(ctx, hsrAccountId)` is the thin single-account wrapper (the account's own `HsrAccountCharacter` rows); every existing caller (`updateAccountRating`, `admin_recalculate_all_ratings`, roster mutations) gets the same number as before.
- `computeMergedAccountRating(ctx, accountIds)`: union of the accounts' rosters, per character the max eidolon across them, rated by the same formula; no accounts → 0.
- `computeLobbyMemberRating(ctx, lobbyId, userId)`: the member's `LobbyMemberAccount` selection; one account → its stored `accountRating`; several → merged. Used by `start_draft` (MMR snapshot, taken once; the `select_match_account` ratchet is gone, A69(3)). The display path (`view_my_lobby_members`) is S9.

## Phase S9b execution (DECISIONS.md A37, A40, A43, A44, A48)

- **Index `HsrAccount.is_roster_public`** (btree on `isRosterPublic`, S3 hand-off): `view_public_hsr_accounts` reads the
  public accounts through `is_roster_public.filter(true)` instead of scanning `HsrAccount`. Row unchanged: accountId,
  userId, uid, region, displayLabel, accountRating (only when `isRatingPublic`), one row per character. The owner's
  `userId` is present on purpose: a public roster is identified by the owner's choice, not an anonymous context (A37); the
  chance that a public character set fingerprints an anonymized `OpenRoster` seat is part of the A40 accepted risk
  ([../anonymous-play/contract.md](../anonymous-play/contract.md) S9b-A2).
- **`view_my_roster_visibility`** (per-sender, the lobby room's Account Selection modal and roster drawer): A40 replaces
  the D-18 override (anonymity no longer forces ClosedNoRating on opponents); self, teammates and the spectator referee
  (D-14 narrowed by A75 in S9c: a referee seated on a team is a player) see roster and rating; others follow `rosterVisibility` (OpenRoster both, ClosedWithRating rating only, ClosedNoRating
  nothing). Rows gain `joinSeq` (the member card's key); `memberUserId` and `hsrAccountId` are 0 when the member is
  hidden from the caller (`hideUserId`). Abandoned memberships of the caller are skipped.
- **`view_my_roster`** re-checked against the profile page: unchanged.

## Phase S10f execution (roster audit #5, #6)

- **`displayLabel` cap (#5).** `create_hsr_account`, `update_hsr_account`, `admin_create_hsr_account` and
  `admin_update_hsr_account` reject a trimmed label over 32 characters ("Display label cannot exceed 32 characters";
  `rosterHelpers.ts::ensureDisplayLabelLength`, the `User.displayName` limit). The label reaches the public roster views.
- **Duplicate UID after user deletion (#6).** `performUserDeletion` (`helpers/identity/userDeletionHelper.ts`) calls
  `recalcDuplicateUid` for each distinct UID of the deleted user's accounts after deleting them, as the two delete
  reducers do: the remaining holder of a UID reverts to `isDuplicateUid = false` when it is alone.

## Phase S10s execution (DECISIONS.md A122)

- **Per-user allowance (A122(4), L93).** The seven player roster writes of `reducers/roster/roster.ts`
  (`create_hsr_account`, `update_hsr_account`, `set_active_hsr_account`, `delete_hsr_account`,
  `batch_upsert_characters`, `batch_remove_characters`, `migrate_roster`) call `consumeMembershipAllowance(ctx, user.id,
  MEMBERSHIP_ACTION_TEXT)` right after `ensureVerifiedUser`: the membership bucket of `UserRateState` (20 calls per fixed
  10 s window, shared with the lobby and calendar calls; refusal `You are doing that too quickly. Please wait a
  moment.`). A rejected call consumes nothing (rollback). The `admin_*` proxies of `rosterAdmin.ts` and the cost-set
  reducers are not counted. No schema change.

## Phase S10w execution (DECISIONS.md A142)

- **A selected account is locked for the Admin tools too.** `admin_batch_upsert_characters` and
  `admin_batch_remove_characters` (`reducers/roster/rosterAdmin.ts`) call `ensureAccountRosterEditable(ctx,
  hsrAccountId)` (`helpers/lobby/lobbyHelpers.ts`) right after the account lookup, before any validation or write. It
  reads `accountLobbyLocks`, the test of the owner's `batch_upsert_characters` / `batch_remove_characters` (D-G-01,
  D-24): any `LobbyMemberAccount` row of the account in any lobby stage (Waiting included, AwaitingResult too while the
  row exists), except those of an abandoned membership (S10e review F3, kept on purpose). Refusal: "This account is
  selected in active lobby <joinCode>; its roster cannot be edited until the player's membership in that lobby ends or
  the lobby closes." (fallback `lobby #<id>`; fix pass, review F3: a player who leaves during a match is away and the
  lock stays). The lock ends when the row goes (`removeMemberRow`: leaving or removal in Waiting; `hardDeleteLobby`:
  the lobby closing) or when the membership is abandoned (A68(4)).
- **Unchanged:** `admin_delete_hsr_account` already refused a locked account (D-24, its own text); `admin_update_hsr_account`
  edits only the label and the visibility toggles, which the owner may change while selected too; `admin_create_hsr_account`
  makes an account no lobby can hold yet. There is no Admin migrate / copy reducer, and the generic table editor
  (`admin_delete_row`, `admin_bulk_upsert`) has no `HsrAccount` or `HsrAccountCharacter` case. The owner's reducers are
  unchanged.
- **Still able to change a selected account's characters:** the user deletion cascade (`performUserDeletion`, which
  deletes the user's accounts and their characters: the deletion or ban of a seated user) and `server_nuke_test_data`
  (test database only).
  The first is the remaining route the S10u sale fallback covers ([../match-session/architecture.md](../match-session/architecture.md)).
- No schema change. Tests: `spacetimedb/src/__tests__/roster/account-edit-lock.test.ts`.

## Phase S14.3s execution (DECISIONS.md A190 items 1, 3, 15)

- The roster folders also hold the team builder loadouts: the private table `UserLoadout`
  (`tables/roster/userLoadout.ts`), `save_loadout` / `delete_loadout` (`reducers/roster/userLoadouts.ts`, the file kept
  empty since S10j) and their rules (`helpers/roster/loadoutRules.ts`). Documented in
  [../loadout/architecture.md](../loadout/architecture.md); behaviour in [../loadout/contract.md](../loadout/contract.md).
- `ensureVerifiedUser(ctx, message?)` takes an optional guest refusal text; every roster caller passes none and keeps
  "Roster management requires a verified account. Link your Discord first."
- The user deletion cascade (`performUserDeletion`) deletes the user's `UserLoadout` rows after the HSR accounts, and
  `server_nuke_test_data` clears the table next to `HsrAccount`.
- S14.3s-limit (DECISIONS.md A194 item 6): the private table `UserLoadoutRate` (`tables/roster/userLoadoutRate.ts`,
  one row per user: the loadout save window) joins them. `performUserDeletion` deletes the user's row with the
  `UserLoadout` rows, and `server_nuke_test_data` clears it too. Documented in
  [../loadout/architecture.md](../loadout/architecture.md).
- S14.3c-rev (DECISIONS.md A198): `UserLoadout` gains `rev` and `firstRev`, `UserLoadoutRate` gains `revFloor`;
  `save_loadout` and `delete_loadout` take the base version `baseRev` (replacing `isNew`). Documented in
  [../loadout/architecture.md](../loadout/architecture.md).

## Phase S14.5v execution (DECISIONS.md A233 items 6, 12)

**Which account is locked, and why (A233 item 6).** New per-caller view `view_my_locked_accounts`
(`views/socialViews.ts`, next to `view_my_roster`), additive. One row per lock on one of the caller's own game accounts,
none for a free account; keyless; no `userId`, no audit columns:

| Column | Type | Meaning |
|---|---|---|
| `hsrAccountId` | u32 | the caller's account |
| `kind` | `AccountLockKind` (`Lobby` \| `Tournament`, new enum in `types/enums.ts`) | why it is locked |
| `lobbyId` | u32? | Lobby: the lobby that holds the account |
| `joinCode` | string? | Lobby: its join code (unset when the Lobby row is gone) |
| `tournamentId` | u32? | Tournament: the tournament that locks it |
| `tournamentName` | string? | Tournament: its name |

What each kind refuses (the reducers' own guards, unchanged in behaviour):

| Kind | Refused while the row exists |
|---|---|
| Lobby (`accountLobbyLocks`: a `LobbyMemberAccount` row whose membership is not abandoned; an away member still locks) | `batch_upsert_characters`, `batch_remove_characters`, `migrate_roster` from or into the account, `delete_hsr_account`, `set_active_hsr_account` to it; on the caller's **active** account also `set_active_hsr_account` to any other account; staff: `admin_batch_upsert_characters`, `admin_batch_remove_characters`, `admin_delete_hsr_account`, `mod_update_hsr_account_uid` |
| Tournament (`activeTournamentLocks`: a `TournamentPlayerAccount` row of the owner for this account whose tournament is neither Completed nor Cancelled, D-24 / D-25) | `delete_hsr_account`; staff: `admin_delete_hsr_account`, `mod_update_hsr_account_uid` |

`update_hsr_account` (the name) is never refused by a lock. The view and the reducers read the same two helpers, so the
page's mark and the refusals cannot disagree: `accountLobbyLocks` (`helpers/lobby/lobbyHelpers.ts`, as before) and the
new `activeTournamentLocks(ctx, account)` (`helpers/tournament/accountLocks.ts`), which replaces the three copies of
the tournament check in `delete_hsr_account`, `admin_delete_hsr_account` and `mod_update_hsr_account_uid` (same texts).
One Lobby row per lobby (rows of the same lobby merged), one Tournament row per tournament. The caller is resolved
through `callerUserId` (a visitor, an unmapped identity and a suspended caller get nothing). Index-only:
`UserIdentity.identity`, `HsrAccount.user_id` (at most five), `LobbyMemberAccount.by_account`,
`LobbyMember.by_lobby_and_user`, `Lobby.id`, `TournamentPlayerAccount.by_user`, `Tournament.id`; no clock. Egress: a
locked account is rare and a row is about 40 bytes; a free roster sends nothing. Tests:
`spacetimedb/src/__tests__/roster/locked-accounts-view.test.ts` (every reducer above against every row in five
scenarios: Waiting lobby, left, tournament cancelled, away mid-match, abandoned).

**A UID the user already has (A233 item 12).** `create_hsr_account` refuses a UID another of the caller's own accounts
holds, after the UID checks and before the five-account cap: "You already have a game account with this UID."
(`OWN_DUPLICATE_UID_TEXT`, `helpers/roster/rosterHelpers.ts`; the roster page's `ownDuplicate` text starts with this
sentence). The staff tools refuse the same case for the target player with "This player already has a game account
with this UID." (`PLAYER_DUPLICATE_UID_TEXT`): `admin_create_hsr_account` (orchestrator's reading: the proxy keeps the
player's rule), and `mod_update_hsr_account_uid` after its no-op check (the account's own UID stays a no-op). One
helper, `userHoldsUid(ctx, userId, uid, exceptAccountId?)` (`HsrAccount.user_id`, at most five rows). The same UID on
accounts of different users stays allowed and flagged (`recalcDuplicateUid`). Rows that already break the rule are left
as they are. Tests: `spacetimedb/src/__tests__/roster/own-duplicate-uid.test.ts`.

No table changes shape in the roster folders. Behaviour: [contract](contract.md) "Locked Accounts" and "One UID per
Player".

## Phase History

| Decision | Source | Date |
|----------|--------|------|
| 5-account cap per user | Phase 02 CONTEXT.md | 2026-02-10 |
| isDuplicateUid auto-recalculated on create/delete via recalcDuplicateUid helper | Phase 02 execution | 2026-02-10 |
| HsrAccount and HsrAccountCharacter made private (no public:true) -- clients use views only (D-20) | Phase 10.4 execution | 2026-03-29 |
| Deletion guard: blocked if LobbyMemberAccount or non-terminal TournamentPlayerAccount rows exist (D-24) | Phase 10.4 execution | 2026-03-29 |
| Archetype system: admin-managed Archetype table + HsrCharacterArchetype junction; used for diversity scoring | Phase 02 execution | 2026-02-10 |
| admin_upsert_archetype uses id.update() not name.update() -- unique index accessor lacks update() | Phase 02 execution | 2026-02-10 |
| migrate_roster copy vs move modes | Phase 02 execution | 2026-02-10 |
| Visibility: isRosterPublic / isRatingPublic; lobby/tournament can force open-roster override | Phase 02 CONTEXT.md | 2026-02-10 |
| HsrAccountLightcone cascade not yet implemented -- lightcone reducers descoped from Phase 2 | Phase 02 execution | 2026-02-10 |
| Normalized to standard template | Phase 13 normalization | 2026-04-09 |
| Phase 12.3 | Helper extraction (rosterMutations.ts with applyBatchUpsert / applyBatchRemove), migrate_roster rating-recompute fix (D-D-04 latent bug), four D-G lobby guards on set_active / batch_upsert / batch_remove / migrate_roster |
| `computeAccountRating` refactored over a character set (`computeRosterRating`) with a single-account wrapper; `computeMergedAccountRating` / `computeLobbyMemberRating` added for multi-account players | Phase S6 execution (backlog #10) | 2026-11-06 |
| `is_roster_public` index; `view_public_hsr_accounts` index-only (owner identified by choice); `view_my_roster_visibility` per A40 with `joinSeq` and masked ids | Phase S9b execution (DECISIONS.md A37, A40, A43, A44, A48) | 2026-11-08 |
| Lobby guards (D-G-01, D-24) ignore abandoned memberships (`accountLobbyLocks`) | Phase S10e execution (lobby audit #12, review F3) | 2026-11-09 |
| `displayLabel` at most 32 characters; user deletion recomputes `isDuplicateUid` | Phase S10f execution (roster audit #5, #6) | 2026-11-09 |
| Player roster writes count on the per-user membership allowance (20 calls per 10 s) | Phase S10s execution (DECISIONS.md A122) | 2026-11-10 |
| `admin_batch_upsert_characters` / `admin_batch_remove_characters` refuse an account selected in an active lobby (`ensureAccountRosterEditable` over `accountLobbyLocks`, the owner's test; abandoned memberships still skipped) | Phase S10w execution (DECISIONS.md A142) | 2026-11-10 |
| Fix pass: the Admin roster refusal says the lock lasts until the membership ends or the lobby closes (an away player stays locked) | Phase S10w execution (DECISIONS.md A142; S10w review F3) | 2026-11-10 |
| Team builder loadouts in the roster folders (`UserLoadout`, docs/loadout); `ensureVerifiedUser` optional message; deletion cascade and wipe include `UserLoadout` | Phase S14.3s execution (DECISIONS.md A190) | 2026-11-17 |
| Loadout versions: `rev`/`firstRev` on `UserLoadout`, `revFloor` on `UserLoadoutRate`, `baseRev` on both loadout reducers (docs/loadout) | Phase S14.3c-rev execution (DECISIONS.md A198) | 2026-11-17 |
| `mod_update_hsr_account_uid` (Moderator+): creation's UID checks and duplicate handling, refused for an account selected in a lobby (A142 lock), audit and log line | Phase S14.5s execution (DECISIONS.md A226 item 4) | 2026-11-18 |
| Fix pass: the UID correction is refused for an account locked by an unfinished tournament (D-25 loop); the lobby refusal names the UID; no log beyond the line | Phase S14.5s execution (DECISIONS.md A228 items 5, 7) | 2026-11-18 |
| New view `view_my_locked_accounts` (enum `AccountLockKind`): the caller's accounts a lobby or an unfinished tournament locks, from the reducers' own helpers (`accountLobbyLocks`, new `activeTournamentLocks`) | Phase S14.5v execution (DECISIONS.md A233 item 6) | 2026-11-26 |
| A UID the player already has on another account is refused by `create_hsr_account`, `admin_create_hsr_account` and `mod_update_hsr_account_uid` (`userHoldsUid`); across players unchanged | Phase S14.5v execution (DECISIONS.md A233 item 12) | 2026-11-26 |

---

*Last updated: 2026-11-26 (S14.5v)*
*Feature owner: Phase 02 / Phase 10.4 / Phase 12.3*

**Behavior specification** (acceptance scenarios, edge cases, phase history): See [contract.md](contract.md)
