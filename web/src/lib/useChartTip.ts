import { type RefObject, useCallback, useEffect, useState } from 'react';

/*
 * Which mark of a chart shows its tooltip (S14.5d1; shared by LineChart, BarList and ColumnChart).
 *
 * - `show(key)` on hover; `show(key, true)` on focus, a tap, a click or a key press (an explicit request).
 *   `clear(key)` when the pointer or focus leaves that mark (a key that is no longer the active one is ignored, so
 *   leaving A after entering B keeps B).
 * - Escape hides the open tooltip wherever focus is (WCAG 1.4.13). It stays hidden until the mark is left (a `clear`
 *   that empties it, or a press outside) or an explicit `show(key, true)`: hovering on, even onto another point of a
 *   line chart, does not bring it back.
 * - A press outside the chart's root closes it (a tap elsewhere on a phone).
 */

export type ChartTipState<K> = {
    active: K | null;
    /** The tooltip is drawn: something is active and Escape has not hidden it. */
    visible: boolean;
    show: (key: K, reveal?: boolean) => void;
    clear: (key?: K) => void;
};

type TipState<K> = { active: K | null; hidden: boolean };

export function useChartTip<K>(rootRef: RefObject<HTMLElement | null>): ChartTipState<K> {
    const [state, setState] = useState<TipState<K>>({ active: null, hidden: false });
    const { active, hidden } = state;

    useEffect(() => {
        if (active === null) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setState((s) => (s.hidden ? s : { ...s, hidden: true }));
        };
        const onDown = (e: PointerEvent) => {
            const root = rootRef.current;
            if (root && e.target instanceof Node && !root.contains(e.target))
                setState({ active: null, hidden: false });
        };
        document.addEventListener('keydown', onKey);
        document.addEventListener('pointerdown', onDown);
        return () => {
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('pointerdown', onDown);
        };
    }, [active, rootRef]);

    const show = useCallback((key: K, reveal = false) => {
        setState((s) => {
            // Hover over a hidden tooltip keeps it hidden; a fresh entry or an explicit request shows it.
            const nextHidden = reveal || s.active === null ? false : s.hidden;
            return Object.is(s.active, key) && s.hidden === nextHidden
                ? s
                : { active: key, hidden: nextHidden };
        });
    }, []);
    const clear = useCallback((key?: K) => {
        setState((s) =>
            s.active !== null && (key === undefined || Object.is(s.active, key))
                ? { active: null, hidden: false }
                : s,
        );
    }, []);

    return { active, visible: active !== null && !hidden, show, clear };
}
