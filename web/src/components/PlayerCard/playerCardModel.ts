import type { PlayerCardRow } from '@bindings/types';

/*
 * The player card's model (S14.5e): what the shared card shows of another person, independent of the view it came
 * from. A226 R5: a person appears to others only as this card (leaderboards, tournament brackets and lists, lobby
 * rooms, Best Ally and Nemesis); there is no full profile to link to. A228 item 6 and A230 item 2: outside a lobby
 * the card carries one rating, the active game account's ("Active Account Rating"), never a global or per-mode one.
 *
 * Adapters turn each view's row into this shape: `playerFromCardRow` for `view_my_player_cards` today; the lobby
 * members, leaderboard and tournament views add theirs when those pages land.
 *
 * What a view may not know or may not show (S14.5e fix, review M3): a lobby room's anonymized seat has no username
 * (leave `username` out: the card shows no handle line, never a lone "@"); a lobby under ClosedNoRating hides the
 * rating (`'hidden'`); a view that carries no account data leaves `accountCount` out (the stat is not shown, never a
 * made-up 0) and gives the rating as `'unknown'`. `'none'` is a fact about the person: no active game account.
 */

/**
 * The active game account's rating: a number; `'none'` when the person has no active game account (a guest, no
 * accounts); `'hidden'` when the place hides it (a lobby under ClosedNoRating); `'unknown'` when the view does not
 * carry it.
 */
export type PlayerCardRating = number | 'none' | 'hidden' | 'unknown';

export type PlayerCardModel = {
    /** The person's user id: the join key to `view_my_relationships.otherUserId` (A230 item 4); 0 when hidden. */
    userId: number;
    displayName: string;
    /** The handle, shown as "@name"; left out (or '') when the place hides it (an anonymized lobby seat). */
    username?: string;
    /** The avatar character's name ('' for none): the portrait is that character's picture. */
    avatarCharacterName: string;
    /** The displayed title's achievement id, if one is worn. */
    titleId: number | undefined;
    /** The active game account's rating, or why there is no number (`PlayerCardRating`). */
    activeAccountRating: PlayerCardRating;
    /** How many game accounts the person has (0 for a guest); left out when the view does not carry it. */
    accountCount?: number;
};

/** What the card fetches on its own while it is open: the portrait and the title's name. */
export type PlayerCardDetails = {
    /** The avatar character's portrait (UploadThing), once its row is in. */
    imageUrl: string | undefined;
    /** The title's name; undefined while loading, when none is worn or when it could not be read. */
    titleName: string | undefined;
    /** `none`: no title worn; `loading`; `ready`; `failed`: the title could not be read. */
    titleState: 'none' | 'loading' | 'ready' | 'failed';
};

export const NO_DETAILS: PlayerCardDetails = {
    imageUrl: undefined,
    titleName: undefined,
    titleState: 'none',
};

/** The card of a `view_my_player_cards` row (Best Ally or Nemesis). */
export function playerFromCardRow(row: PlayerCardRow): PlayerCardModel {
    return {
        userId: row.userId,
        displayName: row.displayName,
        username: row.username,
        avatarCharacterName: row.avatarCharacterName,
        titleId:
            row.displayedAchievementId !== undefined && row.displayedAchievementId > 0
                ? row.displayedAchievementId
                : undefined,
        // The view sends no rating only when the person has no active game account.
        activeAccountRating: row.activeAccountRating ?? 'none',
        accountCount: row.accountCount,
    };
}

/** Every user-facing text of the card, in one place (docs/frontend/pages.md "Player card (S14.5e)"). */
export const PLAYER_CARD_TEXT = {
    handle: (username: string) => `@${username}`,
    portraitAlt: (name: string) => `${name}’s avatar`,
    close: 'Close player card',
    noTitle: 'No title',
    titleLoading: 'Loading title…',
    titleFailed: 'Title could not be loaded',
    titleLabel: 'Title',
    rating: 'Active Account Rating',
    noRating: '—',
    noRatingHint: 'No active game account',
    hiddenRatingHint: 'Hidden here',
    unknownRatingHint: 'Not available',
    accounts: 'HSR Accounts',
    viewCard: 'View card',
} as const;

/** The rating as shown: a whole number with thousands separators, or a dash. */
export function ratingText(rating: PlayerCardRating): string {
    return typeof rating === 'number' ? rating.toLocaleString('en-US') : PLAYER_CARD_TEXT.noRating;
}

/** The line under a dash: why there is no number. */
export function ratingHint(rating: PlayerCardRating): string | undefined {
    if (rating === 'none') return PLAYER_CARD_TEXT.noRatingHint;
    if (rating === 'hidden') return PLAYER_CARD_TEXT.hiddenRatingHint;
    if (rating === 'unknown') return PLAYER_CARD_TEXT.unknownRatingHint;
    return undefined;
}
