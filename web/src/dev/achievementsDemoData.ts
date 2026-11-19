import type { PlayerCardDetails, PlayerCardModel } from '@/components/PlayerCard/playerCardModel';
import { type AchievementItem, sortAchievementItems } from '@/pages/profile/achievementsModel';

/*
 * Dev only (S14.5e): made-up achievements and player cards for `/dev/achievements` (an agent has no earned titles and
 * no shared matches). The three seed achievements (data/seed/achievements.json) plus the mockup's six titles. Card
 * portraits are real UploadThing files from the character seed; browser checks block `*.ufs.sh`, and the card then
 * shows the initial.
 */

const IMAGE_HOST = 'https://zmvtaeh9bl.ufs.sh/f/';
const ROBIN = `${IMAGE_HOST}SLmv6eLWwLJmGtopKmzwZjTnJQ7ARLzNtPp5qVxs4dkU8haC`;
const ACHERON = `${IMAGE_HOST}SLmv6eLWwLJmy0SD4Bx0IkdESXzc2H3gZ1spCA9DTWBmMito`;
const FIREFLY = `${IMAGE_HOST}SLmv6eLWwLJmLPv2pibhVXAsiymWvPEd6Tx8znquDR9rMlHp`;

const day = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

type Def = Omit<AchievementItem, 'earnedAt'> & { earned?: string };

const DEFS: Def[] = [
    {
        id: 1,
        name: 'MMR Elite',
        description: 'Reach a global composite MMR rating of 1500 or higher.',
        rarity: 'Epic',
        unique: false,
        manualOnly: false,
        earned: '2026-10-02',
    },
    {
        id: 2,
        name: 'Veteran',
        description: 'Win 10 or more matches across all game modes.',
        rarity: 'Rare',
        unique: false,
        manualOnly: false,
        earned: '2026-09-30',
    },
    {
        id: 3,
        name: 'Solar First Tournament Winner',
        description:
            'Champion of the inaugural Solar First tournament. Manually awarded by tournament organizers.',
        rarity: 'Legendary',
        unique: true,
        manualOnly: true,
    },
    {
        id: 4,
        name: 'Hertha’s Favorite',
        description:
            'Awarded to the single highest-rated duelist in a Genius Society exhibition bracket.',
        rarity: 'Legendary',
        unique: true,
        manualOnly: true,
        earned: '2026-03-14',
    },
    {
        id: 5,
        name: 'Bracket Breaker',
        description: 'Won a best-of-five after facing match point.',
        rarity: 'Epic',
        unique: false,
        manualOnly: false,
        earned: '2026-05-02',
    },
    {
        id: 6,
        name: 'Flawless Provisioner',
        description: 'Closed a full Auction draft without exceeding the opening budget.',
        rarity: 'Epic',
        unique: false,
        manualOnly: false,
    },
    {
        id: 7,
        name: 'Astral Express Regular',
        description: 'Played 100 ranked matches in a single season.',
        rarity: 'Rare',
        unique: false,
        manualOnly: false,
    },
];

/** `some`: four earned (one worn); `none`: nothing earned; `all`: every one earned. */
export type AchievementsFixture = 'some' | 'none' | 'all';

export function demoAchievements(fixture: AchievementsFixture): AchievementItem[] {
    const items = DEFS.map(({ earned, ...item }) => ({
        ...item,
        earnedAt:
            fixture === 'none'
                ? undefined
                : fixture === 'all'
                  ? day(earned ?? '2026-11-01')
                  : earned
                    ? day(earned)
                    : undefined,
    }));
    return sortAchievementItems(items);
}

export const DEMO_WORN_ID = 4;

export type CardFixture = {
    key: string;
    note: string;
    player: PlayerCardModel;
    details: PlayerCardDetails;
    label: string;
    context?: string;
    detailContext?: string;
    tone: 'ally' | 'nemesis' | 'neutral';
};

