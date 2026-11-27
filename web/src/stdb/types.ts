import type {
    AccountRatingConfig,
    Achievement,
    Archetype,
    CostSet,
    EloConfig,
    HsrCharacter,
    HsrCharacterArchetype,
    HsrCharacterCost,
    HsrLightcone,
    HsrLightconeCost,
    HsrSynergyCost,
    LobbyMemberViewRow,
    LobbyPresetViewRow,
    MmrHistory,
    MyCharacterStatRow,
    MyLinkRequestRow,
    MyLoadoutRow,
    MyLobbyListRow,
    MyLockedAccountRow,
    MyMmrRatingRow,
    MyPlayerStatRow,
    MyProfileRow,
    MyRosterAccountRow,
    MySuspensionRow,
    PartnerServer,
    PlayerCardRow,
    Season,
    UserAchievementViewRow,
    UsernameTakenRow,
} from '@bindings/types';
import type { CreateLobbyParams } from '@bindings/types/reducers';

/*
 * The slice of the SDK connection this app uses, as plain structural types. The generated
 * `DbConnection` satisfies them; `web/src/test/mockConnection.ts` implements them for tests, so
 * no test needs a socket. Keep this list to what the code below actually calls.
 */

/** A subscription handle: kept by whoever subscribed, unsubscribed on leave. */
export interface SubscriptionHandleLike {
    unsubscribe(): void;
    isEnded(): boolean;
}

/** `conn.subscriptionBuilder()`: SQL strings only (`toSql(tables.x)` for the query builder). */
export interface SubscriptionBuilderLike {
    onApplied(cb: () => void): SubscriptionBuilderLike;
    onError(cb: (ctx: unknown, error?: Error) => void): SubscriptionBuilderLike;
    subscribe(query: string): SubscriptionHandleLike;
}

type RowCallback<Row> = (ctx: unknown, row: Row) => void;
type UpdateCallback<Row> = (ctx: unknown, oldRow: Row, newRow: Row) => void;

/** A client-cache table handle (`conn.db.x`) with a primary key (so `onUpdate` exists). */
export interface TableLike<Row> {
    iter(): Iterable<Row>;
    onInsert(cb: RowCallback<Row>): void;
    removeOnInsert(cb: RowCallback<Row>): void;
    onDelete(cb: RowCallback<Row>): void;
    removeOnDelete(cb: RowCallback<Row>): void;
    onUpdate(cb: UpdateCallback<Row>): void;
    removeOnUpdate(cb: UpdateCallback<Row>): void;
}

/** A client-cache table handle without a primary key (insert and delete only). */
export type KeylessTableLike<Row> = Omit<TableLike<Row>, 'onUpdate' | 'removeOnUpdate'>;

/**
 * The reducers the app calls (`conn.reducers`, generated). M5b: the sign-in flow. Each returns a
 * promise that rejects with the module's refusal text.
 */
export interface ReducersLike {
    /** The generated connection takes an empty object here (the SDK hook would take none). */
    loginAsGuest(params: Record<string, never>): Promise<void>;
    requestLinkCode(args: { clientNonce: string }): Promise<void>;
    confirmLink(args: { confirmToken: string }): Promise<void>;
}

/**
 * S14.3c: the team builder's loadout reducers (docs/loadout/contract.md). Kept apart from
 * `ReducersLike` and optional on the connection, so the test doubles of the earlier steps
 * (`test/mockSignIn.ts` maps every `ReducersLike` key) still fit. S14.3c-rev (A198): both
 * state the version they are based on (`baseRev`, 0 creates).
 */
export interface LoadoutReducersLike {
    saveLoadout(args: {
        slot: number;
        baseRev: number;
        name: string;
        note: string;
        code: string;
    }): Promise<void>;
    deleteLoadout(args: { slot: number; baseRev: number }): Promise<void>;
}

