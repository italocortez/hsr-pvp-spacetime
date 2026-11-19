import { useEffect, useState } from 'react';

/*
 * The first-show motion of the shared charts, strictly once per mount (S14.5d1, A232 item 4).
 *
 * The motion itself is CSS (`@starting-style` under `[data-motion]`, inside `prefers-reduced-motion: no-preference`).
 * `@starting-style` would run again whenever a mark is newly rendered or shown again (a Top N change, a filter, a
 * hidden tab shown again), so the chart keeps `data-motion` only for a short window after its marks first appear
 * (`ready`: the data has arrived) and then drops it. Remounting the chart (a `key` change) plays it again.
 */

/** Longer than the longest first-show motion (the line draw-in: 900ms, the end labels at 600ms + 300ms). */
export const CHART_MOTION_WINDOW_MS = 1600;

export function useChartMotion(enabled: boolean, ready: boolean): boolean {
    const [done, setDone] = useState(false);
    useEffect(() => {
        if (!enabled || !ready || done) return;
        const timer = window.setTimeout(() => setDone(true), CHART_MOTION_WINDOW_MS);
        return () => window.clearTimeout(timer);
    }, [enabled, ready, done]);
    return enabled && !done;
}
