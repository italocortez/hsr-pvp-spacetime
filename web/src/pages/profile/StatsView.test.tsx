import type {
    EloConfig,
    HsrCharacter,
    MmrHistory,
    MyCharacterStatRow,
    MyMmrRatingRow,
    MyPlayerStatRow,
    MyRosterAccountRow,
    PlayerCardRow,
    Season,
} from '@bindings/types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { setConnectionStatus } from '@/stdb/connectionStatus';
import { LAYER0_QUERIES } from '@/stdb/layer0';
import { isReferenceSetRequested, REFERENCE_QUERIES } from '@/stdb/referenceSet';
import { MockTable, profileRow } from '@/test/mockConnection';
import { signInConnection } from '@/test/mockSignIn';
import { renderWithConnection } from '@/test/renderWithConnection';
import { ACTIVE_SEASON_QUERY, MY_MMR_QUERY, MY_STATS_QUERY } from './profileModel';
import { MY_CHARACTER_STATS_QUERY, mmrHistoryQueries } from './statsModel';
import { STATS_TEXT } from './statsText';

/*
 * T-S14.5d2: the stats view (`/profile/stats`) through the real route tree with the mock connection: its subscriptions
 * (three views, the history in three pages, the reference set; the frame's season and ratings reused), dropped on
 * leaving; the tiles and charts from the rows; the Mode filter's history argument set; a guest; a new player; a failed
 * group. No network.
 */

beforeEach(() => {
    setConnectionStatus({ state: 'connected' });
});

function character(name: string, displayName: string): HsrCharacter {
    return {
        name,
        displayName,
        aliases: [],
        rarity: 5,
        imageUrl: `https://example.ufs.sh/f/${name}`,
        createdDate: { microsSinceUnixEpoch: 0n },
        lastModifiedDate: { microsSinceUnixEpoch: 0n },
    } as unknown as HsrCharacter;
}

const key = (tag: string, type = 'Ranked') => ({
    gameMode: { tag },
    draftMode: { tag: 'Classic' },
    matchType: { tag: type },
    teamSize: 1,
    seasonId: 2,
});

const stat = (tag: string, played: number, wins: number) =>
    ({
        ...key(tag),
        matchesPlayed: played,
        wins,
        losses: played - wins,
        matchesSpectated: 0,
    }) as MyPlayerStatRow;

function rated(id: number, tag: string, previous: number, next: number): MmrHistory {
    return {
        id,
        userId: 7,
        gameMode: { tag },
        matchHistoryId: id,
        previousRating: previous,
        newRating: next,
        delta: next - previous,
        seasonId: 2,
        createdById: 0,
        createdDate: { microsSinceUnixEpoch: BigInt(id) * 1_000_000n },
        lastModifiedById: 0,
        lastModifiedDate: { microsSinceUnixEpoch: 0n },
    } as unknown as MmrHistory;
}

function setup(over: Parameters<typeof profileRow>[0] = {}) {
    const conn = signInConnection();
    const tables = {
        viewMyMmrRatings: new MockTable<MyMmrRatingRow>(),
        viewMyPlayerStats: new MockTable<MyPlayerStatRow>(),
        viewMyCharacterStats: new MockTable<MyCharacterStatRow>(),
        viewMyMmrHistory: new MockTable<MmrHistory>(),
        viewMyRoster: new MockTable<MyRosterAccountRow>(),
        viewMyPlayerCards: new MockTable<PlayerCardRow>(),
        season: new MockTable<Season>(),
        eloConfigTable: new MockTable<EloConfig>(),
    };
    Object.assign(conn.db, tables);
    conn.db.viewMyProfile.seed(
        profileRow({ id: 7, displayName: 'Kafka', hasDiscordLinked: true, ...over }),
    );
    conn.db.hsrCharacter.seed(character('kafka', 'Kafka'));
    tables.season.seed({ id: 2, isActive: true } as Season);
    tables.eloConfigTable.seed({ initialRating: 1000 } as EloConfig);
    const rendered = renderWithConnection('/profile/stats', conn);
    act(() => conn.apply(LAYER0_QUERIES.profile));
    return { conn, tables, ...rendered };
}

/** A summary tile (its label's `dt` and the `dd`s beside it). */
const tile = (label: string) => screen.getByText(label).parentElement as HTMLElement;