/**
 * S14.4c: creating a lobby (the landing page's create dialog) and leaving it (the lobby placeholder). Optional on the
 * connection as the loadout reducers. The arguments are `CreateLobbyParams` of the bindings; the form builds them with
 * `toCreateLobbyArgs` (`shared/lobby-rules/lobbySettings.ts`).
 */
export interface LobbyReducersLike {
    createLobby(args: CreateLobbyParams): Promise<void>;
    leaveLobby(args: { lobbyId: number }): Promise<void>;
}

/**
 * S14.5a: the profile's own edits (docs/auth/architecture.md, `profile.ts`): the display name, the username (verified
 * users), the avatar character, and deleting the account. Optional on the connection as the loadout reducers.
 */
export interface ProfileReducersLike {
    updateDisplayName(args: { newDisplayName: string }): Promise<void>;
    updateUsername(args: { newUsername: string }): Promise<void>;
    updateAvatar(args: { characterName: string }): Promise<void>;
    deleteMyAccount(params: Record<string, never>): Promise<void>;
}

/**
 * S14.5b1: the owner's game account and roster reducers (docs/roster/architecture.md, `reducers/roster/roster.ts`),
 * for the profile's roster view. Optional on the connection as the loadout reducers. Every one is verified-only and
 * draws on the shared allowance of 20 calls per 10 s. `updateHsrAccount` takes the privacy flags back unchanged
 * (A226 R5); the batch reducers take JSON the page builds: `[{ characterName, eidolonLevel }]` and `[name]`, never
 * empty. `migrateRoster` is called with `mode: 'copy'` only (A231 item 15).
 */
export interface RosterReducersLike {
    createHsrAccount(args: { uid: string; displayLabel: string }): Promise<void>;
    updateHsrAccount(args: {
        hsrAccountId: number;
        displayLabel: string;
        isRosterPublic: boolean;
        isRatingPublic: boolean;
    }): Promise<void>;
    setActiveHsrAccount(args: { hsrAccountId: number }): Promise<void>;
    deleteHsrAccount(args: { hsrAccountId: number }): Promise<void>;
    batchUpsertCharacters(args: { hsrAccountId: number; charactersJson: string }): Promise<void>;
    batchRemoveCharacters(args: {
        hsrAccountId: number;
        characterNamesJson: string;
    }): Promise<void>;
    migrateRoster(args: {
        sourceAccountId: number;
        targetAccountId: number;
        mode: 'copy';
    }): Promise<void>;
}

/**
 * S14.5e: wearing a title (docs/achievements/contract.md `set_displayed_achievement`). The page sets its own only:
 * `targetUserId` is left out; `achievementId` undefined clears the title. Optional on the connection as the others.
 */
export interface AchievementReducersLike {
    setDisplayedAchievement(args: {
        targetUserId: number | undefined;
        achievementId: number | undefined;
    }): Promise<void>;
}

/** Every reducer the app may find on the connection. */
export type AppReducersLike = ReducersLike &
    Partial<LoadoutReducersLike> &
    Partial<LobbyReducersLike> &
    Partial<ProfileReducersLike> &
    Partial<RosterReducersLike> &
    Partial<AchievementReducersLike>;

