import type { MyLobbyListRow } from '@bindings/types';
import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider,
} from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type AuthSnapshot, setAuthSnapshot } from '@/auth/authStore';
import type { AccountLocks } from '@/lib/accountLocks';
import { type GameAccount, regionOfUid } from '@/lib/gameAccounts';
import { createRosterEditStore, type RosterTransport } from '@/lib/rosterEditStore';
import { ROSTER_REFUSAL, type UpsertItem } from '@/lib/rosterEdits';
import {
    RosterAccountsPanel,
    type RosterActions,
    type RosterLobby,
    type RosterPanelState,
} from '@/pages/profile/RosterAccountsPanel';
import { RosterCharacterGrid } from '@/pages/profile/RosterCharacterGrid';
import { copyUnsavedText, useRosterEditing } from '@/pages/profile/useRosterEditing';
import { AppShell } from '@/shell/AppShell';
import { setConnectionStatus } from '@/stdb/connectionStatus';
import { setMyLobbies } from '@/stdb/myLobbies';
import { NotConnectedError } from '@/stdb/useReducerCall';
import styles from './RosterDemo.module.css';
import { DEMO_ARCHETYPES, DEMO_CHARACTERS } from './rosterDemoData';

/*
 * Dev only (S14.5b2, S14.5b3): the roster view with made-up accounts, for the states a verified session would show (no
 * Discord sign-in is possible for an agent) and the look questions. Opened at `/dev/roster` on the dev server: main.tsx
 * renders it in place of the app behind `import.meta.env.DEV`, so a production build drops it (its marker
 * `hsr-dev-roster-demo` must not appear in web/dist, check:patterns gate 3). No connection, no subscription; the
 * account actions change the fixture in memory after a short wait, and in the lobby states they answer with the
 * module's refusals. A memory router gives the panel's links their context.
 *
 * The character grid runs on its own save queue (the real `createRosterEditStore`) with a fake transport, so the queue
 * can be watched without a database: a batch lands after a short wait and changes the fixture's rows (the rating moves
 * by a made-up rule, 10 per character and 5 per eidolon, the mockup's; the app never computes a rating). The grid
 * states start with one edit (Firefly to E3 on the shown account) and show what the queue does with it.
 *
 * Address parameters: `state` = three (default) | many (60 owned) | waiting | saved | saving (a call that never
 * returns) | paused (every call refused as too quick) | offline (no connection) | refused (a lobby lock refusal, no
 * notice) | locked (the same in a lobby, with the fallback notice: `view_my_locked_accounts` not answered) | locks
 * (S14.5w, A233 item 6: the view answered; the active account is in lobby K7QX2, the second is registered in a
 * tournament) | servererror (every call fails with an `InternalError`, fix pass M2) | empty | full | long | lobby |
 * lobbyEmpty | guest | loading | failed; `chars` = loading | failed (the characters); `delay` = the fake call's time
 * in ms (default 450; e.g. 4000 to make edits during a flight, fix pass S1, or to watch the sticky save line while
 * scrolled, S5); `shell=1` puts the fixture inside the real app shell, `pill=1` adds its reconnecting line, `guest=1`
 * signs the bar in as a guest (with a lobby state: a guest in lobby K7QX2, whose Sign out waits) (`prepareShell`). The look switches of S14.5b2 and S14.5b3 are gone (A233 items 7 to 11). Example:
 * `/dev/roster?state=locks`, `/dev/roster?state=many&delay=4000`, `/dev/roster?state=locked&shell=1&pill=1`. The rows
 * of a landed call are in the fixture's cache before the call resolves and on screen one render later, as in the app;
 * the queue reads the cache (second review S1).
 */

const DEMO_MARK = 'hsr-dev-roster-demo';

const STATES = [
    'three',
    'many',
    'waiting',
    'saved',
    'saving',
    'paused',
    'offline',
    'refused',
    'locked',
    'locks',
    'servererror',
    'empty',
    'full',
    'long',
    'lobby',
    'lobbyEmpty',
    'guest',
    'loading',
    'failed',
] as const;
type DemoState = (typeof STATES)[number];

/** States that start with one edit, to show what the queue does with it. */
const STARTS_WITH_EDIT: readonly DemoState[] = [
    'waiting',
    'saved',
    'saving',
    'paused',
    'offline',
    'refused',
    'locked',
    'servererror',
];

