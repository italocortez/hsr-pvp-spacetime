# Frontend subscriptions (carried decisions)

> Carried from the old repo. Where this conflicts with CLAUDE.md §Frontend or a page's view list in docs/frontend/pages.md (S14), those win.

Provenance: old repo `notes/v09-frontend-subscription-strategy.md` (2026-04-11), Decisions 1, 6, 9 and 10 only. Next.js file paths, route-group mechanics and the Spine / render-tier material (Decisions 2–5, 7) are dropped (A3, A17). Numbers are the old estimates; the energy budget is now 100,000 TeV/month (A16).

**Priorities, in order:** (1) bandwidth / egress, the dominant cost, (2) UX smoothness (no loading flashes, no jank during subscription bursts), (3) security (no trust in client-declared identity), (4) logical clarity of subscribe/drop lifecycles. When they conflict, bandwidth wins unless the UX cost is user-visible.

---

## Decision 1 — Public reference data delivery

Visitors open a SpacetimeDB WebSocket connection and subscribe directly to the public reference tables. There is no server-rendered data plane and no REST bridge: SpacetimeDB is the single data source for all app data, anonymous or authenticated.

| Table | ~Rows | ~Total (old estimate) |
|---|---|---|
| `hsr_character` | 82 | 31 KB (included Spine columns, now dropped by A17) |
| `hsr_lightcone` | 156 | 28 KB |
| `hsr_character_cost` | ~250 | 37 KB |
| `hsr_lightcone_cost` | ~470 | 70 KB |
| `hsr_synergy_cost` | ~200 | 24 KB |
| `cost_set` (S11a: private; read through `view_published_cost_sets`, the published rows only) | <20 | 2 KB |
| **Total** | | ~192 KB raw, ~70–100 KB on the wire |

