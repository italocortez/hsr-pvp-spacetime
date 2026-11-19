import { type RefObject, useCallback, useEffect, useState } from 'react';

/*
 * Which mark of a chart shows its tooltip (S14.5d1; shared by LineChart, BarList and ColumnChart).
 *
 * - `show(key)` on hover, focus or tap; `clear(key)` when the pointer or focus leaves that mark (a key that is no
 *   longer the active one is ignored, so leaving A after entering B keeps B).
 * - Escape hides the open tooltip wherever focus is (WCAG 1.4.13), until the next `show`.
 * - A press outside the chart's root closes it (a tap elsewhere on a phone).
 */

export type ChartTipState<K> = {
    active: K | null;
    /** The tooltip is drawn: something is active and Escape has not hidden it. */
    visible: boolean;
    show: (key: K) => void;
    clear: (key?: K) => void;
};

export function useChartTip<K>(rootRef: RefObject<HTMLElement | null>): ChartTipState<K> {
    const [active, setActive] = useState<K | null>(null);
    const [hidden, setHidden] = useState(false);

    useEffect(() => {
        if (active === null) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setHidden(true);
        };
        const onDown = (e: PointerEvent) => {
            const root = rootRef.current;
            if (root && e.target instanceof Node && !root.contains(e.target)) setActive(null);
        };
        document.addEventListener('keydown', onKey);
        document.addEventListener('pointerdown', onDown);
        return () => {
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('pointerdown', onDown);
        };
    }, [active, rootRef]);

    const show = useCallback((key: K) => {
        setActive(key);
        setHidden(false);
    }, []);
    const clear = useCallback((key?: K) => {
        setActive((a) => (key === undefined || Object.is(a, key) ? null : a));
    }, []);

    return { active, visible: active !== null && !hidden, show, clear };
}
