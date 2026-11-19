import type { HsrCharacter } from '@bindings/types';
import { act, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MockConnection, profileRow } from '@/test/mockConnection';
import { renderWithConnection } from '@/test/renderWithConnection';
import { avatarCharacterQuery } from './avatarCharacter';

/*
 * T-S14.5a2 (A231 item 9): the shell's one subscription of the viewer's avatar character row, through the real App
 * and shell with the mock connection: nothing for a visitor, one filtered row for a member or a guest, a new avatar
 * replaces the query, and the bar's chip shows the picture with the initial under it. No network.
 */

function character(name: string): HsrCharacter {
    return {
        name,
        displayName: name,
        imageUrl: `https://example.ufs.sh/f/${name}`,
    } as HsrCharacter;
}

const characterQueries = (conn: MockConnection) =>
    conn.liveQueries().filter((q) => q.includes('"hsr_character"'));

let conn: MockConnection;
beforeEach(() => {
    conn = new MockConnection();
});

describe('the avatar character row (shell)', () => {
    it('a visitor: no character query at all', async () => {
        renderWithConnection('/', conn);
        act(() => conn.applyAll());
        expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
        expect(characterQueries(conn)).toEqual([]);
    });

    it.each([
        ['member', false, 'Kafka'],
        ['guest', true, 'Kafka Guest'],
    ])(
        'a %s: one filtered row; the chip shows its picture over the initial',
        async (_l, isGuest, chipName) => {
            conn.db.hsrCharacter.seed(character('kafka'));
            renderWithConnection('/', conn);
            conn.db.viewMyProfile.seed(profileRow({ isGuest }));
            act(() => conn.applyAll());
            const chip = await screen.findByRole('button', { name: chipName });
            await waitFor(() =>
                expect(characterQueries(conn)).toEqual([avatarCharacterQuery('kafka')]),
            );
            act(() => conn.apply(avatarCharacterQuery('kafka')));
            await waitFor(() =>
                expect(chip.querySelector('img')).toHaveAttribute(
                    'src',
                    'https://example.ufs.sh/f/kafka',
                ),
            );
            expect(chip).toHaveTextContent('K');
        },
    );

    it('a new avatar replaces the query; the old one is dropped', async () => {
        conn.db.hsrCharacter.seed(character('kafka'), character('acheron'));
        renderWithConnection('/', conn);
        const row = profileRow();
        conn.db.viewMyProfile.seed(row);
        act(() => conn.applyAll());
        await waitFor(() =>
            expect(characterQueries(conn)).toEqual([avatarCharacterQuery('kafka')]),
        );
        act(() => conn.db.viewMyProfile.update(row, { ...row, avatarCharacterName: 'acheron' }));
        await waitFor(() =>
            expect(characterQueries(conn)).toEqual([avatarCharacterQuery('acheron')]),
        );
        act(() => conn.apply(avatarCharacterQuery('acheron')));
        const chip = screen.getByRole('button', { name: 'Kafka' });
        await waitFor(() =>
            expect(chip.querySelector('img')).toHaveAttribute(
                'src',
                'https://example.ufs.sh/f/acheron',
            ),
        );
    });

    it('signing out drops the query', async () => {
        renderWithConnection('/', conn);
        const row = profileRow();
        conn.db.viewMyProfile.seed(row);
        act(() => conn.applyAll());
        await waitFor(() => expect(characterQueries(conn)).toHaveLength(1));
        act(() => conn.db.viewMyProfile.delete(row));
        await waitFor(() => expect(characterQueries(conn)).toEqual([]));
    });
});
