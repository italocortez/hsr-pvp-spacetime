import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InlineEditField, type InlineEditFieldProps } from './InlineEditField';

/* T-S14.5a: the shared in-place edit field, both forms (the profile's look question L1). */

function setup(
    form: 'inline' | 'panel',
    onSave = vi.fn(async (_: string) => null as string | null),
) {
    render(
        <InlineEditField
            label="Name"
            editLabel="Edit name"
            value="Kafka"
            form={form}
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
        const { onSave } = setup('inline');
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '2');
        await user.tab();
        expect(onSave).toHaveBeenCalledWith('Kafka2');
    });

    it('inline: an unchanged value closes without a call; the pencil gets focus back', async () => {
        const user = userEvent.setup();
        const { onSave } = setup('inline');
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.keyboard('{Enter}');
        expect(onSave).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Edit name' })).toHaveFocus();
    });

    it('panel: a counter and Save / Cancel; leaving the field keeps it open; Cancel restores', async () => {
        const user = userEvent.setup();
        const { onSave } = setup('panel');
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        expect(screen.getByText('5 / 32')).toBeInTheDocument();
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '!');
        await user.tab();
        expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
        expect(onSave).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.getByRole('heading', { name: 'Kafka' })).toBeInTheDocument();
        expect(onSave).not.toHaveBeenCalled();
    });

    it('panel: Save shows the sentence onSave returns and keeps the field', async () => {
        const user = userEvent.setup();
        const onSave = vi.fn(async () => 'Refused.');
        setup('panel', onSave);
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '!');
        await user.click(screen.getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(screen.getAllByText('Refused.').length).toBeGreaterThan(0));
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAttribute(
            'aria-invalid',
            'true',
        );
    });

    it('shows the rule’s sentence after a pause in typing', async () => {
        const user = userEvent.setup();
        setup('panel');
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

    it('S2: saveOnBlur false keeps a changed draft open on leaving; Enter saves it', async () => {
        const user = userEvent.setup();
        const { onSave } = setupWith({ saveOnBlur: false });
        await user.click(screen.getByRole('button', { name: 'Edit name' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), '2');
        await user.tab();
        expect(onSave).not.toHaveBeenCalled();
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('kafka2');
        await user.click(screen.getByRole('textbox', { name: 'Name' }));
        await user.keyboard('{Enter}');
        expect(onSave).toHaveBeenCalledWith('kafka2');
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
