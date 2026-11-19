import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveStateLine } from './SaveStateLine';

/*
 * T-S14.5b3: the shared save line: its words per state, the countdown of a pause, and what the polite region says
 * (saved, paused once, reconnecting, a refusal; never the clicks' "Saving soon" or "Saving…").
 */

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
});
afterEach(() => {
    vi.useRealTimers();
});

describe('SaveStateLine', () => {
    it('says only the states that matter, and counts a pause down on the line', () => {
        const { rerender, container } = render(<SaveStateLine state={{ kind: 'waiting' }} />);
        const region = screen.getByRole('status');
        expect(container).toHaveTextContent('Saving soon');
        expect(region).toHaveTextContent('');
        rerender(<SaveStateLine state={{ kind: 'saving' }} />);
        expect(container).toHaveTextContent('Saving…');
        expect(region).toHaveTextContent('');
        rerender(<SaveStateLine state={{ kind: 'saved' }} />);
        expect(region).toHaveTextContent('Saved');

        rerender(<SaveStateLine state={{ kind: 'paused', retryAt: 10_000 }} />);
        expect(region).toHaveTextContent('Saving paused, retrying in 10 s');
        act(() => {
            vi.advanceTimersByTime(3000);
        });
        expect(container).toHaveTextContent('Saving paused, retrying in 7 s');
        expect(region).toHaveTextContent('Saving paused, retrying in 10 s');

        rerender(<SaveStateLine state={{ kind: 'offline' }} />);
        expect(region).toHaveTextContent('Not saved yet: reconnecting');
        rerender(<SaveStateLine state={{ kind: 'refused', message: 'Cannot edit characters.' }} />);
        expect(region).toHaveTextContent('Cannot edit characters. Your change was undone.');
    });

    // T-S14.5b3 fix pass: M2 (a server failure with Try again), low 8 ("Saved" said once, not after every batch).
    it('a server failure shows Try again; "Saved" is kept through the next saves instead of said again', () => {
        const onRetry = vi.fn();
        const { rerender, container } = render(
            <SaveStateLine state={{ kind: 'failed' }} onRetry={onRetry} />,
        );
        const region = screen.getByRole('status');
        expect(container).toHaveTextContent('Not saved: the server could not save your changes.');
        expect(region).toHaveTextContent('Not saved: the server could not save your changes.');
        act(() => screen.getByRole('button', { name: 'Try again' }).click());
        expect(onRetry).toHaveBeenCalledTimes(1);

        rerender(<SaveStateLine state={{ kind: 'saved' }} />);
        expect(region).toHaveTextContent('Saved');
        const node = region.firstChild;
        rerender(<SaveStateLine state={{ kind: 'waiting' }} />);
        rerender(<SaveStateLine state={{ kind: 'saving' }} />);
        expect(region).toHaveTextContent('Saved');
        rerender(<SaveStateLine state={{ kind: 'saved' }} />);
        // The same text node: nothing new for a screen reader to say.
        expect(region.firstChild).toBe(node);
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });
});
