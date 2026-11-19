import type { AccountRatingConfig } from '@bindings/types';
import { InfoPopover } from '@/components/InfoPopover/InfoPopover';
import { ratingWeights } from '@/lib/gameAccounts';

/*
 * The account rating explanation (S14.5b1; moved out of the profile's rail): the shared `InfoPopover` panel, with the
 * two weights from `account_rating_config` when they add up to one. For every place that shows a game account's
 * rating: the profile's rail and roster view, later the lobby room's rating pill and the player card.
 *
 * The words follow the module (`spacetimedb/src/helpers/stats/accountRating.ts`, checked 2026-11-18): depth is the
 * mean over owned characters of ((1 + eidolon) / 7) times the character's weight, so a character below the mean
 * lowers it (A231 item 12); breadth is each archetype's weighted coverage; a weight is sqrt(version / newest)
 * raised to a role exponent (DPS 2.0, Support 1.3, Sustain 1.0 by default), so an older DPS loses the most.
 */

export const ACCOUNT_RATING_TEXT = {
    label: 'How is Account Rating calculated?',
    heading: 'Account Rating',
    text: 'A 0–1000 score for the strength and completeness of your character collection. It combines two factors:',
    depth: (pct: string) =>
        `Investment depth${pct} — the average eidolon level across the characters you own. Because it is an average, adding a character at E0 can lower the rating slightly.`,
    breadth: (pct: string) =>
        `Roster breadth${pct} — how well your collection covers the game's archetypes.`,
    weights:
        'Each character is weighted by its release version: newer counts more. Older DPS characters lose the most weight, then supports, then sustains.',
    foot: 'The number is scaled against a “perfect” account that owns every character at maximum eidolon, so 1000 is the practical ceiling.',
    /** The same explanation for someone else's rating (the player card, S14.5e fix M2): no "your". */
    player: {
        text: 'A 0–1000 score for the strength and completeness of this player’s character collection. It combines two factors:',
        depth: (pct: string) =>
            `Investment depth${pct} — the average eidolon level across the characters they own. Because it is an average, adding a character at E0 can lower the rating slightly.`,
        breadth: (pct: string) =>
            `Roster breadth${pct} — how well their collection covers the game's archetypes.`,
    },
} as const;

/** Whose rating it explains: the viewer's own (the profile's rail, the roster) or another player's (the card). */
export type AccountRatingSubject = 'own' | 'player';

export function AccountRatingInfo({
    config,
    subject = 'own',
    className,
}: {
    /** The rating settings; without them the weights are left out. */
    config: AccountRatingConfig | undefined;
    /** `own` (default): "your collection"; `player`: another player's, in neutral words. */
    subject?: AccountRatingSubject;
    /** Extra classes for the trigger. */
    className?: string;
}) {
    const weights = ratingWeights(config);
    const words = subject === 'player' ? ACCOUNT_RATING_TEXT.player : ACCOUNT_RATING_TEXT;
    return (
        <InfoPopover
            label={ACCOUNT_RATING_TEXT.label}
            heading={ACCOUNT_RATING_TEXT.heading}
            list={[words.depth(weights.depth), words.breadth(weights.breadth)]}
            foot={`${ACCOUNT_RATING_TEXT.weights} ${ACCOUNT_RATING_TEXT.foot}`}
            className={className}
        >
            {words.text}
        </InfoPopover>
    );
}
