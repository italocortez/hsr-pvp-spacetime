import { act, fireEvent, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useChartTip } from './useChartTip';

/*
 * T-S14.5d1 fix pass (review-d1 test gap 7): the tooltip state shared by the charts, on its own: leaving A after
 * entering B keeps B; Escape hides until the mark is left or an explicit show; a press outside the root closes it.
 */

function setup() {
    const root = document.createElement('div');
    document.body.append(root);
    const ref = { current: root };
    const hook = renderHook(() => useChartTip<string>(ref));
    return { root, hook };
}

describe('useChartTip', () => {
    it('leaving A after entering B keeps B', () => {
        const { hook } = setup();
        act(() => hook.result.current.show('a'));
        act(() => hook.result.current.show('b'));
        act(() => hook.result.current.clear('a'));
        expect(hook.result.current.active).toBe('b');
        expect(hook.result.current.visible).toBe(true);
        act(() => hook.result.current.clear('b'));
        expect(hook.result.current.active).toBeNull();
    });

    it('Escape hides; hovering on (show without reveal) keeps it hidden, even onto another key', () => {
        const { hook } = setup();
        act(() => hook.result.current.show('a'));
        act(() => {
            fireEvent.keyDown(document, { key: 'Escape' });
        });
        expect(hook.result.current.visible).toBe(false);
        act(() => hook.result.current.show('a'));
        act(() => hook.result.current.show('b'));
        expect(hook.result.current.active).toBe('b');
        expect(hook.result.current.visible).toBe(false);
    });

    it('after Escape, an explicit show or leaving and entering again shows it', () => {
        const { hook } = setup();
        act(() => hook.result.current.show('a'));
        act(() => {
            fireEvent.keyDown(document, { key: 'Escape' });
        });
        act(() => hook.result.current.show('a', true));
        expect(hook.result.current.visible).toBe(true);
        act(() => {
            fireEvent.keyDown(document, { key: 'Escape' });
        });
        act(() => hook.result.current.clear('a'));
        act(() => hook.result.current.show('a'));
        expect(hook.result.current.visible).toBe(true);
    });

    it('a press outside the root closes it; a press inside does not', () => {
        const { root, hook } = setup();
        const inside = document.createElement('span');
        root.append(inside);
        act(() => hook.result.current.show('a'));
        act(() => {
            fireEvent.pointerDown(inside);
        });
        expect(hook.result.current.active).toBe('a');
        act(() => {
            fireEvent.pointerDown(document.body);
        });
        expect(hook.result.current.active).toBeNull();
    });
});
