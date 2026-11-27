import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider,
} from '@tanstack/react-router';
import { useMemo, useRef, useState } from 'react';
import { ActionCard } from '@/components/ActionCard/ActionCard';
import { MedalIcon } from '@/components/Icons/Icons';
import { PersonIcon } from '@/components/PersonIcon/PersonIcon';
import { PlayerCardButton, PlayerCardDialog } from '@/components/PlayerCard/PlayerCard';
import { AchievementsPanel, type AchievementsState } from '@/pages/profile/AchievementsPanel';
import { ProfileSubview } from '@/pages/profile/ProfileSubview';
import { PROFILE_TEXT } from '@/pages/profile/profileText';
import styles from './AchievementsDemo.module.css';
import {
    type AchievementsFixture,
    type CardFixture,
    DEMO_CARDS,
    DEMO_WORN_ID,
    demoAchievements,
} from './achievementsDemoData';

/*
 * Dev only (S14.5e): the achievements view (the real `ProfileSubview` bar and `AchievementsPanel`) and the shared player
 * card on made-up rows, since an agent has no earned titles and no shared matches. Opened at `/dev/achievements` on the
 * dev server: main.tsx renders it in place of the app behind `import.meta.env.DEV`, so a production build drops it
 * (its marker `hsr-dev-achievements-demo` must not appear in web/dist, check:patterns gate 3). No connection, no
 * subscription; a press on an earned card equips it, a press on the worn card takes it off (S14.5w, A233 item 19: the
 * card is the control), and the fixture changes after a short wait. `data=some` shows a worn card, earned cards that
 * can be pressed and locked ones.
 *
 * Address parameters: `view` = achievements (default) | cards. Achievements: `data` = some (default) | none | all;
 * `state` = ready | loading | failed; `guest=1`; `refuse=1` (every equip answers with the module's refusal);
 * `delay` = the fake call's time in ms (default 600; e.g. 60000 to shoot a title being equipped); `layout` = list (A,
 * default) | groups (B, look question L1). Cards: `open` = the key of a card whose peek is open on load (ally,
 * nemesis, long, unbroken, guest, missing, anonymous, loading). Example: `/dev/achievements?data=none&guest=1`,
 * `/dev/achievements?view=cards&open=long`.
 */

const DEMO_MARK = 'hsr-dev-achievements-demo';
const TEXT = PROFILE_TEXT;

const LINKS: readonly (readonly [string, string])[] = [
    ['some earned', '?data=some'],
    ['none earned', '?data=none'],
    ['all earned', '?data=all'],
    ['loading', '?state=loading'],
    ['failed', '?state=failed'],
    ['guest', '?guest=1'],
    ['guest, none', '?guest=1&data=none'],
    ['refused', '?refuse=1'],
    ['slow equip', '?delay=60000'],
    ['L1 B: groups', '?layout=groups'],
    ['cards', '?view=cards'],
    ['peek long', '?view=cards&open=long'],
    ['peek guest', '?view=cards&open=guest'],
    ['peek missing', '?view=cards&open=missing'],
    ['peek anonymous', '?view=cards&open=anonymous'],
];

function readParams() {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('data');
    const data: AchievementsFixture = raw === 'none' || raw === 'all' ? raw : 'some';
    const rawState = params.get('state');
    const state: AchievementsState =
        rawState === 'loading' || rawState === 'failed' ? rawState : 'ready';
    const delay = Number(params.get('delay') ?? '600');
    return {
        view: params.get('view') === 'cards' ? 'cards' : 'achievements',
        data,
        state,
        guest: params.get('guest') === '1',
        refuse: params.get('refuse') === '1',
        delay: Number.isFinite(delay) && delay >= 0 ? delay : 600,
        layout: params.get('layout') === 'groups' ? ('groups' as const) : ('list' as const),
        open: params.get('open') ?? '',
    };
}

/** The module's refusal, as the SDK names it (`reducerErrorText` checks the name). */
function refusal(message: string): Error {
    const error = new Error(message);
    error.name = 'SenderError';
    return error;
}

