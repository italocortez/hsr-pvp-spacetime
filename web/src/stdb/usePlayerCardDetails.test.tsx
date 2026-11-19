import type { Achievement, HsrCharacter } from '@bindings/types';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { NO_DETAILS, type PlayerCardModel } from '@/components/PlayerCard/playerCardModel';
import { MockConnection, MockTable } from '@/test/mockConnection';
import { avatarCharacterQuery } from './avatarCharacter';
import { StdbConnectionContext } from './connectionContext';
import { achievementByIdQuery, usePlayerCardDetails } from './usePlayerCardDetails';

/*
 * T-S14.5e fix (review test gap 5): the open player card's own data as a unit. Nothing is subscribed while the card is
 * closed; the title is `failed` when its subscription is ready without the row (a title deleted by staff) and when the
 * subscription fails; a failed portrait leaves the title intact. No network.
 */

const PLAYER: PlayerCardModel = {
    userId: 41,
    displayName: 'Amaru',
    username: 'amaru',
    avatarCharacterName: 'robin',
    titleId: 5,
    activeAccountRating: 685,
    accountCount: 2,
};
const ROBIN = 'https://example.ufs.sh/f/robin';

let conn: MockConnection;
let achievement: MockTable<Achievement>;
beforeEach(() => {
    conn = new MockConnection();
    achievement = new MockTable<Achievement>();
    Object.assign(conn.db, { achievement });
});

function wrapper({ children }: { children: ReactNode }) {
    return <StdbConnectionContext.Provider value={conn}>{children}</StdbConnectionContext.Provider>;
}

const render = (enabled: boolean, player: PlayerCardModel = PLAYER) =>
    renderHook(({ on }) => usePlayerCardDetails(player, on), {
        wrapper,
        initialProps: { on: enabled },
    });

describe('usePlayerCardDetails', () => {
    it('closed: subscribes nothing and gives no details', () => {
        const { result } = render(false);
        expect(conn.subscriptions).toHaveLength(0);
        expect(result.current).toEqual(NO_DETAILS);
    });

    it('open: the portrait and the title once their rows are in; closing drops both queries', () => {
        conn.db.hsrCharacter.seed({ name: 'robin', imageUrl: ROBIN } as unknown as HsrCharacter);
        achievement.seed({ id: 5, name: 'Bracket Breaker' } as unknown as Achievement);
        const { result, rerender } = render(true);
        expect(conn.liveQueries()).toEqual([
            avatarCharacterQuery('robin'),
            achievementByIdQuery(5),
        ]);
        act(() => conn.applyAll());
        expect(result.current).toEqual({
            imageUrl: ROBIN,
            titleName: 'Bracket Breaker',
            titleState: 'ready',
        });
        rerender({ on: false });
        expect(conn.liveQueries()).toEqual([]);
        expect(result.current).toEqual(NO_DETAILS);
    });

    it('the title is failed when its subscription is ready without the row', () => {
        const { result } = render(true);
        expect(result.current.titleState).toBe('loading');
        act(() => conn.apply(achievementByIdQuery(5)));
        expect(result.current.titleState).toBe('failed');
        expect(result.current.titleName).toBeUndefined();
    });

    it('the title is failed when its subscription fails', () => {
        const { result } = render(true);
        act(() => {
            conn.live()
                .find((s) => s.query === achievementByIdQuery(5))
                ?.fail('no such table');
        });
        expect(result.current.titleState).toBe('failed');
    });

    it('a failed portrait leaves the title intact', () => {
        achievement.seed({ id: 5, name: 'Bracket Breaker' } as unknown as Achievement);
        const { result } = render(true);
        act(() => {
            conn.live()
                .find((s) => s.query === avatarCharacterQuery('robin'))
                ?.fail('refused');
            conn.apply(achievementByIdQuery(5));
        });
        expect(result.current).toEqual({
            imageUrl: undefined,
            titleName: 'Bracket Breaker',
            titleState: 'ready',
        });
    });

    it('no title worn and no avatar: no query, title none', () => {
        const { result } = render(true, { ...PLAYER, titleId: undefined, avatarCharacterName: '' });
        expect(conn.subscriptions).toHaveLength(0);
        expect(result.current.titleState).toBe('none');
    });
});
