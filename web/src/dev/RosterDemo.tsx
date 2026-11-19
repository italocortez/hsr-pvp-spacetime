import {
    createMemoryHistory,
    createRootRoute,
    createRouter,
    RouterProvider,
} from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { type GameAccount, regionOfUid } from '@/lib/gameAccounts';
import {
    RosterAccountsPanel,
    type RosterActions,
    type RosterLobby,
    type RosterPanelState,
} from '@/pages/profile/RosterAccountsPanel';
import { rosterVariantsOf } from '@/pages/profile/rosterVariants';
import styles from './RosterDemo.module.css';

/*
 * Dev only (S14.5b2): the roster view's game accounts panel with made-up accounts, for the states a verified session
 * would show (no Discord sign-in is possible for an agent) and the three look questions. Opened at `/dev/roster` on the
 * dev server: main.tsx renders it in place of the app behind `import.meta.env.DEV`, so a production build drops it (its
 * marker `hsr-dev-roster-demo` must not appear in web/dist, check:patterns gate 3). No connection, no subscription; the
 * actions change the fixture in memory after a short wait, and in the lobby state they answer with the module's
 * refusals. A memory router gives the panel's links their context.
 *
 * Address parameters: `state` = three (default) | empty | full | long (five accounts, a 32-character name with no
 * space) | lobby | lobbyEmpty (in a lobby with no account: no notice) | guest | loading | failed; `delete`, `chips`,
 * `rename` = A (default) | B (rosterVariants.ts). Example: `/dev/roster?state=lobby&delete=B&chips=B&rename=B`.
 */

const DEMO_MARK = 'hsr-dev-roster-demo';

type DemoState =
    | 'three'
    | 'empty'
    | 'full'
    | 'long'
    | 'lobby'
    | 'lobbyEmpty'
    | 'guest'
    | 'loading'
    | 'failed';
const STATES: readonly DemoState[] = [
    'three',
    'empty',
    'full',
    'long',
    'lobby',
    'lobbyEmpty',
    'guest',
    'loading',
    'failed',
];

/** 32 characters with no space (the longest name, A231 item 17; review M4). */
const LONG_NAME = 'TrailblazerMainAccountEuropeNo01';

const WAIT_MS = 450;
const wait = () => new Promise((resolve) => setTimeout(resolve, WAIT_MS));

function account(
    id: number,
    label: string,
    uid: string,
    rating: number,
    characters: Record<string, number>,
    extra: Partial<GameAccount> = {},
): GameAccount {
    return {
        id,
        label,
        uid,
        region: regionOfUid(uid) ?? 'America',
        isActive: false,
        isRosterPublic: false,
        isRatingPublic: false,
        isDuplicateUid: false,
        rating,
        characters: new Map(Object.entries(characters)),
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
    const three = [
        account(
            1,
            'Nathyron',
            '700124588',
            642,
            {
                firefly: 2,
                ruanmei: 1,
                bronya: 0,
                aventurine: 1,
                kafka: 6,
                acheron: 0,
                robin: 0,
                huohuo: 0,
            },
            { isActive: true },
        ),
        account(
            2,
            'Nathyron ALT',
            '810337921',
            388,
            { feixiao: 0, jingliu: 2, pela: 6, gallagher: 6, kafka: 2 },
            { isDuplicateUid: true },
        ),
        account(3, 'America main', '600551234', 0, {}),
    ];
    if (state !== 'full' && state !== 'long') return three;
    if (state === 'long') {
        three[0] = { ...three[0], label: LONG_NAME } as GameAccount;
        three[1] = { ...three[1], label: 'Second account with a long name' } as GameAccount;
    }
    return [
        ...three,
        account(4, 'Old EU', '711900456', 214, { himeko: 1, welt: 0 }),
        account(5, 'Asia spare', '899001122', 97, { yanqing: 0 }),
    ];
}

const LOBBY_REFUSALS = {
    setActive:
        'Cannot change your active account while you have an account selected in lobby K7QX2. Leave the lobby first.',
    remove: 'Cannot delete an account that is selected in an active lobby. Leave the lobby first.',
    copy: 'Cannot migrate characters to this account while you have an account selected in lobby K7QX2. Leave the lobby first.',
};

function readParams() {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('state') ?? 'three';
    const state = (STATES as readonly string[]).includes(raw) ? (raw as DemoState) : 'three';
    const b = (key: string) => params.get(key) === 'B';
    return {
        state,
        variants: rosterVariantsOf({ delete: b('delete'), chips: b('chips'), rename: b('rename') }),
    };
}

function DemoBody() {
    const { state, variants } = useMemo(readParams, []);
    const [accounts, setAccounts] = useState<GameAccount[]>(() => fixture(state));
    const inLobby = state === 'lobby' || state === 'lobbyEmpty';
    const lobby: RosterLobby | undefined = inLobby ? { id: 42, code: 'K7QX2' } : undefined;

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
                        0,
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
            if (inLobby) return LOBBY_REFUSALS.setActive;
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
            await wait();
            if (inLobby) return LOBBY_REFUSALS.copy;
            setAccounts((list) =>
                list.map((a) =>
                    a.id === target.id
                        ? { ...a, characters: new Map([...a.characters, ...source.characters]) }
                        : a,
                ),
            );
            return null;
        },
    };

    const panelState: RosterPanelState =
        state === 'guest' || state === 'loading' || state === 'failed' ? state : 'ready';

    return (
        <div className={styles.demo} data-demo={DEMO_MARK}>
            <header className={styles.head}>
                <p className={styles.kicker}>Dev only · S14.5b2 fixture</p>
                <h1 className={styles.title}>Roster: game accounts</h1>
                <nav className={styles.nav} aria-label="Fixture states">
                    {STATES.map((s) => (
                        <a
                            key={s}
                            href={`?state=${s}${variantQuery()}`}
                            aria-current={s === state ? 'page' : undefined}
                        >
                            {s}
                        </a>
                    ))}
                </nav>
                <p className={styles.variants}>
                    delete {variants.delete} · chips {variants.chips} · rename {variants.rename}
                </p>
            </header>
            <main className={styles.main}>
                <RosterAccountsPanel
                    state={panelState}
                    accounts={accounts}
                    ratingConfig={undefined}
                    lobby={lobby}
                    actions={actions}
                    variants={variants}
                    onLinkDiscord={() => {}}
                />
            </main>
        </div>
    );
}

function variantQuery(): string {
    const params = new URLSearchParams(window.location.search);
    return ['delete', 'chips', 'rename']
        .filter((k) => params.get(k) === 'B')
        .map((k) => `&${k}=B`)
        .join('');
}

const router = createRouter({
    routeTree: createRootRoute({ component: DemoBody }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
});

export default function RosterDemo() {
    // The app's registered router type is not this one; the demo needs only the context.
    return <RouterProvider router={router as never} />;
}
