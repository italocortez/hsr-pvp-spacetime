import type { Achievement, HsrCharacter } from '@bindings/types';
import type { PlayerCardDetails, PlayerCardModel } from '@/components/PlayerCard/playerCardModel';
import { NO_DETAILS } from '@/components/PlayerCard/playerCardModel';
import { avatarCharacterQuery } from './avatarCharacter';
import { useStdbConnection } from './connectionContext';
import { useRouteSubscriptions } from './useRouteSubscriptions';
import { useRows } from './useRows';

/*
 * What an open player card reads besides its own row (S14.5e): the avatar character's one `hsr_character` row (the
 * portrait) and the worn title's one `achievement` row (its name). Two filtered queries of one row each, subscribed
 * only while `enabled` (the card is open) and dropped when it closes or the page is left: never the reference set,
 * and nothing for a card nobody opened (research 7.2: portraits only when the peek opens). Like the create dialog's
 * queries (docs/frontend/subscriptions.md S14.4c), these are a dialog's own: they may overlap a row the page already
 * holds (the viewer's own avatar or title), which costs at most that row once more. Separate subscriptions, so a
 * failed title does not hide the portrait. Plain SQL: no SDK import.
 */

const NONE: readonly string[] = [];

/** One achievement row by id (the worn title). */
export function achievementByIdQuery(id: number): string {
    return `SELECT * FROM "achievement" WHERE "achievement"."id" = ${Math.trunc(id)}`;
}

export function usePlayerCardDetails(
    player: PlayerCardModel | undefined,
    enabled: boolean,
): PlayerCardDetails {
    const db = useStdbConnection()?.db;
    const avatarName = enabled && player ? player.avatarCharacterName : '';
    const titleId = enabled && player ? player.titleId : undefined;

    const portrait = useRouteSubscriptions(
        avatarName !== '' ? [avatarCharacterQuery(avatarName)] : NONE,
    );
    const title = useRouteSubscriptions(
        titleId !== undefined && db?.achievement ? [achievementByIdQuery(titleId)] : NONE,
    );
    const characters = useRows<HsrCharacter>((c) => c.db.hsrCharacter, portrait.ready);
    const achievements = useRows<Achievement>((c) => c.db.achievement, title.ready);

    if (!enabled || !player) return NO_DETAILS;
    const character = avatarName ? characters.find((c) => c.name === avatarName) : undefined;
    const achievement =
        titleId !== undefined ? achievements.find((a) => a.id === titleId) : undefined;
    let titleState: PlayerCardDetails['titleState'];
    if (titleId === undefined) titleState = 'none';
    else if (achievement) titleState = 'ready';
    // No table on this connection, a failed query, or a title that no longer exists (deleted by staff).
    else if (!db?.achievement || title.error !== undefined || title.ready) titleState = 'failed';
    else titleState = 'loading';
    return {
        imageUrl: character?.imageUrl || undefined,
        titleName: achievement?.name,
        titleState,
    };
}
