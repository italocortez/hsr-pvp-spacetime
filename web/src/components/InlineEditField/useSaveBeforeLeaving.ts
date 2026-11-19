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
 */
export function useSaveBeforeLeaving(
    fields: readonly MutableRefObject<InlineEditFlush | null>[],
): void {
    const list = useRef(fields);
    list.current = fields;
    const shouldBlockFn = useCallback(async () => {
        const answers = await Promise.all(list.current.map((f) => f.current?.() ?? true));
        return answers.some((mayLeave) => !mayLeave);
    }, []);
    useBlocker({ shouldBlockFn, enableBeforeUnload: false });
}
