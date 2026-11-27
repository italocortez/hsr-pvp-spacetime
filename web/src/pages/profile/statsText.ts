/*
 * Every user-facing text of the profile's stats view (S14.5d2), in one place; the wording table in docs/frontend/pages.md
 * ("Profile stats view (S14.5d2)") says where each comes from. Titles, subtitles and the Top N options are the mockup's
 * (design/mockups/profile.html, stats section); the sentences for screen readers and the empty states are ours.
 */

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const STATS_TEXT = {
    // Filters (the mockup's segment groups)
    match: 'Match',
    draft: 'Draft',
    team: 'Team',
    mode: 'Mode',
    all: 'All',
    ranked: 'Ranked',
    casual: 'Casual',
    classic: 'Classic',
    auction: 'Auction',
    oneVsOne: '1v1',
    teamVsTeam: 'XvX',
    oneVsOneName: 'One versus one',
    teamVsTeamName: 'Team versus team',
    modeShort: { moc: 'MoC', as: 'AS', aa: 'AA' },
    modeName: { moc: 'Memory of Chaos', as: 'Apocalyptic Shadow', aa: 'Anomaly Arbitration' },

    // Summary tiles (the mockup's KPI strip; Global by A231 item 22)
    tilesLabel: 'Win rates this season',
    globalRate: 'Global win rate',
    modeRate: (mode: string) => `${mode} win rate`,
    tileNote: (wins: number, played: number) =>
        played === 0
            ? 'No matches yet'
            : `${plural(wins, 'win', 'wins')} of ${plural(played, 'match', 'matches')}`,
    tilesFailed: 'This season’s win rates could not be loaded. Reload the page to try again.',

    // Rating history
    ratingTitle: 'Rating history',
    ratingSub: (n: number) =>
        n === 0
            ? 'Per-match MMR — Global + modes · ranked matches this season'
            : `Per-match MMR — Global + modes · last ${plural(n, 'ranked match', 'ranked matches')} this season`,
    ratingSubMode: (mode: string, n: number) =>
        n === 0
            ? `Per-match MMR — ${mode} · ranked matches this season`
            : `Per-match MMR — ${mode} · last ${plural(n, 'ranked match', 'ranked matches')} this season`,
    ratingLabel: 'Rating history',
    ratingX: 'Match',
    global: 'Global',
    start: 'Start',
    startTitle: 'Before match 1',
    matchTitle: (n: number, mode: string, date: string) => `Match ${n} · ${mode} · ${date}`,

    // Recent form
    formTitle: 'Recent form',
    formSub: (n: number) =>
        n === 0
            ? 'Rating change per ranked match'
            : `Rating change over the last ${plural(n, 'ranked match', 'ranked matches')}`,
    formLabel: 'Rating change per ranked match, oldest first',
    formColumn: (n: number, mode: string, delta: string) => `Match ${n}, ${mode}: ${delta} MMR`,
    formTipTitle: (n: number, mode: string) => `Match ${n} · ${mode}`,
    formTip: (delta: string) => `${delta} MMR`,

    // Rating charts: what they ignore, and their empty states
    ratingFiltersNote: 'Draft and team filters do not apply to ratings.',
    noRated: 'No ranked matches this season yet. Play one to start your rating line.',
    casualOnly: 'Ratings move in ranked matches only. Choose All or Ranked to see them.',
    guestRated:
        'Guests play casual matches only. Link Discord to play ranked and track your rating.',

    // Top characters
    topTitle: 'Top characters',
    topSub: 'Matches played · win rate labeled',
    topLabel: 'Top characters by matches played',
    topSelect: 'Top characters to show',
    topRow: (name: string, played: number, rate: string) =>
        `${name}: ${plural(played, 'match', 'matches')}, ${rate} win rate`,
    topTip: (played: number, rate: string) => `${plural(played, 'match', 'matches')} · ${rate} win`,
    noTop: 'No matches for these filters yet. Your most played characters show here.',

    // Matchups (A231 item 20: every character faced, with the number of games)
    matchupTitle: 'Best & worst matchups',
    matchupSub: 'Your win rate vs faced characters, centered on 50%',
    /** S14.5w: dropped where the chart drops the game count (under 420px of chart width; the tooltip keeps it). */
    matchupSubGames: ' · games labeled',
    matchupLabel: 'Win rate against faced characters, best first',
    matchupSelect: 'Matchups to show',
    /** Written after the rate ("68% · 40"); dropped on a narrow chart (the tooltip keeps it). */
    matchupGames: (games: number) => ` · ${games}`,
    matchupRow: (name: string, rate: string, won: number, games: number) =>
        `Against ${name}: ${rate} win rate, ${won} of ${plural(games, 'game', 'games')} won`,
    matchupTipTitle: (name: string) => `vs ${name}`,
    matchupTip: (rate: string, won: number, games: number) =>
        `${rate} win rate (${won} of ${plural(games, 'game', 'games')})`,
    noMatchups: 'No decided games against any character yet. Your matchups show here.',

    // Most banned
    bannedTitle: 'Most-banned targets',
    bannedSub: 'Characters banned in your matches',
    bannedLabel: 'Most-banned characters',
    bannedSelect: 'Banned targets to show',
    bannedTip: (n: number) => `banned in ${plural(n, 'match', 'matches')}`,
    noBanned: 'No bans in these matches yet.',

    // Most faced
    facedTitle: 'Most-faced characters',
    facedSub: 'Characters you meet most on the enemy side',
    facedLabel: 'Most-faced characters',
    facedSelect: 'Faced opponents to show',
    facedTip: (n: number) => `faced ${plural(n, 'time', 'times')}`,
    noFaced: 'No opponents in these matches yet.',

    // Shared
    top: (n: number) => `Top ${n}`,
    loading: 'Loading…',
    failed: 'Could not be loaded. Reload the page to try again.',
} as const;