export const DEMO_CARDS: CardFixture[] = [
    {
        key: 'ally',
        note: 'Best Ally, full data',
        label: 'Best Ally',
        tone: 'ally',
        context: '12 matches together · 8 wins',
        detailContext: '12 matches together · 8 wins · 4 losses',
        player: {
            userId: 41,
            displayName: 'Amaru',
            username: 'amaru',
            avatarCharacterName: 'robin',
            titleId: 7,
            activeAccountRating: 685,
            accountCount: 2,
        },
        details: { imageUrl: ROBIN, titleName: 'Astral Express Regular', titleState: 'ready' },
    },
    {
        key: 'nemesis',
        note: 'Nemesis, a suspended player (shown as any other)',
        label: 'Nemesis',
        tone: 'nemesis',
        context: '9 matches against · 6 losses',
        detailContext: '9 matches against · 3 wins · 6 losses',
        player: {
            userId: 52,
            displayName: 'GamingPS',
            username: 'gamingps',
            avatarCharacterName: 'acheron',
            titleId: 5,
            activeAccountRating: 1820,
            accountCount: 3,
        },
        details: { imageUrl: ACHERON, titleName: 'Bracket Breaker', titleState: 'ready' },
    },
    {
        key: 'long',
        note: '32-character name and username, a long title',
        label: 'Best Ally',
        tone: 'ally',
        context: '1,204 matches together · 1,180 wins',
        detailContext: '1,204 matches together · 1,180 wins · 24 losses',
        player: {
            userId: 63,
            displayName: 'Stellaron Hunter of the Far Seas',
            username: 'stellaron.hunter_of_the_far_seas',
            avatarCharacterName: 'firefly',
            titleId: 3,
            activeAccountRating: 1000,
            accountCount: 5,
        },
        details: {
            imageUrl: FIREFLY,
            titleName: 'Solar First Tournament Winner',
            titleState: 'ready',
        },
    },
    {
        key: 'unbroken',
        note: '32 characters with no space',
        label: 'Nemesis',
        tone: 'nemesis',
        context: '3 matches against · 3 losses',
        player: {
            userId: 64,
            displayName: 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW',
            username: 'wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww',
            avatarCharacterName: '',
            titleId: undefined,
            activeAccountRating: 12,
            accountCount: 1,
        },
        details: { imageUrl: undefined, titleName: undefined, titleState: 'none' },
    },
    {
        key: 'guest',
        note: 'A guest counterpart: no game account, no rating, no title',
        label: 'Best Ally',
        tone: 'ally',
        context: '3 matches together · 2 wins',
        detailContext: '3 matches together · 2 wins · 1 loss',
        player: {
            userId: 77,
            displayName: 'guest_0a1b2c3d',
            username: 'guest_0a1b2c3d',
            avatarCharacterName: 'kafka',
            titleId: undefined,
            activeAccountRating: 'none',
            accountCount: 0,
        },
        details: { imageUrl: undefined, titleName: undefined, titleState: 'none' },
    },
    {
        key: 'missing',
        note: 'Missing data: the title could not be read, no portrait, no context, the rating not in the view',
        label: 'Player',
        tone: 'neutral',
        player: {
            userId: 88,
            displayName: 'Sam',
            username: 'sam',
            avatarCharacterName: 'nobody',
            titleId: 99,
            activeAccountRating: 'unknown',
            accountCount: 2,
        },
        details: { imageUrl: undefined, titleName: undefined, titleState: 'failed' },
    },
    {
        key: 'anonymous',
        note: 'A lobby seat that hides the handle, the rating (ClosedNoRating) and the account count',
        label: 'Seat 2',
        tone: 'neutral',
        player: {
            userId: 0,
            displayName: 'Player 2',
            avatarCharacterName: '',
            titleId: undefined,
            activeAccountRating: 'hidden',
        },
        details: { imageUrl: undefined, titleName: undefined, titleState: 'none' },
    },
    {
        key: 'loading',
        note: 'The open card while its title and portrait load',
        label: 'Nemesis',
        tone: 'nemesis',
        player: {
            userId: 52,
            displayName: 'GamingPS',
            username: 'gamingps',
            avatarCharacterName: 'acheron',
            titleId: 5,
            activeAccountRating: 1820,
            accountCount: 3,
        },
        details: { imageUrl: undefined, titleName: undefined, titleState: 'loading' },
    },
];
