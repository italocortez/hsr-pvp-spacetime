import { type ReactNode, useEffect, useRef } from 'react';
import styles from './ChipScroller.module.css';

/*
 * A row of chips that wraps on wide screens and, on phones (`--bp-sm`, 560px and below), is one row that scrolls
 * sideways (S14.5w, A233 item 8). For every row of choice chips: the roster's game accounts now, the lobby room's
 * account selection later.
 *
 * - The items are its children, or the children of a group inside it that adds no box (`display: contents`, as the
 *   roster's `fieldset` of radios); each keeps its width and snaps at the start.
 * - The selected item is scrolled into view, sideways only (the page never scrolls for it), on mount and whenever
 *   `selected` changes: a click, a new account, the arrow keys moving the radio group (the radios keep their native
 *   keys; nothing is added to the keyboard). `selector` finds it (default: the checked radio's chip, `label`).
 * - The cue that more is to the side: the edges fade where there is more (web-guidance
 *   scrollability-affordance-hints.md, the fade for a horizontal row of items: a mask driven by the row's own scroll
 *   timeline, so it needs no listener), plus the thin scrollbar. Where scroll-driven animations are missing the
 *   scrollbar alone is the cue. Smooth scrolling only without reduced motion.
 */

export type ChipScrollerProps = {
    children: ReactNode;
    /** Changes when another item is selected (an id). */
    selected?: unknown;
    /** Finds the selected item inside the row; the closest `label` of the match is scrolled to, else the match. */
    selector?: string;
    className?: string;
};

/** Keeps the item clear of the edge fade (the CSS's --fade-size). */
const EDGE_PX = 24;

function reducedMotion(): boolean {
    return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/** Scrolls `row` sideways just enough to show `item` whole, clear of the fades. */
export function scrollItemIntoRow(row: HTMLElement, item: Element): void {
    if (row.scrollWidth <= row.clientWidth || typeof row.scrollBy !== 'function') return;
    const r = item.getBoundingClientRect();
    const s = row.getBoundingClientRect();
    let delta = 0;
    if (r.left < s.left + EDGE_PX) delta = r.left - s.left - EDGE_PX;
    else if (r.right > s.right - EDGE_PX) delta = r.right - s.right + EDGE_PX;
    if (delta !== 0) row.scrollBy({ left: delta, behavior: reducedMotion() ? 'auto' : 'smooth' });
}

export function ChipScroller({
    children,
    selected,
    selector = 'input:checked',
    className,
}: ChipScrollerProps) {
    const ref = useRef<HTMLDivElement>(null);
    // biome-ignore lint/correctness/useExhaustiveDependencies: `selected` is the trigger; the DOM is read inside
    useEffect(() => {
        const row = ref.current;
        const found = row?.querySelector(selector);
        if (!row || !found) return;
        scrollItemIntoRow(row, found.closest('label') ?? found);
    }, [selected, selector]);
    return (
        <div
            ref={ref}
            className={className ? `${styles.scroller} ${className}` : styles.scroller}
            data-chip-scroller=""
        >
            {children}
        </div>
    );
}
