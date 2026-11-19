import { useBlocker } from '@tanstack/react-router';
import { type MutableRefObject, useCallback, useRef } from 'react';
import type { InlineEditFlush } from './InlineEditField';

/*
 * The leave guard for a page with in-place edit fields (S14.5a2-fix, review S5). A navigation inside the app (a link,
 * the back or forward button, a keyboard shortcut for them) first asks each field: an open changed draft saves as a
 * click elsewhere would save it, and a save already running (started by the press on the link) is waited for. Only a
 * save the module refuses keeps the page, so the field shows the refusal instead of losing it on unmount; a second
 * navigation then leaves and drops the draft. Nothing is asked of the browser on reload or tab close (no
 * `beforeunload` prompt): a draft open then is dropped, like one open when the suspended or maintenance page replaces
 * the app.
 *
 * The wait has a limit (fix2 S2): after LEAVE_SAVE_WAIT_MS the navigation goes through; the save still finishes on the
 * server, the page just does not wait for its answer. A field whose flush rejects counts as "may leave" (fix2 M1), so
 * no caller can trap navigation.
 *
 * Known limit (TanStack, review M5): `@tanstack/history` awaits the blocker on each `popstate` without a queue. Two
 * back presses within one save's round trip that ends in a refusal each undo their own step from the same starting
 * point, which can leave the history position off by one. It holds for any async blocker; the window is one round
 * trip, at most LEAVE_SAVE_WAIT_MS.
 */

/** How long a navigation waits for the fields' saves before it goes anyway (fix2 S2). */
export const LEAVE_SAVE_WAIT_MS = 3000;

async function ask(flush: InlineEditFlush | null): Promise<boolean> {
    if (!flush) return true;
    try {
        return await flush();
    } catch {
        return true;
    }
}

export function useSaveBeforeLeaving(
    fields: readonly MutableRefObject<InlineEditFlush | null>[],
): void {
    const list = useRef(fields);
    list.current = fields;
    const shouldBlockFn = useCallback(async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        // Past the limit every field answers "may leave".
        const limit = new Promise<boolean[]>((resolve) => {
            timer = setTimeout(() => resolve([]), LEAVE_SAVE_WAIT_MS);
        });
        try {
            const answers = await Promise.race([
                Promise.all(list.current.map((f) => ask(f.current))),
                limit,
            ]);
            return answers.some((mayLeave) => !mayLeave);
        } finally {
            clearTimeout(timer);
        }
    }, []);
    useBlocker({ shouldBlockFn, enableBeforeUnload: false });
}