describe('/profile/stats', () => {
    it('subscribes its three views (the history in three pages) and the reference set; drops them on leaving', async () => {
        const user = userEvent.setup();
        const { conn, router } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CHARACTER_STATS_QUERY));
        const live = conn.liveQueries();
        expect(live).toContain(MY_STATS_QUERY);
        for (const q of mmrHistoryQueries('all')) expect(live).toContain(q);
        for (const q of REFERENCE_QUERIES) expect(live).toContain(q);
        expect(isReferenceSetRequested()).toBe(true);
        // The frame's season and ratings are reused, not subscribed again.
        expect(live.filter((q) => q === ACTIVE_SEASON_QUERY)).toHaveLength(1);
        expect(live.filter((q) => q === MY_MMR_QUERY)).toHaveLength(1);
        expect(live.some((q) => /"user"/i.test(q))).toBe(false);

        await user.click(screen.getByRole('link', { name: 'Back to profile' }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
        await waitFor(() => expect(conn.liveQueries()).not.toContain(MY_CHARACTER_STATS_QUERY));
        for (const q of mmrHistoryQueries('all')) expect(conn.liveQueries()).not.toContain(q);
    });

    it('draws the tiles and charts from the active season’s rows; the Mode filter changes the history’s argument set', async () => {
        const user = userEvent.setup();
        const { conn, tables } = setup();
        tables.viewMyPlayerStats.seed(
            stat('MemoryOfChaos', 10, 9),
            stat('ApocalypticShadow', 90, 45),
            { ...stat('MemoryOfChaos', 500, 0), seasonId: 1 },
        );
        tables.viewMyCharacterStats.seed({
            characterName: 'kafka',
            ...key('MemoryOfChaos'),
            matchesPlayed: 3,
            wins: 2,
            losses: 1,
            timesBannedInMatch: 0,
            timesFaced: 0,
            winsAgainst: 0,
            lossesAgainst: 0,
        } as MyCharacterStatRow);
        tables.viewMyMmrHistory.seed(
            rated(2, 'MemoryOfChaos', 1020, 1008),
            rated(1, 'MemoryOfChaos', 1000, 1020),
        );
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CHARACTER_STATS_QUERY));
        act(() => conn.applyAll());

        // Global: all wins over all matches (A231 item 22), the past season left out (item 19).
        await waitFor(() => expect(tile(STATS_TEXT.globalRate)).toHaveTextContent('54%'));
        expect(tile(STATS_TEXT.globalRate)).toHaveTextContent('54 wins of 100 matches');
        expect(tile('MoC win rate')).toHaveTextContent('90%');
        expect(tile('AA win rate')).toHaveTextContent('—');

        expect(
            await screen.findByRole('button', { name: 'Kafka: 3 matches, 67% win rate' }),
        ).toBeInTheDocument();
        expect(screen.getByRole('slider', { name: STATS_TEXT.ratingLabel })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Match 1, MoC: +20 MMR' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Match 2, MoC: −12 MMR' })).toBeInTheDocument();
        expect(screen.getByText(/last 2 ranked matches this season/)).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Apocalyptic Shadow' }));
        await waitFor(() => expect(conn.liveQueries()).toContain(mmrHistoryQueries('as')[0]));
        for (const q of mmrHistoryQueries('all')) expect(conn.liveQueries()).not.toContain(q);
    });

    it('a new player: every chart keeps its frame with an inviting empty text', async () => {
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CHARACTER_STATS_QUERY));
        act(() => conn.applyAll());
        expect(await screen.findAllByText(STATS_TEXT.noRated)).toHaveLength(2);
        expect(screen.getByText(STATS_TEXT.noTop)).toBeInTheDocument();
        expect(screen.getByText(STATS_TEXT.noMatchups)).toBeInTheDocument();
        expect(screen.getByText(STATS_TEXT.noBanned)).toBeInTheDocument();
        expect(screen.getByText(STATS_TEXT.noFaced)).toBeInTheDocument();
        expect(screen.getAllByText('No matches yet')).toHaveLength(4);
    });

    it('a guest: no rating history subscription, the guest sentence in the rating charts', async () => {
        const { conn } = setup({ isGuest: true, hasDiscordLinked: false });
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CHARACTER_STATS_QUERY));
        act(() => conn.applyAll());
        expect(await screen.findAllByText(STATS_TEXT.guestRated)).toHaveLength(2);
        expect(conn.liveQueries().some((q) => q.includes('view_my_mmr_history'))).toBe(false);
    });

    it('the route’s kicker and document title (moved here from ProfilePage.test.tsx)', async () => {
        setup();
        expect(await screen.findByText('Profile · Analytics')).toBeInTheDocument();
        await waitFor(() => expect(document.title).toBe('Stats — Profile — IPC Battlegrounds'));
    });

    it('loading: the tiles busy with their note line held, each chart its loading box', async () => {
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CHARACTER_STATS_QUERY));
        const global = tile(STATS_TEXT.globalRate);
        const [value, note] = [...global.querySelectorAll('dd')];
        expect(value).toHaveTextContent('…');
        expect(value).toHaveAttribute('aria-busy', 'true');
        // The note line is reserved (S14.5d2 fix pass, review S3), hidden from assistive technology.
        expect(note?.firstElementChild).toHaveAttribute('aria-hidden', 'true');
        expect(note?.textContent).toBe(' ');
        expect(screen.getAllByText(STATS_TEXT.loading)).toHaveLength(6);
    });

    it('the Casual filter shows its sentence in the rating charts; Draft and Team add the note to both subtitles', async () => {
        const user = userEvent.setup();
        const { conn, tables } = setup();
        tables.viewMyMmrHistory.seed(rated(1, 'MemoryOfChaos', 1000, 1020));
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CHARACTER_STATS_QUERY));
        act(() => conn.applyAll());
        await screen.findByRole('button', { name: 'Match 1, MoC: +20 MMR' });
        expect(screen.queryByText(new RegExp(STATS_TEXT.ratingFiltersNote))).toBeNull();

        await user.click(screen.getByRole('button', { name: 'Classic' }));
        expect(screen.getAllByText(new RegExp(STATS_TEXT.ratingFiltersNote))).toHaveLength(2);
        expect(
            screen.getByText(/Rating change over the last 1 ranked match · Draft and team/),
        ).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Casual' }));
        expect(screen.getAllByText(STATS_TEXT.casualOnly)).toHaveLength(2);
        expect(screen.queryByRole('button', { name: 'Match 1, MoC: +20 MMR' })).toBeNull();
    });

    it('Top N changes the number of rows', async () => {
        const user = userEvent.setup();
        const { conn, tables } = setup();
        tables.viewMyCharacterStats.seed(
            ...Array.from(
                { length: 9 },
                (_, i) =>
                    ({
                        characterName: `unit_${i}`,
                        ...key('MemoryOfChaos'),
                        matchesPlayed: 20 - i,
                        wins: 1,
                        losses: 19 - i,
                        timesBannedInMatch: 0,
                        timesFaced: 0,
                        winsAgainst: 0,
                        lossesAgainst: 0,
                    }) as MyCharacterStatRow,
            ),
        );
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CHARACTER_STATS_QUERY));
        act(() => conn.applyAll());
        const rows = () =>
            within(screen.getByRole('list', { name: STATS_TEXT.topLabel })).getAllByRole('button');
        await waitFor(() => expect(rows()).toHaveLength(8));
        await user.selectOptions(screen.getByRole('combobox', { name: STATS_TEXT.topSelect }), '5');
        expect(rows()).toHaveLength(5);
        await user.selectOptions(
            screen.getByRole('combobox', { name: STATS_TEXT.topSelect }),
            'all',
        );
        expect(rows()).toHaveLength(9);
    });

    it('a failed tiles group: its error line and no numbers; the charts still draw', async () => {
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_STATS_QUERY));
        act(() => {
            conn.live()
                .find((s) => s.query === MY_STATS_QUERY)
                ?.fail('no such view');
            conn.applyAll();
        });
        expect(await screen.findByText(STATS_TEXT.tilesFailed)).toBeInTheDocument();
        expect(tile(STATS_TEXT.globalRate)).toHaveTextContent('—');
        expect(tile(STATS_TEXT.globalRate).querySelectorAll('dd')).toHaveLength(1);
        expect(screen.getByText(STATS_TEXT.noTop)).toBeInTheDocument();
        expect(screen.getAllByText(STATS_TEXT.noRated)).toHaveLength(2);
    });

    it('a failed season fails every group', async () => {
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(ACTIVE_SEASON_QUERY));
        act(() => {
            conn.live()
                .find((s) => s.query === ACTIVE_SEASON_QUERY)
                ?.fail('no such table');
            conn.applyAll();
        });
        expect(await screen.findByText(STATS_TEXT.tilesFailed)).toBeInTheDocument();
        // The four ranked charts and the two rating charts (the frame's rail has its own line too).
        const inDashboard = screen
            .getAllByText(STATS_TEXT.failed)
            .filter((el) => el.closest('[class*="_stats_"]'));
        expect(inDashboard).toHaveLength(6);
    });

    it('a failed group fails only its own cards', async () => {
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(MY_CHARACTER_STATS_QUERY));
        act(() => {
            conn.live()
                .find((s) => s.query === MY_CHARACTER_STATS_QUERY)
                ?.fail('no such view');
            conn.applyAll();
        });
        expect(await screen.findAllByText(STATS_TEXT.failed)).toHaveLength(4);
        expect(screen.getAllByText(STATS_TEXT.noRated)).toHaveLength(2);
        expect(screen.getAllByText('No matches yet')).toHaveLength(4);
    });
});
