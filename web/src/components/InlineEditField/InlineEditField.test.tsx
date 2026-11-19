import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { InlineEditField } from './InlineEditField';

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