function AchievementsFixturePage({ p }: { p: ReturnType<typeof readParams> }) {
    const items = useMemo(() => demoAchievements(p.data), [p.data]);
    const [worn, setWorn] = useState<number | undefined>(
        p.data === 'some' ? DEMO_WORN_ID : undefined,
    );
    const onEquip = (id: number | undefined) =>
        new Promise<void>((resolve, reject) => {
            setTimeout(() => {
                if (p.guest) reject(refusal('Guests cannot set displayed achievements.'));
                else if (p.refuse) reject(refusal('User has not earned this achievement.'));
                else {
                    setWorn(id);
                    resolve();
                }
            }, p.delay);
        });
    return (
        <ProfileSubview kind="achievements">
            <AchievementsPanel
                state={p.state}
                items={items}
                equippedId={worn}
                canEquip={!p.guest}
                onEquip={onEquip}
                errorText={(e) =>
                    e instanceof Error && e.name === 'SenderError' ? e.message : TEXT.failed
                }
                onLinkDiscord={() => {}}
                layout={p.layout}
            />
        </ProfileSubview>
    );
}

function CardItem({ card, startOpen }: { card: CardFixture; startOpen: boolean }) {
    const [open, setOpen] = useState(startOpen);
    const ref = useRef<HTMLButtonElement>(null);
    return (
        <div className={styles.cardItem}>
            <p className={styles.note}>{card.note}</p>
            <PlayerCardButton
                player={card.player}
                label={card.label}
                context={card.context}
                onOpen={() => setOpen(true)}
                buttonRef={ref}
            />
            <PlayerCardDialog
                open={open}
                onClose={() => setOpen(false)}
                player={card.player}
                details={card.details}
                kicker={card.label}
                tone={card.tone}
                context={card.detailContext}
                returnFocus={ref}
            />
        </div>
    );
}

function CardsFixturePage({ open }: { open: string }) {
    const [ally, nemesis] = DEMO_CARDS;
    return (
        <div className={styles.cards}>
            <section className={styles.block}>
                <h2 className={styles.blockTitle}>The home’s cards</h2>
                <div className={styles.homeGrid}>
                    {ally && <CardItem card={ally} startOpen={open === 'ally'} />}
                    {nemesis && <CardItem card={nemesis} startOpen={open === 'nemesis'} />}
                    <div className={styles.cardItem}>
                        <p className={styles.note}>The title card</p>
                        <ActionCard
                            tone="gold"
                            icon={<MedalIcon />}
                            label={TEXT.achievementTitle}
                            value="Hertha’s Favorite"
                            hint={TEXT.titlesHint}
                            onClick={() => {}}
                        />
                    </div>
                    <div className={styles.cardItem}>
                        <p className={styles.note}>Fewer than 3 shared matches</p>
                        <ActionCard
                            icon={<PersonIcon />}
                            label={TEXT.bestAlly}
                            value="—"
                            hint={TEXT.noCard}
                        />
                    </div>
                    <div className={styles.cardItem}>
                        <p className={styles.note}>Loading</p>
                        <ActionCard icon={<PersonIcon />} label={TEXT.nemesis} value="…" />
                    </div>
                    <div className={styles.cardItem}>
                        <p className={styles.note}>The view failed</p>
                        <ActionCard
                            icon={<PersonIcon />}
                            label={TEXT.nemesis}
                            value="—"
                            hint={TEXT.cardsUnavailable}
                        />
                    </div>
                </div>
            </section>
            <section className={styles.block}>
                <h2 className={styles.blockTitle}>Every card</h2>
                <div className={styles.homeGrid}>
                    {DEMO_CARDS.slice(2).map((card) => (
                        <CardItem key={card.key} card={card} startOpen={open === card.key} />
                    ))}
                </div>
            </section>
        </div>
    );
}

function DemoBody() {
    const p = useMemo(readParams, []);
    const here = window.location.search || '?data=some';
    return (
        <div className={styles.demo} data-demo={DEMO_MARK}>
            <header className={styles.head}>
                <p className={styles.kicker}>Dev only · S14.5e fixture</p>
                <nav className={styles.nav} aria-label="Fixture states">
                    {LINKS.map(([name, query]) => (
                        <a
                            key={name}
                            href={query}
                            aria-current={query === here ? 'page' : undefined}
                        >
                            {name}
                        </a>
                    ))}
                </nav>
            </header>
            <main className={styles.main}>
                {p.view === 'cards' ? (
                    <CardsFixturePage open={p.open} />
                ) : (
                    <AchievementsFixturePage p={p} />
                )}
            </main>
        </div>
    );
}

const rootRoute = createRootRoute({ component: DemoBody });
const router = createRouter({
    routeTree: rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: '/' })]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
});

export default function AchievementsDemo() {
    // The app's registered router type is not this one; the demo needs only the context.
    return <RouterProvider router={router as never} />;
}