/** 32 characters with no space (the longest name, A231 item 17; review M4). */
const LONG_NAME = 'TrailblazerMainAccountEuropeNo01';

const WAIT_MS = 450;
const wait = (ms = WAIT_MS) => new Promise((resolve) => setTimeout(resolve, ms));

/** The module's refusal shape: the app reads refusals by the error's name. */
class DemoSenderError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SenderError';
    }
}

/** The SDK's server failure shape (read by name, as the app does). */
class DemoInternalError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'InternalError';
    }
}

/** The fixture's made-up rating (the mockup's): 10 per character, 5 per eidolon. Not the module's formula. */
function demoRating(characters: ReadonlyMap<string, number>): number {
    let total = 0;
    for (const level of characters.values()) total += 10 + 5 * level;
    return total;
}

function account(
    id: number,
    label: string,
    uid: string,
    characters: Record<string, number>,
    extra: Partial<GameAccount> = {},
): GameAccount {
    const map = new Map(Object.entries(characters));
    return {
        id,
        label,
        uid,
        region: regionOfUid(uid) ?? 'America',
        isActive: false,
        isRosterPublic: false,
        isRatingPublic: false,
        isDuplicateUid: false,
        rating: demoRating(map),
        characters: map,
        ...extra,
    };
}

function fixture(state: DemoState): GameAccount[] {
    if (
        state === 'empty' ||
        state === 'lobbyEmpty' ||
        state === 'guest' ||
        state === 'loading' ||
        state === 'failed'
    ) {
        return [];
    }
    const main =
        state === 'many'
            ? Object.fromEntries(DEMO_CHARACTERS.slice(0, 60).map((c, i) => [c.name, i % 7]))
            : {
                  firefly: 2,
                  ruanmei: 1,
                  bronya: 0,
                  aventurine: 1,
                  kafka: 6,
                  acheron: 0,
                  robin: 0,
                  huohuo: 0,
              };
    const three = [
        account(1, 'Nathyron', '700124588', main, { isActive: true }),
        account(
            2,
            'Nathyron ALT',
            '810337921',
            { feixiao: 0, jingliu: 2, pela: 6, gallagher: 6, kafka: 2 },
            { isDuplicateUid: true },
        ),
        account(3, 'America main', '600551234', {}),
    ];
    if (state !== 'full' && state !== 'long') return three;
    if (state === 'long') {
        three[0] = { ...three[0], label: LONG_NAME } as GameAccount;
        three[1] = { ...three[1], label: 'Second account with a long name' } as GameAccount;
    }
    return [
        ...three,
        account(4, 'Old EU', '711900456', { himeko: 1, welt: 0 }),
        account(5, 'Asia spare', '899001122', { yanqing: 0 }),
    ];
}

const LOBBY_REFUSALS = {
    setActive:
        'Cannot change your active account while you have an account selected in lobby K7QX2. Leave the lobby first.',
    remove: 'Cannot delete an account that is selected in an active lobby. Leave the lobby first.',
    copy: 'Cannot migrate characters to this account while you have an account selected in lobby K7QX2. Leave the lobby first.',
    edit: 'Cannot edit characters on this account while you have an account selected in lobby K7QX2. Leave the lobby first.',
};

/** `state=locks`: what `view_my_locked_accounts` would send, grouped (`accountLocksFromRows`). */
const DEMO_LOCKS: AccountLocks = new Map([
    [1, [{ kind: 'lobby', lobbyId: 42, joinCode: 'K7QX2' }]],
    [2, [{ kind: 'tournament', tournamentId: 7, name: 'Spring Cup' }]],
]);

function readParams() {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('state') ?? 'three';
    const state = (STATES as readonly string[]).includes(raw) ? (raw as DemoState) : 'three';
    const chars = params.get('chars');
    const delay = Number(params.get('delay'));
    return {
        state,
        shell: params.get('shell') === '1',
        delay: Number.isFinite(delay) && delay > 0 ? Math.min(delay, 60_000) : WAIT_MS,
        chars: chars === 'loading' || chars === 'failed' ? chars : ('ready' as const),
    };
}

