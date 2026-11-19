import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    InlineEditField,
    type InlineEditFieldProps,
    type InlineEditFlush,
} from './InlineEditField';

/*
 * T-S14.5a: the shared in-place edit field. S14.5a2 (A231 item 3): one form, the mockup's in-place field; the boxed
 * "panel" form (L1 option B) and its two cases went with it.
 */

function setup(onSave = vi.fn(async (_: string) => null as string | null)) {
    render(
        <InlineEditField
            label="Name"
            editLabel="Edit name"
            value="Kafka"
            maxLength={32}
            validate={(v) => (v.trim() === '' ? 'Name cannot be empty' : null)}
            onSave={onSave}
        >
            <h1>Kafka</h1>
        </InlineEditField>,
    );
    return { onSave };
}

describe('InlineEditField', () => {
    it('inline: leaving the field saves a changed value', async () => {
        const user = userEvent.setup();
        const { onSave } = setup();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '2');
        await user.tab();
        expect(onSave).toHaveBeenCalledWith('Kafka2');
    });

    it('inline: an unchanged value closes without a call; the pencil gets focus back', async () => {
        const user = userEvent.setup();
        const { onSave } = setup();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.keyboard('{Enter}');
        expect(onSave).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Edit name' })).toHaveFocus();
    });

    it('S14.5a2: Escape puts the old value back without a call', async () => {
        const user = userEvent.setup();
        const { onSave } = setup();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '!');
        await user.keyboard('{Escape}');
        expect(screen.getByRole('heading', { name: 'Kafka' })).toBeInTheDocument();
        expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
        expect(onSave).not.toHaveBeenCalled();
    });

    it('S14.5a2: Enter shows the sentence onSave returns and keeps the field', async () => {
        const user = userEvent.setup();
        const onSave = vi.fn(async () => 'Refused.');
        setup(onSave);
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '!{Enter}');
        await waitFor(() => expect(screen.getAllByText('Refused.').length).toBeGreaterThan(0));
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAttribute(
            'aria-invalid',
            'true',
        );
    });

    it('shows the rule’s sentence after a pause in typing', async () => {
        const user = userEvent.setup();
        setup();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.clear(screen.getByRole('textbox', { name: 'Name' }));
        expect(
            await screen.findAllByText('Name cannot be empty', {}, { timeout: 2000 }),
        ).not.toHaveLength(0);
    });
});

/* T-S14.5a-fix: leaving the field (review S1 to S3), the read-out of notes (S5), and the new props. */

function setupWith(props: Partial<InlineEditFieldProps> = {}) {
    const onSave = vi.fn(async (_: string) => null as string | null);
    render(
        <>
            <InlineEditField
                label="Name"
                editLabel="Edit name"
                value="kafka"
                maxLength={32}
                validate={(v) => (v.trim() === '' ? 'Name cannot be empty' : null)}
                onSave={onSave}
                {...props}
            >
                <h1>kafka</h1>
            </InlineEditField>
            <button type="button">Elsewhere</button>
        </>,
    );
    return { onSave: (props.onSave as typeof onSave | undefined) ?? onSave };
}

const status = () =>
    screen.getAllByRole('status').find((el) => el.textContent !== '') ?? screen.getByRole('status');

