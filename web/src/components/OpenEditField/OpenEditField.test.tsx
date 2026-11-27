import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    type InlineEditFlush,
    RETURN_GRACE_MS,
} from '@/components/InlineEditField/InlineEditField';
import { OpenEditField } from './OpenEditField';

/*
 * T-S14.5w (A233 items 2 and 9): the shared always-open field and the pencil field's guards: Enter and leaving save,
 * Escape puts the saved value back, unchanged text and a refused rule send nothing, a shown refusal is not resent by
 * leaving, the window's return click does not save (the next click elsewhere does), a blur while the window lost
 * focus saves nothing, and the leave guard's flush saves a changed draft and waits for a save in flight. T-S14.5w fix
 * pass (review M4): without a change typed since focus the draft follows the saved value and leaving saves nothing.
 */

const blank = (draft: string) => (draft.trim() ? null : 'Display label cannot be empty');

function setup(onSave = vi.fn(async (_: string) => null as string | null)) {
    const flush: { current: InlineEditFlush | null } = { current: null };
    render(
        <>
            <span id="label">Account name</span>
            <OpenEditField
                labelledBy="label"
                value="Main"
                maxLength={32}
                validate={blank}
                onSave={onSave}
                flushRef={flush}
                hint="Up to 32 characters."
            />
            <button type="button">Elsewhere</button>
        </>,
    );
    return { onSave, flush, field: screen.getByRole('textbox', { name: 'Account name' }) };
}

const waitPastGrace = () =>
    act(async () => new Promise((r) => setTimeout(r, RETURN_GRACE_MS + 50)));

