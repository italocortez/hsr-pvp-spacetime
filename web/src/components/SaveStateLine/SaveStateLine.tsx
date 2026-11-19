import { useEffect, useState } from 'react';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './SaveStateLine.module.css';

/*
 * A one-line save state for automatic saving (S14.5b3, look A of research L4): "Saving soon", "Saving…", "Saved",
 * "Saving paused, retrying in 10 s", "Not saved yet: reconnecting", a server failure with "Try again", or a refusal.
 * For every page that saves on its own in batches: the profile's roster grid now (the team builder keeps its ring,
 * `AutosaveRing`). Where the line sits (sticky in the roster grid, fix pass S5) is the caller's: `className`.
 *
 * The visible line is not a live region (its countdown would be read every second). A visually hidden polite region
 * says the states that matter: saved, paused, reconnecting, failed, refused. "Saving soon" and "Saving…" are not
 * read out: they follow every click, and the region keeps its last words through them, so "Saved" is said once and
 * not after every batch that follows (review low 8); it is said again after a problem.
 */

export type SaveLineState =
    | { kind: 'idle' }
    | { kind: 'waiting' }
    | { kind: 'saving' }
    | { kind: 'saved' }
    | { kind: 'paused'; retryAt: number }
    | { kind: 'offline' }
    | { kind: 'failed' }
    | { kind: 'refused'; message: string };

export type SaveLineTexts = {
    waiting: string;
    saving: string;
    saved: string;
    paused: (seconds: number) => string;
    offline: string;
    /** A server failure that is not a refusal: kept, sent again on "Try again". */
    failed: string;
    retry: string;
    /** Added after the module's sentence on a refusal. */
    refusedTail: string;
};

export const SAVE_LINE_TEXT: SaveLineTexts = {
    waiting: 'Saving soon',
    saving: 'Saving…',
    saved: 'Saved',
    paused: (s) => `Saving paused, retrying in ${s} s`,
    offline: 'Not saved yet: reconnecting',
    failed: 'Not saved: the server could not save your changes. They are kept here.',
    retry: 'Try again',
    refusedTail: 'Your change was undone.',
};

/** Seconds left until `at`, rounded up, never below 0. */
const secondsUntil = (at: number, now: number) => Math.max(0, Math.ceil((at - now) / 1000));

export function SaveStateLine({
    state,
    now = Date.now,
    texts: overrides,
    className,
    onRetry,
}: {
    state: SaveLineState;
    /** The clock the retry time is on (the queue's). */
    now?: () => number;
    texts?: Partial<SaveLineTexts>;
    className?: string;
    /** "Try again" after a server failure (no button without it). */
    onRetry?: () => void;
}) {
    const texts = { ...SAVE_LINE_TEXT, ...overrides };
    const retryAt = state.kind === 'paused' ? state.retryAt : null;
    const [, tick] = useState(0);
    // The wait as it stood when this pause began: the read-out says it once and does not count down.
    const [pause, setPause] = useState<{ at: number | null; seconds: number }>({
        at: null,
        seconds: 0,
    });
    if (retryAt !== pause.at)
        setPause({ at: retryAt, seconds: retryAt === null ? 0 : secondsUntil(retryAt, now()) });
    useEffect(() => {
        if (retryAt === null) return;
        const timer = setInterval(() => tick((n) => n + 1), 1000);
        return () => clearInterval(timer);
    }, [retryAt]);

    let line = '';
    let said = '';
    switch (state.kind) {
        case 'waiting':
            line = texts.waiting;
            break;
        case 'saving':
            line = texts.saving;
            break;
        case 'saved':
            line = texts.saved;
            said = texts.saved;
            break;
        case 'paused':
            line = texts.paused(secondsUntil(state.retryAt, now()));
            said = texts.paused(pause.at === state.retryAt ? pause.seconds : 0);
            break;
        case 'offline':
            line = texts.offline;
            said = texts.offline;
            break;
        case 'failed':
            line = texts.failed;
            said = texts.failed;
            break;
        case 'refused':
            line = `${state.message} ${texts.refusedTail}`;
            said = line;
            break;
    }
    // The region's words: kept through the quiet states, cleared when there is nothing to say at all.
    const [spoken, setSpoken] = useState('');
    const nextSpoken = state.kind === 'idle' ? '' : said || spoken;
    if (nextSpoken !== spoken) setSpoken(nextSpoken);

    const tone =
        state.kind === 'refused' || state.kind === 'failed'
            ? 'error'
            : state.kind === 'paused' || state.kind === 'offline'
              ? 'warning'
              : state.kind === 'saved'
                ? 'done'
                : 'quiet';
    return (
        <p
            className={className ? `${styles.line} ${className}` : styles.line}
            data-state={state.kind}
            data-tone={tone}
        >
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.text}>
                {line}
                {state.kind === 'failed' && onRetry && (
                    <>
                        {' '}
                        <button type="button" className={styles.retry} onClick={onRetry}>
                            {texts.retry}
                        </button>
                    </>
                )}
            </span>
            <span className={hidden.visuallyHidden} role="status">
                {nextSpoken}
            </span>
        </p>
    );
}
