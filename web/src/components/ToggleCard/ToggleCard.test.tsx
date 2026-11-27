import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ToggleCard, ToggleCardControl, ToggleCardMark } from './ToggleCard';

/*
 * T-S14.5w (A233 item 19): the shared toggle card. Its control is one toggle button (`aria-pressed`) whose press turns
 * the card on and off; a disabled control does nothing; the card marks a change of state for its animation and clears
 * the mark when the animation ends; another button inside stays its own control.
 */

function Card({
    pressed,
    disabled = false,
    onToggle,
    onInfo = () => {},
}: {
    pressed: boolean;
    disabled?: boolean;
    onToggle: () => void;
    onInfo?: () => void;
}) {
    return (
        <ul>
            <ToggleCard as="li" pressed={pressed} interactive data-testid="card">
                <h3>
                    <ToggleCardControl pressed={pressed} disabled={disabled} onToggle={onToggle}>
                        Veteran
                    </ToggleCardControl>
                </h3>
                <button type="button" onClick={onInfo}>
                    About Unique
                </button>
                {pressed && <ToggleCardMark>Equipped</ToggleCardMark>}
            </ToggleCard>
        </ul>
    );
}

describe('ToggleCard', () => {
    it('the control is a toggle button named by its text; a press, Enter and Space call it', async () => {
        const user = userEvent.setup();
        const onToggle = vi.fn();
        render(<Card pressed={false} onToggle={onToggle} />);
        const control = screen.getByRole('button', { name: 'Veteran', pressed: false });
        await user.click(control);
        control.focus();
        await user.keyboard('{Enter}');
        await user.keyboard(' ');
        expect(onToggle).toHaveBeenCalledTimes(3);
        expect(screen.getByTestId('card')).toHaveAttribute('data-interactive');
        expect(screen.getByRole('heading', { name: 'Veteran' })).toBeInTheDocument();
    });

    it('disabled: shown and focusable, a press does nothing', async () => {
        const user = userEvent.setup();
        const onToggle = vi.fn();
        render(<Card pressed disabled onToggle={onToggle} />);
        const control = screen.getByRole('button', { name: 'Veteran', pressed: true });
        expect(control).toHaveAttribute('aria-disabled', 'true');
        await user.click(control);
        expect(onToggle).not.toHaveBeenCalled();
    });

    it('a change of state marks the card for its animation (on, off) and the end of the animation clears it; not on first show', () => {
        const { rerender } = render(<Card pressed onToggle={() => {}} />);
        const card = screen.getByTestId('card');
        expect(card).toHaveAttribute('data-pressed');
        expect(card).not.toHaveAttribute('data-flash');
        rerender(<Card pressed={false} onToggle={() => {}} />);
        expect(card).toHaveAttribute('data-flash', 'off');
        expect(card).not.toHaveAttribute('data-pressed');
        rerender(<Card pressed onToggle={() => {}} />);
        expect(card).toHaveAttribute('data-flash', 'on');
        expect(screen.getByText('Equipped')).toBeInTheDocument();
        act(() => {
            fireEvent(card, new Event('animationend', { bubbles: true }));
        });
        expect(card).not.toHaveAttribute('data-flash');
    });

    it('another button inside stays its own control', async () => {
        const user = userEvent.setup();
        const onToggle = vi.fn();
        const onInfo = vi.fn();
        render(<Card pressed={false} onToggle={onToggle} onInfo={onInfo} />);
        await user.click(screen.getByRole('button', { name: 'About Unique' }));
        expect(onInfo).toHaveBeenCalledTimes(1);
        expect(onToggle).not.toHaveBeenCalled();
    });
});
