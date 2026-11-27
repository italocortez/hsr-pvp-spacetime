import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
    FLASH_CLEAR_MS,
    ToggleCard,
    ToggleCardControl,
    ToggleCardMark,
    ToggleCardRing,
} from './ToggleCard';

/*
 * T-S14.5w (A233 item 19): the shared toggle card. Its control is one toggle button (`aria-pressed`) whose press turns
 * the card on and off; a disabled control does nothing; the card marks a change of state for its animation and clears
 * the mark when the animation ends; another button inside stays its own control. T-S14.5w fix pass (review L8, M3):
 * no flash under reduced motion, a cancel does not clear a later flash, a timer clears one that never ends; the
 * resting ring is decorative.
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

    // T-S14.5w fix pass (review L8, test gap 7).
    it('under reduced motion a change sets no flash (no animation would clear it)', () => {
        const matchMedia = vi.fn((query: string) => ({
            matches: query === '(prefers-reduced-motion: reduce)',
            media: query,
        }));
        vi.stubGlobal('matchMedia', matchMedia);
        try {
            const { rerender } = render(<Card pressed={false} onToggle={() => {}} />);
            const card = screen.getByTestId('card');
            rerender(<Card pressed onToggle={() => {}} />);
            expect(card).toHaveAttribute('data-pressed');
            expect(card).not.toHaveAttribute('data-flash');
            rerender(<Card pressed={false} onToggle={() => {}} />);
            expect(card).not.toHaveAttribute('data-flash');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('a quick on then off: the first animation’s cancel does not clear the second flash; its end does', () => {
        const { rerender } = render(<Card pressed={false} onToggle={() => {}} />);
        const card = screen.getByTestId('card');
        rerender(<Card pressed onToggle={() => {}} />);
        expect(card).toHaveAttribute('data-flash', 'on');
        rerender(<Card pressed={false} onToggle={() => {}} />);
        act(() => {
            fireEvent(card, new Event('animationcancel', { bubbles: true }));
        });
        expect(card).toHaveAttribute('data-flash', 'off');
        act(() => {
            fireEvent(card, new Event('animationend', { bubbles: true }));
        });
        expect(card).not.toHaveAttribute('data-flash');
    });

    it('a flash whose animation never ends is cleared after FLASH_CLEAR_MS', () => {
        vi.useFakeTimers();
        try {
            const { rerender } = render(<Card pressed={false} onToggle={() => {}} />);
            const card = screen.getByTestId('card');
            rerender(<Card pressed onToggle={() => {}} />);
            expect(card).toHaveAttribute('data-flash', 'on');
            act(() => vi.advanceTimersByTime(FLASH_CLEAR_MS - 1));
            expect(card).toHaveAttribute('data-flash', 'on');
            act(() => vi.advanceTimersByTime(1));
            expect(card).not.toHaveAttribute('data-flash');
        } finally {
            vi.useRealTimers();
        }
    });

    // T-S14.5w fix pass (review M3): the resting ring is decorative (no role, hidden from assistive technology).
    it('the resting ring is decorative', () => {
        render(<ToggleCardRing />);
        const ring = document.querySelector('[data-toggle-ring]') as HTMLElement;
        expect(ring).toHaveAttribute('aria-hidden', 'true');
        expect(screen.queryByRole('img')).toBeNull();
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