describe('InlineEditField, leaving the field', () => {
    afterEach(() => vi.restoreAllMocks());

    it('S1: a save started by leaving does not pull focus back when it resolves', async () => {
        const user = userEvent.setup();
        let resolve: (v: string | null) => void = () => {};
        const onSave = vi.fn(
            () =>
                new Promise<string | null>((r) => {
                    resolve = r;
                }),
        );
        setupWith({ onSave });
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '2');
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        expect(onSave).toHaveBeenCalledWith('kafka2');
        await act(async () => resolve(null));
        expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
    });

    it('S3: Tab away from a refused draft leaves the field: focus is not pulled back, the rule shows', async () => {
        const user = userEvent.setup();
        const { onSave } = setupWith();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.clear(screen.getByRole('textbox', { name: 'Name' }));
        await user.tab();
        expect(screen.getByRole('textbox', { name: 'Name' })).not.toHaveFocus();
        expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAttribute(
            'aria-invalid',
            'true',
        );
        expect(onSave).not.toHaveBeenCalled();
        // Enter in the field again does refocus and keeps it.
        await user.click(screen.getByRole('textbox', { name: 'Name' }));
        await user.keyboard('{Enter}');
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
    });

    it('S2: a blur while the window has no focus does nothing', async () => {
        const user = userEvent.setup();
        const { onSave } = setupWith();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '2');
        vi.spyOn(document, 'hasFocus').mockReturnValue(false);
        act(() => screen.getByRole('textbox', { name: 'Name' }).blur());
        expect(onSave).not.toHaveBeenCalled();
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('kafka2');
    });

    it('S14.5a2: a blur while the browser tab is hidden does nothing (another tab is not a click elsewhere)', async () => {
        const user = userEvent.setup();
        const { onSave } = setupWith();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '2');
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        act(() => screen.getByRole('textbox', { name: 'Name' }).blur());
        expect(onSave).not.toHaveBeenCalled();
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('kafka2');
    });

    it('S14.5a2: a click elsewhere with a taken draft sends nothing; the field stays open with the note', async () => {
        const user = userEvent.setup();
        const { onSave } = setupWith({ note: { text: 'Taken.', tone: 'error' } });
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '2');
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        expect(onSave).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('kafka2');
        expect(screen.getAllByText('Taken.').length).toBeGreaterThan(0);
        // The old value stays saved: Escape brings it back.
        await user.click(screen.getByRole('textbox', { name: 'Name' }));
        await user.keyboard('{Escape}');
        expect(screen.getByRole('heading', { name: 'kafka' })).toBeInTheDocument();
    });

    it('S5: an error note marks the field invalid and is read out; Enter blocked by it reads it again', async () => {
        const user = userEvent.setup();
        const { onSave } = setupWith({ note: { text: 'Taken.', tone: 'error' } });
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        const field = screen.getByRole('textbox', { name: 'Name' });
        expect(field).toHaveAttribute('aria-invalid', 'true');
        await user.type(field, '2');
        expect(status()).toHaveTextContent('Taken.');
        const before = status().textContent;
        await user.keyboard('{Enter}');
        expect(onSave).not.toHaveBeenCalled();
        expect(field).toHaveFocus();
        // The same sentence with a changed text, so a screen reader reads it again.
        expect(status()).toHaveTextContent('Taken.');
        expect(status().textContent).not.toBe(before);
    });

    it('S5: an ok note is read out, a quiet one is not', async () => {
        const user = userEvent.setup();
        const { rerender } = render(
            <InlineEditField
                label="Name"
                editLabel="Edit name"
                value="kafka"
                maxLength={32}
                note={{ text: 'Available', tone: 'ok' }}
                onSave={async () => null}
            >
                <h1>kafka</h1>
            </InlineEditField>,
        );
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        expect(screen.getByRole('status')).toHaveTextContent('Available');
        rerender(
            <InlineEditField
                label="Name"
                editLabel="Edit name"
                value="kafka"
                maxLength={32}
                note={{ text: 'Checking…', tone: 'quiet' }}
                onSave={async () => null}
            >
                <h1>kafka</h1>
            </InlineEditField>,
        );
        expect(screen.getByRole('status')).toHaveTextContent('');
        expect(screen.getByText('Checking…')).toBeInTheDocument();
    });

    it('transform rewrites the text as typed; whileEditing shows only while editing', async () => {
        const user = userEvent.setup();
        setupWith({
            transform: (raw) => raw.toLowerCase(),
            whileEditing: <h2>Editing heading</h2>,
        });
        expect(screen.queryByRole('heading', { name: 'Editing heading' })).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        expect(screen.getByRole('heading', { name: 'Editing heading' })).toBeInTheDocument();
        await user.type(screen.getByRole('textbox', { name: 'Name' }), 'AB');
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('kafkaab');
    });
});

/*
 * T-S14.5a2-fix (review A2: S1, S2, S3, S5, M1, M3, M4): the cancel button, the window's return click, companions,
 * the leave guard's flush, a refused Enter save after focus moved, and the hint line.
 */

const field = () => screen.getByRole('textbox', { name: 'Name' });
const cancelButton = () => screen.queryByRole('button', { name: 'Cancel editing' });

function setupCompanion(props: Partial<InlineEditFieldProps> = {}) {
    const onSave = vi.fn(async (_: string) => null as string | null);
    const companion = createRef<HTMLButtonElement>();
    render(
        <>
            <button type="button">Before</button>
            <button type="button" ref={companion}>
                About names
            </button>
            <InlineEditField
                label="Name"
                editLabel="Edit name"
                value="kafka"
                maxLength={32}
                onSave={onSave}
                companions={[companion]}
                {...props}
            >
                <h1>kafka</h1>
            </InlineEditField>
            <button type="button">Elsewhere</button>
        </>,
    );
    return { onSave: (props.onSave as typeof onSave | undefined) ?? onSave };
}

