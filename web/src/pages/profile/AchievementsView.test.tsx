import type {
    Achievement,
    HsrCharacter,
    MyMmrRatingRow,
    MyProfileRow,
    UserAchievementViewRow,
} from '@bindings/types';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SenderError } from 'spacetimedb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setConnectionStatus } from '@/stdb/connectionStatus';
import { LAYER0_QUERIES } from '@/stdb/layer0';
import { isReferenceSetRequested } from '@/stdb/referenceSet';
import { MockTable, profileRow } from '@/test/mockConnection';
import { signInConnection } from '@/test/mockSignIn';
import { renderWithConnection } from '@/test/renderWithConnection';
import { AchievementsPanel } from './AchievementsPanel';
import { ALL_ACHIEVEMENTS_QUERY, MY_ACHIEVEMENTS_QUERY } from './achievementsModel';
import { MY_STATS_QUERY } from './profileModel';

/*
 * T-S14.5e: the achievements view (`/profile/achievements`) through the real route tree with the mock connection: its
 * two subscriptions (every achievement, the viewer's titles; never the reference set), dropped on leaving; the list in
 * the mockup's order; equipping and unequipping through `set_displayed_achievement` with the worn title read from the
 * profile row; the module's refusal; a guest; a failed subscription. No network.
 */

beforeEach(() => {
    setConnectionStatus({ state: 'connected' });
});

function achievement(
    id: number,
    name: string,
    rarity: 'Rare' | 'Epic' | 'Legendary',
    over: Partial<Achievement> = {},
): Achievement {
    return {
        id,
        name,
        description: `${name}: what it takes`,
        rarity: { tag: rarity },
        isManualOnly: false,
        maxAwards: undefined,
        createdById: 0,
        createdDate: { microsSinceUnixEpoch: 0n },
        lastModifiedById: 0,
        lastModifiedDate: { microsSinceUnixEpoch: 0n },
        ...over,
    } as unknown as Achievement;
}

const award = (achievementId: number, iso: string): UserAchievementViewRow =>
    ({
        achievementId,
        awardedAt: { microsSinceUnixEpoch: BigInt(Date.parse(iso)) * 1000n },
    }) as unknown as UserAchievementViewRow;

function setup(over: Partial<MyProfileRow> = {}, path = '/profile/achievements') {
    const conn = signInConnection();
    const tables = {
        achievement: new MockTable<Achievement>(),
        viewMyAchievements: new MockTable<UserAchievementViewRow>(), // T-S14.5v (A233 item 21): was viewUserAchievements
        viewMyMmrRatings: new MockTable<MyMmrRatingRow>(),
    };
    Object.assign(conn.db, tables);
    const setDisplayedAchievement = vi.fn(async () => {});
    Object.assign(conn.reducers, { setDisplayedAchievement });
    const profile = profileRow({
        id: 7,
        displayName: 'Kafka',
        hasDiscordLinked: true,
        displayedAchievementId: 3,
        ...over,
    });
    conn.db.viewMyProfile.seed(profile);
    conn.db.hsrCharacter.seed({
        name: 'kafka',
        displayName: 'Kafka',
        imageUrl: '',
    } as unknown as HsrCharacter);
    tables.achievement.seed(
        achievement(1, 'Veteran', 'Rare'),
        achievement(2, 'MMR Elite', 'Epic'),
        achievement(3, 'Solar First', 'Legendary', { maxAwards: 1, isManualOnly: true }),
    );
    tables.viewMyAchievements.seed(
        award(1, '2026-09-30T12:00:00Z'),
        award(3, '2026-03-14T12:00:00Z'),
    );
    const rendered = renderWithConnection(path, conn);
    act(() => conn.apply(LAYER0_QUERIES.profile));
    return { conn, tables, profile, setDisplayedAchievement, ...rendered };
}

async function loaded(conn: ReturnType<typeof setup>['conn']) {
    await waitFor(() => expect(conn.liveQueries()).toContain(ALL_ACHIEVEMENTS_QUERY));
    act(() => conn.applyAll());
    await screen.findByRole('heading', { level: 3, name: 'Solar First' });
}

const rowOf = (name: string) =>
    screen.getByRole('heading', { level: 3, name }).closest('li') as HTMLElement;