describe('OpenEditField', () => {
    afterEach(() => vi.restoreAllMocks());

    it('Enter saves; unchanged text sends nothing; Escape puts the saved value back; the hint shows under it', async () => {
        const user = userEvent.setup();
        const { onSave, field } = setup();
        expect(field).toHaveAccessibleDescription('Up to 32 characters.');
        await user.click(field);
        await user.keyboard('{Enter}');
        expect(onSave).not.toHaveBeenCalled();
        await user.type(field, ' EU');
        await user.keyboard('{Escape}');
        expect(field).toHaveValue('Main');
        await user.type(field, ' EU{Enter}');
        expect(onSave).toHaveBeenCalledWith('Main EU');
        expect(field).toHaveFocus();
    });

    it('leaving with Tab or a click saves; a refused rule sends nothing and says why', async () => {
        const user = userEvent.setup();
        const { onSave, field } = setup();
        await user.click(field);
        await user.clear(field);
        await user.tab();
        expect(onSave).not.toHaveBeenCalled();
        // Shown under the field and read out (the status line holds it too).
        expect(screen.getAllByText('Display label cannot be empty')).toHaveLength(2);
        expect(field).toHaveAttribute('aria-invalid', 'true');
        await user.type(field, 'Alt');
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        expect(onSave).toHaveBeenCalledWith('Alt');
    });

    it('a refusal shows under the field; leaving again does not resend it; Enter does', async () => {
        const user = userEvent.setup();
        const { onSave, field } = setup(vi.fn(async () => 'HSR account not found'));
        await user.type(field, '2{Enter}');
        expect(await screen.findAllByText('HSR account not found')).toHaveLength(2);
        expect(field).toHaveAttribute('aria-invalid', 'true');
        await user.tab();
        expect(onSave).toHaveBeenCalledTimes(1);
        await user.click(field);
        await user.keyboard('{Enter}');
        expect(onSave).toHaveBeenCalledTimes(2);
    });

    it('a blur while the window lost focus saves nothing', async () => {
        const user = userEvent.setup();
        const { onSave, field } = setup();
        await user.type(field, '2');
        vi.spyOn(document, 'hasFocus').mockReturnValue(false);
        act(() => field.blur());
        expect(onSave).not.toHaveBeenCalled();
        expect(field).toHaveValue('Main2');
    });

    it('the click that brings the window back does not save; the next click elsewhere does', async () => {
        const user = userEvent.setup();
        const { onSave, field } = setup();
        await user.type(field, '2');
        act(() => {
            window.dispatchEvent(new FocusEvent('focus'));
        });
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        expect(onSave).not.toHaveBeenCalled();
        expect(field).toHaveValue('Main2');
        await waitPastGrace();
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        expect(onSave).toHaveBeenCalledWith('Main2');
        expect(onSave).toHaveBeenCalledTimes(1);
    });

    // T-S14.5w fix pass (review M4, test gap 3): a rename made elsewhere while the field has focus and nothing was typed
    // replaces the draft, and leaving sends nothing (the old name is never sent back over the new one).
    it('a new saved value while focused with nothing typed: the draft follows it; Tab and the leave guard send nothing', async () => {
        const user = userEvent.setup();
        const onSave = vi.fn(async (_: string) => null as string | null);
        const flush: { current: InlineEditFlush | null } = { current: null };
        const view = (value: string) => (
            <>
                <span id="label">Account name</span>
                <OpenEditField
                    labelledBy="label"
                    value={value}
                    maxLength={32}
                    validate={blank}
                    onSave={onSave}
                    flushRef={flush}
                />
                <button type="button">Elsewhere</button>
            </>
        );
        const { rerender } = render(view('Main'));
        const field = screen.getByRole('textbox', { name: 'Account name' });
        await user.click(field);
        expect(field).toHaveFocus();
        rerender(view('Renamed elsewhere'));
        expect(field).toHaveValue('Renamed elsewhere');
        expect(await flush.current?.()).toBe(true);
        await user.tab();
        await user.click(field);
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        expect(onSave).not.toHaveBeenCalled();
    });

    it('typing back to the saved value is no change: a new saved value still replaces it', async () => {
        const user = userEvent.setup();
        const onSave = vi.fn(async (_: string) => null as string | null);
        const view = (value: string) => (
            <>
                <span id="label">Account name</span>
                <OpenEditField labelledBy="label" value={value} maxLength={32} onSave={onSave} />
            </>
        );
        const { rerender } = render(view('Main'));
        const field = screen.getByRole('textbox', { name: 'Account name' });
        await user.type(field, '2{Backspace}');
        expect(field).toHaveValue('Main');
        rerender(view('Renamed elsewhere'));
        expect(field).toHaveValue('Renamed elsewhere');
        await user.tab();
        expect(onSave).not.toHaveBeenCalled();
    });

    it('with a change typed, a new saved value does not replace the draft; leaving saves the typed name (as before)', async () => {
        const user = userEvent.setup();
        const onSave = vi.fn(async (_: string) => null as string | null);
        const view = (value: string) => (
            <>
                <span id="label">Account name</span>
                <OpenEditField labelledBy="label" value={value} maxLength={32} onSave={onSave} />
            </>
        );
        const { rerender } = render(view('Main'));
        const field = screen.getByRole('textbox', { name: 'Account name' });
        await user.type(field, ' EU');
        rerender(view('Renamed elsewhere'));
        expect(field).toHaveValue('Main EU');
        await user.tab();
        expect(onSave).toHaveBeenCalledWith('Main EU');
    });

    it('after a save, a later rename elsewhere replaces the draft again while the field keeps focus', async () => {
        const user = userEvent.setup();
        const onSave = vi.fn(async (_: string) => null as string | null);
        const view = (value: string) => (
            <>
                <span id="label">Account name</span>
                <OpenEditField labelledBy="label" value={value} maxLength={32} onSave={onSave} />
            </>
        );
        const { rerender } = render(view('Main'));
        const field = screen.getByRole('textbox', { name: 'Account name' });
        await user.type(field, ' EU{Enter}');
        expect(onSave).toHaveBeenCalledWith('Main EU');
        rerender(view('Main EU'));
        rerender(view('Renamed elsewhere'));
        expect(field).toHaveFocus();
        expect(field).toHaveValue('Renamed elsewhere');
        await user.tab();
        expect(onSave).toHaveBeenCalledTimes(1);
    });

    it('the leave guard: a changed draft is saved; a save in flight is waited for', async () => {
        const user = userEvent.setup();
        let finish: (v: string | null) => void = () => {};
        const onSave = vi.fn(
            () =>
                new Promise<string | null>((resolve) => {
                    finish = resolve;
                }),
        );
        const { flush, field } = setup(onSave);
        await user.type(field, '2');
        let answer: boolean | undefined;
        const asked = flush.current?.().then((v) => {
            answer = v;
        });
        await waitFor(() => expect(onSave).toHaveBeenCalledWith('Main2'));
        // A second ask while the save is on its way waits on the same save.
        const again = flush.current?.();
        expect(answer).toBeUndefined();
        await act(async () => finish(null));
        await asked;
        expect(answer).toBe(true);
        expect(await again).toBe(true);
        expect(onSave).toHaveBeenCalledTimes(1);
    });
});