export interface StdbConnectionLike {
    subscriptionBuilder(): SubscriptionBuilderLike;
    /**
     * Optional so the test double of the earlier steps (`test/mockConnection.ts`) still fits; the
     * generated connection always has it. `useReducerCall` treats a missing one as not connected.
     */
    reducers?: AppReducersLike;
    /** Closes the connection for good (the provider's manager then waits for a Retry). */
    disconnect(): void;
    db: {
        viewMyProfile: TableLike<MyProfileRow>;
        viewMyLobbies: TableLike<MyLobbyListRow>;
        hsrCharacter: TableLike<HsrCharacter>;
        hsrLightcone: TableLike<HsrLightcone>;
        archetype: TableLike<Archetype>;
        hsrCharacterArchetype: KeylessTableLike<HsrCharacterArchetype>;
        viewPublishedCostSets: TableLike<CostSet>;
        /** M5b: keyless (no primary key): a replaced row arrives as an insert plus a delete. Optional as `reducers`. */
        viewMyLinkRequest?: KeylessTableLike<MyLinkRequestRow>;
        /*
         * S14.2: the three cost tables. Their composite primary keys are not engine keys (no
         * constraint in the bindings), so they are typed keyless; `hsr_synergy_cost` has an `id`
         * key, and readers also listen to `onUpdate` where the handle has it. Optional as
         * `reducers`, so the test doubles of the earlier steps still fit.
         */
        hsrCharacterCost?: KeylessTableLike<HsrCharacterCost>;
        hsrLightconeCost?: KeylessTableLike<HsrLightconeCost>;
        hsrSynergyCost?: KeylessTableLike<HsrSynergyCost>;
        /** S14.3c: the member's own loadouts; keyed by `slot` (so `onUpdate`). Optional as `reducers`. */
        viewMyLoadouts?: TableLike<MyLoadoutRow>;
        /**
         * SUS2: one row while the viewer's account is suspended (Layer 0); keyed by `userId`.
         * Optional as `reducers`, so the test doubles of the earlier steps still fit; the
         * generated connection always has it.
         */
        viewMySuspension?: TableLike<MySuspensionRow>;
        /**
         * S14.4p: the partnered Discord servers (public table, keyed by `id`), a route subscription of `/`.
         * Optional as `reducers`, so the test doubles of the earlier steps still fit.
         */
        partnerServer?: TableLike<PartnerServer>;
        /**
         * S14.4c: the system preset and the viewer's own presets (keyed by `id`), subscribed while the create dialog
         * is open; and the members of the viewer's lobbies (keyed by `memberKey`), subscribed by the lobby
         * placeholder. Optional as `reducers`, so the test doubles of the earlier steps still fit.
         */
        viewLobbyPresets?: TableLike<LobbyPresetViewRow>;
        viewMyLobbyMembers?: TableLike<LobbyMemberViewRow>;
        /*
         * S14.5a: the profile page. Per-caller views (no primary key in the bindings, so typed keyless; the player
         * cards carry a key, `relation`), the public rows it filters (season, the Elo and account rating settings,
         * one achievement), and the "taken" check (`view_username_taken`, a per-caller argument view, S14.5a2).
         * Optional as `reducers`, so the test doubles of the earlier steps still fit.
         */
        viewMyMmrRatings?: KeylessTableLike<MyMmrRatingRow>;
        viewMyPlayerStats?: KeylessTableLike<MyPlayerStatRow>;
        /** S14.5d2: the stats view's character rows and rating history (argument view, three pages). Keyless. */
        viewMyCharacterStats?: KeylessTableLike<MyCharacterStatRow>;
        viewMyMmrHistory?: KeylessTableLike<MmrHistory>;
        viewMyRoster?: KeylessTableLike<MyRosterAccountRow>;
        viewMyPlayerCards?: KeylessTableLike<PlayerCardRow>;
        viewUsernameTaken?: KeylessTableLike<UsernameTakenRow>;
        season?: TableLike<Season>;
        eloConfigTable?: TableLike<EloConfig>;
        accountRatingConfig?: TableLike<AccountRatingConfig>;
        achievement?: TableLike<Achievement>;
        /** S14.5e, S14.5v (A233 item 21): the viewer's own titles (`view_my_achievements`, no argument; keyless). */
        viewMyAchievements?: KeylessTableLike<UserAchievementViewRow>;
        /**
         * S14.5w (A233 item 6): which of the viewer's game accounts a lobby or an unfinished tournament locks
         * (`view_my_locked_accounts`, per caller, no argument; keyless). Not on the live test database until the module
         * is published: the roster then falls back to its general lobby notice.
         */
        viewMyLockedAccounts?: KeylessTableLike<MyLockedAccountRow>;
    };
}