describe('/profile/achievements', () => {
    it('subscribes every achievement and the viewer’s titles, never the reference set; drops them on leaving', async () => {
        const user = userEvent.setup();
        const { conn, router } = setup();
        await loaded(conn);
        expect(conn.liveQueries()).toContain(MY_ACHIEVEMENTS_QUERY);
        expect(conn.liveQueries()).not.toContain(MY_STATS_QUERY);
        expect(isReferenceSetRequested()).toBe(false);
        await user.click(screen.getByRole('link', { name: 'Back to profile' }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
        expect(conn.liveQueries()).not.toContain(ALL_ACHIEVEMENTS_QUERY);
        expect(conn.liveQueries()).not.toContain(MY_ACHIEVEMENTS_QUERY);
    });

    it('lists earned titles first, the worn one marked, locked ones after; the filter narrows the list', async () => {
        const user = userEvent.setup();
        const { conn } = setup();
        await loaded(conn);
        const names = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
        expect(names).toEqual(['Solar First', 'Veteran', 'MMR Elite']);
        const solar = rowOf('Solar First');
        expect(within(solar).getByText('Equipped')).toBeInTheDocument();
        expect(within(solar).getByText('Unique')).toBeInTheDocument();
        expect(within(solar).getByText('Awarded by organizers')).toBeInTheDocument();
        expect(within(solar).getByText('Earned Mar 14, 2026')).toBeInTheDocument();
        expect(within(rowOf('MMR Elite')).getByText('Locked')).toBeInTheDocument();
        expect(within(rowOf('MMR Elite')).queryByRole('button')).toBeNull();

        await user.click(screen.getByRole('button', { name: 'Locked (1)' }));
        expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
            'MMR Elite',
        ]);
        await user.click(screen.getByRole('button', { name: 'Earned (2)' }));
        expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2);
    });

    // T-S14.5w (A233 item 19): no Equip button; the earned card is a toggle named by the title, pressed when worn.
    it('a press on an earned card calls set_displayed_achievement; the mark follows the profile row; focus stays on the card', async () => {
        const user = userEvent.setup();
        const { conn, profile, setDisplayedAchievement } = setup();
        await loaded(conn);
        expect(screen.queryByRole('button', { name: /^(Equip|Unequip)/ })).toBeNull();
        const button = within(rowOf('Veteran')).getByRole('button', { name: 'Veteran' });
        expect(button).toHaveAttribute('aria-pressed', 'false');
        await user.click(button);
        expect(setDisplayedAchievement).toHaveBeenCalledWith({
            targetUserId: undefined,
            achievementId: 1,
        });
        // The module's answer comes back through the profile row (Layer 0), not a copy kept by the page.
        act(() => conn.db.viewMyProfile.update(profile, { ...profile, displayedAchievementId: 1 }));
        await waitFor(() =>
            expect(within(rowOf('Veteran')).getByText('Equipped')).toBeInTheDocument(),
        );
        expect(button).toHaveAttribute('aria-pressed', 'true');
        expect(button).toHaveFocus();
        expect(screen.getByText('“Veteran” is now your title.')).toBeInTheDocument();
        expect(within(rowOf('Solar First')).queryByText('Equipped')).toBeNull();
    });

    // T-S14.5w (A233 item 19): the card is a real button for the keyboard; a locked card is no control.
    it('an earned card answers Enter and Space and looks like a control; a locked card does not', async () => {
        const user = userEvent.setup();
        const { conn, setDisplayedAchievement } = setup();
        await loaded(conn);
        expect(rowOf('Veteran')).toHaveAttribute('data-interactive');
        expect(rowOf('Solar First')).toHaveAttribute('data-pressed');
        expect(rowOf('MMR Elite')).not.toHaveAttribute('data-interactive');
        expect(within(rowOf('MMR Elite')).queryByRole('button', { name: 'MMR Elite' })).toBeNull();
        screen.getByRole('button', { name: 'Veteran' }).focus();
        await user.keyboard('{Enter}');
        expect(setDisplayedAchievement).toHaveBeenLastCalledWith({
            targetUserId: undefined,
            achievementId: 1,
        });
        await waitFor(() =>
            expect(screen.getByRole('button', { name: 'Veteran' })).not.toHaveAttribute(
                'aria-disabled',
            ),
        );
        screen.getByRole('button', { name: 'Solar First' }).focus();
        await user.keyboard(' ');
        expect(setDisplayedAchievement).toHaveBeenLastCalledWith({
            targetUserId: undefined,
            achievementId: undefined,
        });
    });

    // T-S14.5w fix pass (review M3): an earned card that is not worn looks pressable on every screen: the line under the
    // filter and the resting ring in the mark's place (decorative); not on the worn card, a locked one or a guest's.
    it('the line that says what a press does, and the resting ring on an earned card that is not worn', async () => {
        const { conn } = setup();
        await loaded(conn);
        expect(
            screen.getByText('Press a title you earned to wear it. Press it again to take it off.'),
        ).toBeInTheDocument();
        const ring = (name: string) => rowOf(name).querySelector('[data-toggle-ring]');
        expect(ring('Veteran')).toHaveAttribute('aria-hidden', 'true');
        expect(ring('Solar First')).toBeNull();
        expect(ring('MMR Elite')).toBeNull();
    });

    it('a guest sees neither the line nor a ring', async () => {
        const { conn } = setup({
            isGuest: true,
            hasDiscordLinked: false,
            username: 'guest_0a1b2c3d',
            displayedAchievementId: undefined,
        });
        await loaded(conn);
        expect(screen.queryByText(/Press a title you earned/)).toBeNull();
        expect(document.querySelector('[data-toggle-ring]')).toBeNull();
    });

    it('a press on the worn card takes the title off (no id)', async () => {
        const user = userEvent.setup();
        const { conn, setDisplayedAchievement } = setup();
        await loaded(conn);
        const worn = screen.getByRole('button', { name: 'Solar First', pressed: true });
        await user.click(worn);
        expect(setDisplayedAchievement).toHaveBeenCalledWith({
            targetUserId: undefined,
            achievementId: undefined,
        });
        expect(await screen.findByText('Your title is removed.')).toBeInTheDocument();
    });

    it('shows the module’s refusal; one call at a time', async () => {
        const user = userEvent.setup();
        const { conn, setDisplayedAchievement } = setup();
        let refuse: (e: Error) => void = () => {};
        setDisplayedAchievement.mockImplementation(
            () =>
                new Promise<void>((_, reject) => {
                    refuse = reject;
                }),
        );
        await loaded(conn);
        // T-S14.5w (A233 item 19): the cards are the controls; the pressed one's mark says what is on its way.
        await user.click(screen.getByRole('button', { name: 'Veteran' }));
        expect(within(rowOf('Veteran')).getByText('Equipping…')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Veteran' })).toHaveAttribute(
            'aria-disabled',
            'true',
        );
        await user.click(screen.getByRole('button', { name: 'Solar First' }));
        expect(setDisplayedAchievement).toHaveBeenCalledTimes(1);
        await act(async () => refuse(new SenderError('User has not earned this achievement.')));
        expect(
            await screen.findByText('User has not earned this achievement.'),
        ).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Veteran' })).not.toHaveAttribute(
            'aria-disabled',
            'true',
        );
    });

    // T-S14.5w (A233 item 19): a guest's cards are not controls at all (no toggle).
    it('a guest sees what they earned, no Equip buttons, and a Link Discord note', async () => {
        const { conn } = setup({
            isGuest: true,
            hasDiscordLinked: false,
            username: 'guest_0a1b2c3d',
            displayedAchievementId: undefined,
        });
        await loaded(conn);
        expect(screen.getByText(/Guests can earn titles but cannot wear one/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Link Discord' })).toHaveAttribute(
            'aria-haspopup',
            'dialog',
        );
        expect(screen.queryByRole('button', { name: /^Equip/ })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Veteran' })).toBeNull();
        // No card is a toggle (the filter's buttons above the list are pressed buttons too).
        const list = rowOf('Veteran').closest('ul') as HTMLElement;
        expect(
            within(list)
                .queryAllByRole('button')
                .filter((b) => b.hasAttribute('aria-pressed')),
        ).toHaveLength(0);
        expect(rowOf('Veteran')).not.toHaveAttribute('data-interactive');
        expect(within(rowOf('Veteran')).getByText('Earned Sep 30, 2026')).toBeInTheDocument();
    });

    it('nothing earned: the invitation', async () => {
        const { conn, tables } = setup({ displayedAchievementId: undefined });
        tables.viewMyAchievements.rows = [];
        await loaded(conn);
        expect(screen.getByText('No titles earned yet')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Earned (0)' })).toBeInTheDocument();
    });

    // T-S14.5e fix (review M1, test gap 1): the live region is in the page before the first action, so the result is
    // announced; the same element then holds the text.
    it('the status region exists, empty, before the first action and holds the result after', async () => {
        const user = userEvent.setup();
        const { conn } = setup();
        await loaded(conn);
        const region = document.querySelector('[data-achievements-status]') as HTMLElement;
        expect(region).not.toBeNull();
        expect(region).toHaveAttribute('role', 'status');
        expect(region).toBeEmptyDOMElement();
        // T-S14.5w (A233 item 19): the card's own control, named by the title.
        await user.click(screen.getByRole('button', { name: 'Veteran' }));
        await waitFor(() => expect(region).toHaveTextContent('“Veteran” is now your title.'));
        expect(document.querySelector('[data-achievements-status]')).toBe(region);
    });

    // T-S14.5e fix (review test gap 2): the other refusals as shown text.
    it.each([
        ['a guest', 'Guests cannot set displayed achievements.'],
        ['maintenance', 'The site is in maintenance. Please try again later.'],
        ['a suspended account', 'Your account is suspended.'],
    ])('shows the module’s refusal for %s', async (_case, text) => {
        const user = userEvent.setup();
        const { conn, setDisplayedAchievement } = setup();
        setDisplayedAchievement.mockImplementation(async () => {
            throw new SenderError(text);
        });
        await loaded(conn);
        // T-S14.5w (A233 item 19): the card's own control, named by the title.
        await user.click(screen.getByRole('button', { name: 'Veteran' }));
        const region = document.querySelector('[data-achievements-status]') as HTMLElement;
        await waitFor(() => expect(region).toHaveTextContent(text));
    });

    it('not connected: nothing is sent and the page says so', async () => {
        const user = userEvent.setup();
        const { conn, setDisplayedAchievement } = setup();
        await loaded(conn);
        act(() => setConnectionStatus({ state: 'reconnecting', reason: 'socket closed' }));
        // T-S14.5w (A233 item 19): the card's own control, named by the title.
        await user.click(screen.getByRole('button', { name: 'Veteran' }));
        expect(setDisplayedAchievement).not.toHaveBeenCalled();
        const region = document.querySelector('[data-achievements-status]') as HTMLElement;
        await waitFor(() =>
            expect(region).toHaveTextContent('Not connected to the server. Nothing was changed.'),
        );
    });

    // T-S14.5e fix (review test gap 3): two presses of the same button in one go send one call.
    it('a double press on the same button sends one call', async () => {
        const { conn, setDisplayedAchievement } = setup();
        setDisplayedAchievement.mockImplementation(() => new Promise<void>(() => {}));
        await loaded(conn);
        // T-S14.5w (A233 item 19): the card's own control, named by the title.
        const button = screen.getByRole('button', { name: 'Veteran' });
        act(() => {
            fireEvent.click(button);
            fireEvent.click(button);
        });
        expect(setDisplayedAchievement).toHaveBeenCalledTimes(1);
    });

    it('a failed subscription says so', async () => {
        const { conn } = setup();
        await waitFor(() => expect(conn.liveQueries()).toContain(ALL_ACHIEVEMENTS_QUERY));
        act(() => {
            conn.live()
                .find((s) => s.query === MY_ACHIEVEMENTS_QUERY)
                ?.fail('no such view');
        });
        expect(
            await screen.findByText(
                'Achievements could not be loaded. Reload the page to try again.',
            ),
        ).toBeInTheDocument();
    });
});

// T-S14.5e fix (review L3): a call that never answers does not hold the buttons.
describe('AchievementsPanel: the time limit on an answer', () => {
    it('past the limit the buttons come back and the status says the result is unknown', async () => {
        const user = userEvent.setup();
        const onEquip = vi.fn(() => new Promise<void>(() => {}));
        render(
            <AchievementsPanel
                state="ready"
                items={[
                    {
                        id: 1,
                        name: 'Veteran',
                        description: 'Play a lot',
                        rarity: 'Rare',
                        unique: false,
                        manualOnly: false,
                        earnedAt: Date.parse('2026-09-30T12:00:00Z'),
                    },
                ]}
                equippedId={undefined}
                canEquip
                onEquip={onEquip}
                errorText={() => 'failed'}
                answerWaitMs={20}
            />,
        );
        // T-S14.5w (A233 item 19): the card's own control; "Equipping…" is its mark while the call is on its way.
        await user.click(screen.getByRole('button', { name: 'Veteran' }));
        expect(screen.getByRole('button', { name: 'Veteran' })).toHaveAttribute(
            'aria-disabled',
            'true',
        );
        expect(screen.getByText('Equipping…')).toBeInTheDocument();
        expect(
            await screen.findByText(
                'No answer from the server. The result is unknown: reload and check.',
            ),
        ).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Veteran' })).not.toHaveAttribute(
            'aria-disabled',
            'true',
        );
    });
});