describe('InlineEditField, S14.5a2-fix', () => {
    afterEach(() => vi.restoreAllMocks());

    it('S1: no cancel button while typing; one once the field is left open, and it restores the old value', async () => {
        const user = userEvent.setup();
        const { onSave } = setupWith();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(field(), '2');
        expect(cancelButton()).toBeNull();
        await user.clear(field());
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        // Refused by the rule: open, unfocused, with the sentence and a way out that needs no Escape.
        expect(field()).toHaveValue('');
        await user.click(cancelButton() as HTMLElement);
        expect(screen.getByRole('heading', { name: 'kafka' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Edit name' })).toHaveFocus();
        expect(onSave).not.toHaveBeenCalled();
    });

    it('S1: the cancel button shows with an error while the field has focus, and pressing it saves nothing', async () => {
        const user = userEvent.setup();
        const { onSave } = setupWith({ onSave: vi.fn(async () => 'Refused.') });
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(field(), '2{Enter}');
        await waitFor(() => expect(cancelButton()).not.toBeNull());
        expect(field()).toHaveFocus();
        await user.click(cancelButton() as HTMLElement);
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('heading', { name: 'kafka' })).toBeInTheDocument();
    });

    it('S2: the click that brings the window back does not save; the next click elsewhere does', async () => {
        const user = userEvent.setup();
        const { onSave } = setupWith();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(field(), '2');
        act(() => {
            window.dispatchEvent(new FocusEvent('focus'));
        });
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        expect(onSave).not.toHaveBeenCalled();
        expect(field()).toHaveValue('kafka2');
        expect(cancelButton()).not.toBeNull();
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        expect(onSave).toHaveBeenCalledWith('kafka2');
    });

    it('S3: a press on a companion neither saves nor closes; a press elsewhere afterwards saves', async () => {
        const user = userEvent.setup();
        const { onSave } = setupCompanion();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(field(), '2');
        await user.click(screen.getByRole('button', { name: 'About names' }));
        expect(onSave).not.toHaveBeenCalled();
        expect(field()).toHaveValue('kafka2');
        // Back into the field and out again by a press on the companion: still nothing sent.
        await user.click(field());
        await user.click(screen.getByRole('button', { name: 'About names' }));
        expect(onSave).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        expect(onSave).toHaveBeenCalledWith('kafka2');
    });

    it('S3: Shift+Tab onto a companion is not leaving; Shift+Tab past it is', async () => {
        const user = userEvent.setup();
        const { onSave } = setupCompanion();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(field(), '2');
        await user.tab({ shift: true });
        expect(screen.getByRole('button', { name: 'About names' })).toHaveFocus();
        expect(onSave).not.toHaveBeenCalled();
        await user.tab({ shift: true });
        expect(screen.getByRole('button', { name: 'Before' })).toHaveFocus();
        expect(onSave).toHaveBeenCalledWith('kafka2');
    });

    it('M1: a refused Enter save does not pull focus back from where the person went', async () => {
        const user = userEvent.setup();
        let resolve: (v: string | null) => void = () => {};
        const onSave = vi.fn(
            () =>
                new Promise<string | null>((r) => {
                    resolve = r;
                }),
        );
        setupWith({ onSave });
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(field(), '2{Enter}');
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        await act(async () => resolve('Refused.'));
        expect(screen.getAllByText('Refused.').length).toBeGreaterThan(0);
        expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
        expect(onSave).toHaveBeenCalledTimes(1);
    });

    it('S5: the flush waits for a save in flight and answers false for a refusal', async () => {
        const user = userEvent.setup();
        let resolve: (v: string | null) => void = () => {};
        const onSave = vi.fn(
            () =>
                new Promise<string | null>((r) => {
                    resolve = r;
                }),
        );
        const flushRef: { current: InlineEditFlush | null } = { current: null };
        setupWith({ onSave, flushRef });
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(field(), '2');
        await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
        const answer = flushRef.current?.();
        await act(async () => resolve('Refused.'));
        expect(await answer).toBe(false);
        expect(screen.getAllByText('Refused.').length).toBeGreaterThan(0);
        // A refusal already shown is not sent again: the next flush lets the page go.
        await expect(flushRef.current?.()).resolves.toBe(true);
        expect(onSave).toHaveBeenCalledTimes(1);
    });

    it('S5: the flush saves an open changed draft as a click elsewhere would; an unchanged one closes', async () => {
        const user = userEvent.setup();
        const flushRef: { current: InlineEditFlush | null } = { current: null };
        const { onSave } = setupWith({ flushRef });
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(field(), '2');
        let answer: boolean | undefined;
        await act(async () => {
            answer = await flushRef.current?.();
        });
        expect(answer).toBe(true);
        expect(onSave).toHaveBeenCalledWith('kafka2');
        expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    });

    it('S5: the flush drops a draft the rule refuses (nothing could be saved) and lets the page go', async () => {
        const user = userEvent.setup();
        const flushRef: { current: InlineEditFlush | null } = { current: null };
        const { onSave } = setupWith({ flushRef });
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.clear(field());
        let answer: boolean | undefined;
        await act(async () => {
            answer = await flushRef.current?.();
        });
        expect(answer).toBe(true);
        expect(onSave).not.toHaveBeenCalled();
    });

    it('M3, M4: the hint line shows while editing and gives way to the rule’s sentence', async () => {
        const user = userEvent.setup();
        setupWith({ hint: 'One change per hour.' });
        expect(screen.queryByText('One change per hour.')).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        expect(screen.getByText('One change per hour.')).toBeInTheDocument();
        expect(field()).toHaveAccessibleDescription('One change per hour.');
        await user.clear(field());
        expect(
            await screen.findAllByText('Name cannot be empty', {}, { timeout: 2000 }),
        ).not.toHaveLength(0);
        expect(screen.queryByText('One change per hour.')).toBeNull();
    });
});