function DemoBody() {
    const { state, chars, delay, shell } = useMemo(readParams, []);
    const [accounts, setAccountsState] = useState<GameAccount[]>(() => fixture(state));
    // The fixture's "cache": changed at once (a landed call's rows are in it before the call resolves, as in the
    // SDK), shown a render later. The queue reads it through `readAccounts` (second review S1).
    const rowsRef = useRef(accounts);
    const setAccounts = (change: (list: GameAccount[]) => GameAccount[]) => {
        rowsRef.current = change(rowsRef.current);
        setAccountsState(rowsRef.current);
    };
    const readAccounts = useCallback(() => rowsRef.current, []);
    const inLobby =
        state === 'lobby' || state === 'lobbyEmpty' || state === 'locked' || state === 'locks';
    const lobby: RosterLobby | undefined = inLobby ? { id: 42, code: 'K7QX2' } : undefined;
    // The view's answer only in `state=locks`; elsewhere it has not answered (the fallback notice in the lobby states).
    const locks = state === 'locks' ? DEMO_LOCKS : undefined;

    // The fake transport: lands after a short wait and changes the fixture's rows, or answers as the state asks.
    const [store] = useState(() => {
        const apply = (id: number, change: (m: Map<string, number>) => void) =>
            setAccounts((list) =>
                list.map((a) => {
                    if (a.id !== id) return a;
                    const characters = new Map(a.characters);
                    change(characters);
                    return { ...a, characters, rating: demoRating(characters) };
                }),
            );
        const answer = async (): Promise<void> => {
            if (state === 'saving') return new Promise<void>(() => {});
            await wait(delay);
            if (state === 'paused') throw new DemoSenderError(ROSTER_REFUSAL.tooFast);
            if (state === 'offline') throw new NotConnectedError();
            if (state === 'refused' || state === 'locked')
                throw new DemoSenderError(LOBBY_REFUSALS.edit);
            if (state === 'servererror') throw new DemoInternalError('out of energy');
        };
        const transport: RosterTransport = {
            upsert: async (id, items: readonly UpsertItem[]) => {
                await answer();
                apply(id, (m) => {
                    for (const item of items) m.set(item.characterName, item.eidolonLevel);
                });
            },
            remove: async (id, names) => {
                await answer();
                apply(id, (m) => {
                    for (const name of names) m.delete(name);
                });
            },
        };
        return createRosterEditStore({ transport });
    });
    const editing = useRosterEditing(store, accounts, true, readAccounts);

    // The grid states start with one edit (StrictMode runs effects twice: once only).
    const started = useRef(false);
    useEffect(() => {
        if (started.current || !STARTS_WITH_EDIT.includes(state)) return;
        started.current = true;
        // After the first server rows reach the queue.
        queueMicrotask(() => {
            store.edit(1, 'firefly', 3);
            if (state !== 'waiting') store.flush(1);
        });
    }, [state, store]);

    const actions: RosterActions = {
        create: async (uid, name) => {
            await wait();
            setAccounts((list) => {
                const id = Math.max(0, ...list.map((a) => a.id)) + 1;
                return [
                    ...list,
                    account(
                        id,
                        name || `Account ${list.length + 1}`,
                        uid,
                        {},
                        {
                            isActive: list.length === 0,
                        },
                    ),
                ];
            });
            return null;
        },
        rename: async (target, name) => {
            await wait();
            setAccounts((list) =>
                list.map((a) => (a.id === target.id ? { ...a, label: name } : a)),
            );
            return null;
        },
        setActive: async (target) => {
            await wait();
            if (inLobby && state !== 'locks') return LOBBY_REFUSALS.setActive;
            setAccounts((list) => list.map((a) => ({ ...a, isActive: a.id === target.id })));
            return null;
        },
        remove: async (target) => {
            await wait();
            if (inLobby && target.isActive) return LOBBY_REFUSALS.remove;
            setAccounts((list) => {
                const rest = list.filter((a) => a.id !== target.id);
                if (target.isActive && rest[0]) rest[0] = { ...rest[0], isActive: true };
                return rest;
            });
            return null;
        },
        copy: async (source, target) => {
            if (!(await editing.flushAndWait([source.id, target.id], 10_000)))
                return copyUnsavedText(store.getState(), source, target);
            await wait();
            if (inLobby && state !== 'locks') return LOBBY_REFUSALS.copy;
            setAccounts((list) =>
                list.map((a) => {
                    if (a.id !== target.id) return a;
                    const characters = new Map([...a.characters, ...source.characters]);
                    return { ...a, characters, rating: demoRating(characters) };
                }),
            );
            return null;
        },
    };

    const panelState: RosterPanelState =
        state === 'guest' || state === 'loading' || state === 'failed' ? state : 'ready';
    // Inside the real shell, its `main` is the one landmark.
    const Main = shell ? 'div' : 'main';

    const page = (
        <div className={styles.demo} data-demo={DEMO_MARK}>
            <header className={styles.head}>
                <p className={styles.kicker}>Dev only · S14.5b3 fixture</p>
                <h1 className={styles.title}>Roster: game accounts and characters</h1>
                <nav className={styles.nav} aria-label="Fixture states">
                    {STATES.map((s) => (
                        <a
                            key={s}
                            href={`?state=${s}${keptQuery()}`}
                            aria-current={s === state ? 'page' : undefined}
                        >
                            {s}
                        </a>
                    ))}
                </nav>
            </header>
            <Main className={styles.main}>
                <RosterAccountsPanel
                    state={panelState}
                    accounts={editing.accounts}
                    ratingConfig={undefined}
                    lobby={lobby}
                    locks={locks}
                    actions={actions}
                    onLinkDiscord={() => {}}
                    pendingIds={editing.pendingIds}
                    onSwitchAccount={(from) => {
                        editing.flush(from.id);
                        editing.dismissRefusal(from.id);
                    }}
                    grid={(shown, lock) => (
                        <RosterCharacterGrid
                            account={shown}
                            lock={lock}
                            characters={chars === 'loading' ? [] : DEMO_CHARACTERS}
                            dataState={chars}
                            archetypeNames={DEMO_ARCHETYPES}
                            archetypesReady={chars === 'ready'}
                            status={editing.statusOf(shown.id)}
                            now={store.now}
                            onChange={editing.set}
                            onChangeMany={editing.setMany}
                            restoreLevelOf={editing.restoreLevelOf}
                            onRetrySave={editing.retry}
                            onRetry={() => {}}
                        />
                    )}
                />
            </Main>
        </div>
    );
    return shell ? <AppShell>{page}</AppShell> : page;
}

