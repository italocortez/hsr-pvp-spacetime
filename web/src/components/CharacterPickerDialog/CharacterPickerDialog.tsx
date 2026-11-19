import type { HsrCharacter } from '@bindings/types';
import { type ReactNode, type RefObject, useMemo, useRef, useState } from 'react';
import { Dialog } from '@/components/Dialog/Dialog';
import { CheckIcon } from '@/components/Icons/Icons';
import { RemoteImage } from '@/components/RemoteImage/RemoteImage';
import { SearchField } from '@/components/SearchField/SearchField';
import { compareText, matchesSearch } from '@/lib/rosterModel';
import { SEARCH_MAX } from '@/lib/rosterSearch';
import { retryReferenceSet, useReferenceSet } from '@/stdb/referenceSet';
import styles from './CharacterPickerDialog.module.css';

/*
 * Picks one character from every character (S14.5a: the profile's avatar; later any "choose a character" place). The
 * mockup's avatar picker (profile.html `.avatarDialog`): a title, a search by name or alias, a grid of square
 * portraits with the current one ticked. On the shared `Dialog`, whose content exists only while open: the grid (and
 * with it `useReferenceSet()`, the base group) mounts the first time the picker opens, never before (A226 R1); the
 * reference set is then kept for the session as on every other page.
 *
 * Each tile is a button named by the character (`aria-pressed` on the current one). A press calls `onPick`; while it
 * runs (`busy`) the tiles do nothing and the dialog stays open; the caller closes it when done, or passes `error`.
 */

export type CharacterPickerTexts = {
    close: string;
    search: string;
    searchPlaceholder: string;
    loading: string;
    /** The reference set failed; shown with a `retry` button that subscribes it again. */
    failed: string;
    retry: string;
    empty: (query: string) => string;
    current: string;
};

export type CharacterPickerDialogProps = {
    open: boolean;
    onClose: () => void;
    /** A tile pressed (never the current one: that one just closes). */
    onPick: (character: HsrCharacter) => void;
    /** The current character's key (`HsrCharacter.name`). */
    current?: string;
    title: ReactNode;
    texts: CharacterPickerTexts;
    busy?: boolean;
    error?: string | null;
};

export function CharacterPickerDialog({
    open,
    onClose,
    onPick,
    current,
    title,
    texts,
    busy = false,
    error = null,
}: CharacterPickerDialogProps) {
    const searchRef = useRef<HTMLInputElement>(null);
    return (
        <Dialog
            open={open}
            onClose={onClose}
            title={title}
            closeLabel={texts.close}
            size="sheet"
            className={styles.dialog}
            dismissible={!busy}
            initialFocus={searchRef}
            error={error}
            closeOnBackdrop
        >
            <PickerBody
                searchRef={searchRef}
                onClose={onClose}
                onPick={onPick}
                current={current}
                texts={texts}
                busy={busy}
            />
        </Dialog>
    );
}

function PickerBody({
    searchRef,
    onClose,
    onPick,
    current,
    texts,
    busy,
}: {
    searchRef: RefObject<HTMLInputElement>;
    onClose: () => void;
    onPick: (character: HsrCharacter) => void;
    current?: string;
    texts: CharacterPickerTexts;
    busy: boolean;
}) {
    const reference = useReferenceSet();
    const [query, setQuery] = useState('');

    const sorted = useMemo(
        () => [...reference.characters].sort((a, b) => compareText(a.displayName, b.displayName)),
        [reference.characters],
    );
    const shown = useMemo(
        () => sorted.filter((c) => matchesSearch(c, c.aliases, query)),
        [sorted, query],
    );

    let status: string | null = null;
    const failed = Boolean(reference.error) && !reference.ready;
    if (failed) status = texts.failed;
    else if (!reference.ready) status = texts.loading;
    else if (shown.length === 0) status = texts.empty(query.trim());

    return (
        <>
            <div className={styles.search}>
                <SearchField
                    label={texts.search}
                    placeholder={texts.searchPlaceholder}
                    value={query}
                    onChange={setQuery}
                    maxLength={SEARCH_MAX}
                    inputRef={searchRef}
                />
            </div>
            <p className={styles.status} role="status">
                {status}
            </p>
            {failed && (
                // Subscribes the failed group again (S14.5a-fix, review S6): closing and reopening would not.
                <p className={styles.retryRow}>
                    <button
                        type="button"
                        className={styles.retry}
                        onClick={() => {
                            retryReferenceSet();
                            // The button leaves with the error: focus waits in the search field.
                            searchRef.current?.focus();
                        }}
                    >
                        {texts.retry}
                    </button>
                </p>
            )}
            {status === null && (
                <ul className={styles.grid} aria-busy={busy || undefined}>
                    {shown.map((c) => {
                        const isCurrent = c.name === current;
                        return (
                            <li key={c.name}>
                                <button
                                    type="button"
                                    className={styles.tile}
                                    aria-pressed={isCurrent}
                                    aria-disabled={busy || undefined}
                                    onClick={() => {
                                        if (busy) return;
                                        if (isCurrent) onClose();
                                        else onPick(c);
                                    }}
                                >
                                    <span className={styles.portrait}>
                                        <RemoteImage
                                            src={c.imageUrl}
                                            alt=""
                                            width={116}
                                            height={116}
                                            className={styles.image}
                                        />
                                        {isCurrent && (
                                            <span className={styles.check} title={texts.current}>
                                                <CheckIcon className={styles.checkIcon} />
                                            </span>
                                        )}
                                    </span>
                                    <span className={styles.name}>{c.displayName}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </>
    );
}