**Measured (S14.2, test1, 2026-11-16, dev egress meter, a cold visit to `/costs`):** the rows and sizes are the client cache (rows serialized with the SDK's BSATN serializer, uncompressed); the wire figure is what the socket received, Layer 0 included.

| Source | Query | Rows | Cache size |
|---|---|---|---|
| `hsr_character` | whole table | 83 | 15.0 kB |
| `hsr_lightcone` | whole table | 156 | 30.0 kB |
| `archetype` | whole table | 12 | 0.5 kB |
| `hsr_character_archetype` | whole table | 110 | 4.4 kB |
| `view_published_cost_sets` | whole view | 0 (none published on test1) | 0 |
| `hsr_character_cost` | `cost_set_id = 0` | 498 | 34.7 kB |
| `hsr_lightcone_cost` | `cost_set_id = 0` | 936 | 65.9 kB |
| `hsr_synergy_cost` | `cost_set_id = 0` | 60 | 3.9 kB |
| **Total** | | 1,855 | 154.5 kB raw; **40.8 kB on the wire** (4 messages in, 1 out of 627 B) |

**The cost tables (user ruling 2026-11-16, S14.2):** the reference set subscribes the **default cost set** only: the three cost tables filtered on `cost_set_id = 0` (the sentinel; it has no `cost_set` row), asked for by a route that needs costs (`useReferenceSet({ costs: true })`; the costs page today, the team builder next) and then kept for the session like the rest. A **published custom set** is never part of it: the page that shows it subscribes `cost_set_id = N` for the three tables as a route subscription, dropped when the pick changes or the route is left. The queries are always disjoint (never `0 OR N`), and every reader filters cached rows by `costSetId`, because one client table holds every subscribed set. The queries are plain SQL text in `web/src/stdb/costQueries.ts` (pinned to the SDK's query builder output by a test), so a page chunk does not pull the SDK in.

**The team builder (S14.3a)** uses exactly these groups and the same custom-set route subscription (`stdb/useCustomCostSet.ts`, shared with the costs page): a cold visit to `/teambuilder` measured 41,434 B in (4 messages), 627 B out; a visit after `/costs` 0 B. It subscribes nothing else.

**Saved loadouts (S14.3c)** add one route subscription on `/teambuilder`: `SELECT * FROM view_my_loadouts` (`LOADOUTS_QUERY` in `web/src/pages/teambuilder/useLoadouts.ts`, through `useRouteSubscriptions`). It exists only while the visitor is a verified (Discord-linked) member (`useAuth().user` with `isGuest === false`, from `view_my_profile`): visitors and guests subscribe nothing new. It is dropped on route leave and on sign-out (the query list becomes empty), and replayed by the provider after a reconnect while the route is open. The view is per caller with no arguments and keyed by `slot` (rows arrive as updates); rows are read from the cache with `useRows`. Size from the backend's figures (docs/loadout/architecture.md): ten typical loadouts about 2.7 kB on first load, worst about 35 kB; each save echoes one row (an update two). Not measured yet with the dev egress meter (the browser check could not sign in).

**The profile's roster view (S14.5b3)** starts the base group (`useReferenceSet()`, no cost set; A226 R1) when its character grid first shows: only for a verified user with at least one game account. A guest, the no-account state and the profile home never start it (pinned in `RosterView.test.tsx` and `referenceSet.test.tsx`). It adds no other subscription: the roster rows are the profile frame's `view_my_roster`, read from the cache. The light cones come along unused (the group is fixed; a characters-only group is not worth a second rule, research section 2.1). Character edits are sent in batches (one upsert and one remove call per flush); each call resends the whole account from the keyless view (about 62 B raw per owned character, twice: delete and insert), so batching is the egress rule here ([pages.md](pages.md) "Profile: roster, character grid (S14.5b3)"). _S14.5w (A233 item 6): the roster view adds one route subscription of its own, `SELECT * FROM "view_my_locked_accounts"` (`MY_LOCKED_ACCOUNTS_QUERY` in `web/src/stdb/useAccountLocks.ts`, through `useRouteSubscriptions`), for a verified viewer only (a guest has no game account), dropped when the view unmounts and replayed after a reconnect while it is open. Per caller, no argument, keyless; one row per lock (about 40 B), none for a free roster; a lock starting or ending sends one row. Until the module is published the server refuses it: the hook answers nothing and the page keeps its general lobby notice (fails soft, no connection failure). Not measured yet._

**`/profile/stats` (S14.5d2)** starts the base group (`useReferenceSet()`, no cost set; A226 R1) on mount, for the characters' display names, and adds three route subscriptions of its own (`pages/profile/useStatsData.ts`), each a separate `useRouteSubscriptions` call so one failure stalls only its cards, all dropped when the view unmounts: `SELECT * FROM "view_my_player_stats"` (the tiles; the home subscribes the same query, but the home is another route and drops it first), `SELECT * FROM "view_my_character_stats"` (the four ranked charts), and `SELECT * FROM view_my_mmr_history(<page>, '<mode>')` for pages 0, 1 and 2 (the rating charts; the first argument set to use three pages of one view at once; the Mode filter replaces the set with its `GameMode` tag, old set unsubscribed first). The history is not subscribed for a guest (casual matches only, D-23). The frame's season, Elo settings and `view_my_mmr_ratings` are read from its context, not subscribed again. The views send every season (A231 item 19: the page filters to the active season). Egress (dev meter, Edge, test1, a new guest, cold load): 17.1 kB in, 1.1 kB out, mostly the base group; a heavy user's computed figures and the cost per finished match are in [pages.md](pages.md) "Profile: stats view (S14.5d2)".

**`/profile/achievements` (S14.5e)** never starts the reference set (it needs no character): one route subscription of its own (`pages/profile/useAchievementsData.ts`), dropped when the view unmounts, with two queries: `SELECT * FROM "achievement"` (every definition; public, three rows in the seed, about 357 B in the cache) and `SELECT * FROM view_user_achievements(<my user id>)` (the viewer's titles, an anonymous argument view, about 20 B a title; one argument set, the viewer's own). `achievement_criteria` is not read (no progress is shown). The worn title is Layer 0's profile row. The frame's subscriptions are reused. Egress (dev meter, Edge, test1, a new guest, cold load): 1,764 B in (6 messages), 823 B out (2); about 0.6 kB more than a cold `/profile/roster` for the same guest. The home's title card keeps its own `achievement WHERE id = <title>`: the home and the titles view are different routes, so the two never hold the table at once. _S14.5v (A233 item 21): the second query is `SELECT * FROM view_my_achievements`, a per-caller view with no argument (the row is unchanged); `view_user_achievements(<id>)` is gone and `user_achievement` is private. Egress not re-measured (same rows)._

**The player card's peek (S14.5e)** is a dialog with its own subscriptions while open, as the create dialog (S14.4c): `stdb/usePlayerCardDetails.ts` subscribes the other player's avatar row (`hsr_character WHERE name = '<avatar>'`, about 190 B) and worn title (`achievement WHERE id = <id>`, about 120 B), two separate subscriptions so a failed title does not hide the portrait, dropped on close. They may overlap a row the page holds (the viewer's own avatar row from the shell, the home's own title row); that is one row once more at most. Nothing is subscribed for a card nobody opens. Not measured: an agent has no shared matches.

**Why:** ~80 KB on the wire is smaller than one hero image; a second data plane for this volume would fragment the data model. Reference data changes only through admin reducers, rarely, and ordinary subscription updates propagate the changes with no bespoke cache invalidation.

**Notes:** the subscription is created once per session and kept regardless of auth state. Current rule (PAGE-MAP D10, CLAUDE.md): the **first route that needs** the reference set subscribes it and keeps it for the session; `/` and the profile's home view never trigger it (A226 R1: the avatar picker, the roster grid and the stats view do).

---

## Decision 6 — Subscription placement per layer

Each subscription lives at the highest layout that all its consumers share. Layouts own broad, long-lived subscriptions; pages own only entity-scoped subscriptions with parameterized filters.

| Layer | Subscriptions | Lifecycle |
|---|---|---|
| Global (app provider) | connection · `view_my_profile` (bootstrap) · `view_my_lobbies` · `view_my_suspension` (SUS2) · the public reference set (mounted on first need, see Decision 1) | app session |
| Shell (signed in) | the avatar's one `hsr_character` row (S14.5a2, below) | signed-in session |
| Authed zone | the signed-in user's own rows, through `view_my_*` views | logged-in session |
| Match zone | lobby, members, presets, active match session, through per-viewer views | lobby / draft navigation |
| Match entity | entity-scoped views (steps, results, chat for that lobby); match views only past the Waiting stage (PAGE-MAP D3) | single page mount |

**SUS2: `view_my_suspension` joins Layer 0** (`web/src/stdb/layer0.ts`, the third Layer 0 subscription). It must be global for the same reason as the profile: a suspended caller's other per-caller views answer as for a visitor, so only this view tells the app to show the suspended page ([pages.md](pages.md) "Suspended (SUS2)"). Egress: nothing for a caller who is not suspended (zero rows), one 4-byte row for a suspended one; one more subscription per session. A subscription error is a connection failure, as for the other two. Layer 0 reads the profile and the suspension together once both have applied.

**S14.5a2: the avatar's character row, for the bar's chip** (A231 item 9; `web/src/stdb/avatarCharacter.tsx`, `AvatarCharacterProvider`, mounted by `AppShell`). For a signed-in viewer (the auth store has a user: a member or a guest; nothing for a visitor or while suspended) the shell subscribes `SELECT * FROM "hsr_character" WHERE "hsr_character"."name" = '<avatar>'` through `useRouteSubscriptions`, one row, never the reference set; the bar's account chip and the profile frame read it through `useAvatarCharacter()`, so `/profile` holds one subscription to it, not two (the profile used to subscribe it itself). It is not Layer 0 (`layer0.ts` is unchanged, three queries): it follows the profile row's avatar name, a new avatar replaces the query, sign-out or a lost profile row drops it, and a subscription error leaves the initial in the chip (not a connection failure). This is one more subscription on every route for a signed-in viewer, an exception to "one subscription per table per route" only where a route also needs the table (the reference set's `hsr_character` on the picker, the team builder and the costs page overlaps it by one row, about 190 B; whether the server sends that row a second time was not measured). Egress (dev meter, Edge, test1, a guest, cold load of `/lobbies`): 803 B in (3 messages), 235 B out (2), the avatar row about 192 B of the cache (BSATN); the meter does not split per query.

**S14.4p: `/` has one route subscription, the public `partner_server` table** (`web/src/pages/landing/usePartnerServers.ts`, `SELECT * FROM "partner_server"`, the SQL text `toSql(tables.partnerServer)` writes, pinned in `LandingPage.test.tsx`). One subscription through `useRouteSubscriptions`, unsubscribed when the landing page unmounts (another route, or `/?login=1`); no reference set (`/` still never starts it). A table, not a view: it is public reference-like data, the same for every viewer, at most 12 rows of a name, an invite code, a line of text and two numbers (a few hundred bytes at most; zero rows today). A connection without the table handle (the earlier steps' test doubles) subscribes nothing, as Layer 0 does for the suspension view. A subscription error (test1 has no such table until the module is published) leaves the block hidden; it is not a connection failure. Egress (dev meter, Edge, test1 with the old module, visitor, cold load of `/`): 626 B in (2 messages), 194 B out (1 message), cache 0 rows; S14.4a measured 495 to 516 B in and 147 B out for the same load (the difference was not split per query; the dev meter counts per route, not per subscription). The partner icons come from Discord, not SpacetimeDB (no egress here; [hosting.md](hosting.md#content-security-policy)).

**S14.4c: the create dialog and the lobby placeholder.** The landing page's create dialog subscribes `view_published_cost_sets` and `view_lobby_presets` while it is open, through `useRouteSubscriptions` in the dialog (`web/src/pages/create-lobby/createLobbyQueries.ts`, plain SQL pinned to `toSql` in `createLobbyQueries.test.ts`), dropped when it closes; `/` itself still subscribes Layer 0 and `partner_server` only, and never the reference set. The cost set query is the reference set's own text, so a session that already holds the reference set shares the rows (a second subscription to the same query costs nothing extra). Measured on test1 (no published cost sets, the system preset only): +477 B in, +236 B out per open. The lobby placeholder at `/lobby/$lobbyId` reads its lobby from Layer 0's `view_my_lobbies` (now kept in `web/src/stdb/myLobbies.ts`, SDK-free, with a flag for the view's first result) and subscribes `view_my_lobby_members` for the host's name (one row per member of the viewer's lobbies; 83 B for a lobby of one), dropped on leaving the page; the lobby room (S14.7) takes this over.

**`view_my_profile` is global** because it is how the client discovers whether it is authenticated: it cannot be gated on being authenticated. The view filters by `ctx.sender`, so anonymous identities get 0 rows (effectively free) and signed-in identities get 1 row.

**Superseded:** the old decision subscribed the full `user` table for every signed-in client (cross-user names, avatars, calendars). PAGE-MAP D2 / A44(1) replace it: no page except the admin Users tab subscribes `User`; names and avatars are denormalized into the views that need them; exact lookups go through `view_user_by_username(username)`. _Since S14.5a2 the web's "is this username taken" check uses `view_username_taken(username)` (A231 item 5); the web no longer subscribes `view_user_by_username`. Since S14.5v the view is removed (A233 item 22); the calendar's exact lookup gets its own signed-in view with the calendar page._

**Historical tables** (match results, MMR history, match-session history) grow without bound overall but are bounded per user: they are served only through self-scoped `view_my_*` views on the profile page, never at a layout level and never cross-user (A37).

**Asset delivery is a separate budget:** portraits and other images come from the image CDN (UploadThing), not from SpacetimeDB egress.

**Energy:** model changes with `tools/energy-model.js` (`node tools/energy-model.js` for the three presets side by side, `--scenario today|growth|worst` for one in detail; `--help` names every input and its source) and keep its subscription assumptions in line with the placement above. If real usage approaches the ceiling, shed subscription weight first; there is no paid plan (A41). _ENG1 (2026-11-26): the corrected model takes its session egress from the cold loads measured above. On its numbers the subscriptions are small (about 20 kB a session; session loads and reconnects about 60 TeV a month at 900 matches, 0.06% of the budget); the largest item is the `broadcast_cursor` reducer calls, then the cursor events' egress, so the cursor send rate is the first lever (decided with the lobby room and match page, ROADMAP S14.7)._

---

## Decision 9 — Reference subscriptions stay on; gated panels use `useTable` `enabled`

> **Partly replaced by A173 (2026-11-13).** Pages do not use the SDK's `useTable`. The reference set still stays on for the session; a gated panel gates its subscription through the repo's own hooks in `web/src/stdb/` (`useRouteSubscriptions`, `useRows`). The `useTable` notes below are kept as history.

Once mounted, the reference-data subscriptions stay on for the session, with no `enabled` prop: portrait warmup and page hydration depend on that data being live, and gating it would bring back the "first frame missing portraits" bug. Gated UI panels (admin tabs, modals) pass `{ enabled: <boolean> }` in the second argument of `useTable`.

**Why gated panels:** a hidden-but-mounted panel (for example the admin `User` tab kept mounted with `display: none`) would otherwise keep its subscription alive; gating recovers that egress.

**Notes:**
- `enabled` lives in the second-argument object next to `onInsert` / `onDelete` / `onUpdate`; it is not a third argument (verified on the old SDK's `useTable.d.ts`; re-verify after M1).
- `true → false` tears the subscription down; `false → true` re-establishes it.
- For a dynamic table accessor (an admin table explorer), `enabled` gates whichever table is selected; switching the key while enabled swaps subscriptions.

---

## Decision 10 — Reducer calls in React components use `useReducer(reducers.X)`

> **Replaced by A173 (2026-11-13).** Pages call reducers through `useReducerCall` in `web/src/stdb/`, which refuses at once when there is no connection instead of queueing. The text below is kept as history.

Inside React components or hooks, use `const callX = useReducer(reducers.X)` and call `callX(args)`. The hook returns a stable, typed, Promise-returning callback that queues until the connection is ready, which removes the per-site connection null-check and its readiness race.

**Why:** the old `getConnection()` / null-check pattern raced during connection setup (a click before the handshake silently did nothing or showed a "not connected" error). The queued Promise dispatches once connected and resolves or rejects once; the typed callback also removes the loose `as any` reducer accessor casts.

**Notes:**
- `.catch()` is the project's error pattern (see `docs/research/legacy-decisions.md`, v0.5 conventions); no `_then()` callbacks.
- For try/finally state (for example `setIsSubmitting`), chain `.then()/.catch()/.finally()`.
- Empty-parameter reducers are called as `callX()`, not `callX({})`: the SDK collapses the parameter type to `[]` and `{}` is a type error.
- `useProcedure(procedures.X)` is the equivalent hook for procedures; the module defines none today.
- Server-side code (the auth function) is not React and calls the connection's reducers directly.