/** The parameters a state link keeps (the characters' state). */
function keptQuery(): string {
    const chars = new URLSearchParams(window.location.search).get('chars');
    return chars ? `&chars=${chars}` : '';
}

// An index route so `/` is a match and not a "not found" (the shell would render it as a splash, `shell=1`).
const rootRoute = createRootRoute({ component: DemoBody });
const router = createRouter({
    routeTree: rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: '/' })]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
});

/**
 * `shell=1`: the real app shell around the fixture (bar, reconnecting line, the shell's `main` with its 56px offset),
 * as a signed-in viewer, so the grid's sticky head can be checked under the bar; `pill=1` adds the reconnecting line
 * (after its 2 s delay). No connection is made: only the shell's stores are set.
 */
function prepareShell(): void {
    const params = new URLSearchParams(window.location.search);
    if (params.get('shell') !== '1') return;
    // S14.5w: `guest=1` signs the bar in as a guest (the phone chip, the guest's sign-out); in a lobby state the
    // viewer's lobby is K7QX2 (Layer 0's store), so a guest's Sign out says to leave it first (A233 item 1).
    const guest = params.get('guest') === '1';
    setAuthSnapshot({
        ready: true,
        user: {
            id: 1,
            role: { tag: 'User' } as NonNullable<AuthSnapshot['user']>['role'],
            isGuest: guest,
            displayName: guest ? 'guest_0a1b2c3d' : 'Nathyron',
        },
    });
    const state = params.get('state') ?? '';
    // The lobbies view has answered (no lobby outside the lobby states): a guest's Sign out shows its normal form, or,
    // with `pill=1` (reconnecting), says the lobby state is being checked (fix pass M2).
    setMyLobbies(
        ['lobby', 'lobbyEmpty', 'locked', 'locks'].includes(state)
            ? [
                  {
                      id: 42,
                      joinCode: 'K7QX2',
                      name: 'Scrim',
                      stage: { tag: 'Waiting' },
                      isAway: false,
                  } as MyLobbyListRow,
              ]
            : [],
        true,
    );
    setConnectionStatus(
        params.get('pill') === '1'
            ? { state: 'reconnecting', reason: 'fixture' }
            : { state: 'connected' },
    );
}

export default function RosterDemo() {
    useState(prepareShell);
    // The app's registered router type is not this one; the demo needs only the context.
    return <RouterProvider router={router as never} />;
}
