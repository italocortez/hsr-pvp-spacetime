import type { AccountRatingConfig } from '@bindings/types';
import { Link } from '@tanstack/react-router';
import {
    type MutableRefObject,
    type ReactNode,
    type RefObject,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from 'react';
import { AccountRatingInfo } from '@/components/AccountRatingInfo/AccountRatingInfo';
import { ChipScroller } from '@/components/ChipScroller/ChipScroller';
import { DiscordIcon } from '@/components/DiscordIcon/DiscordIcon';
import { ExclamationIcon } from '@/components/ExclamationIcon/ExclamationIcon';
import { GameAccountAddChip, GameAccountChip } from '@/components/GameAccountChip/GameAccountChip';
import { CopyIcon, LockIcon, PlusIcon, TrashIcon } from '@/components/Icons/Icons';
import type { InlineEditFlush } from '@/components/InlineEditField/InlineEditField';
import { LockNote } from '@/components/LockNote/LockNote';
import { OpenEditField } from '@/components/OpenEditField/OpenEditField';
import { UidDisplay } from '@/components/UidDisplay/UidDisplay';
import {
    type AccountLock,
    type AccountLocks,
    type LobbyLock,
    lobbyLockOf,
    locksOf,
    refusalsOf,
} from '@/lib/accountLocks';
import {
    defaultAccountName,
    GAME_ACCOUNT_MAX,
    GAME_ACCOUNT_NAME_MAX,
    type GameAccount,
    gameAccountNameError,
    regionLabel,
} from '@/lib/gameAccounts';
import hidden from '@/styles/visuallyHidden.module.css';
import { CopyRosterDialog } from './CopyRosterDialog';
import { CreateGameAccountDialog } from './CreateGameAccountDialog';
import { DeleteGameAccountDialog } from './DeleteGameAccountDialog';
import styles from './RosterAccountsPanel.module.css';
import { ROSTER_TEXT as TEXT } from './rosterText';

/*
 * The roster view's game accounts panel (S14.5b2; design/mockups/profile.html `#viewRoster`: `.rosterAccounts`,
 * `.acctPanel`). Presentational: it takes the accounts (from `view_my_roster`, grouped by `gameAccountsFromRows`) and
 * the actions as functions that answer null (done) or the sentence to show, so the route (`RosterView`) and the dev
 * fixture page (`dev/RosterDemo`) drive the same panel. It never subscribes anything.
 *
 * - The accounts as choice chips (shared `GameAccountChip`, one radio group) in the shared `ChipScroller` (A233 item 8:
 *   one sideways-scrolling row on phones, wrapping above): the chip picks the account shown below; it does not change
 *   the active account (A226 R4). "New account" opens the create dialog, shown but not offered at the limit of 5, with
 *   the reason under the row.
 * - The shown account: its name in the shared always-open `OpenEditField` (A233 item 9), the UID read-only with copy
 *   (shared `UidDisplay`) and the line that a moderator corrects a UID, the region from the UID, the rating with the
 *   shared explanation, the owned count, "Set as active" as its own action (the active one shows the mark), the quiet
 *   note on a UID another account also uses (A231 item 14), "Copy roster to…" (A233 item 13) and "Delete account" (a
 *   dialog, A233 item 7).
 * - Locks (S14.5w, A233 item 6): `locks` is `view_my_locked_accounts` grouped by account (`lib/accountLocks.ts`), or
 *   undefined while that view has not answered. Once it answers, a locked account's chip carries a padlock, its details
 *   start with the shared `LockNote` for each lock (what locks it, the way there, what it holds back), and the controls
 *   the module would refuse are shown but not offered (`aria-disabled`, described by the note; a press says why under
 *   them): set as active or switching away, delete, copy to or from, and the character grid (the caller's `grid` gets
 *   the lobby lock). Until it answers (not published yet, or its subscription failed), the general lobby notice of A231
 *   item 13 stands in (`lobby`: Layer 0's `view_my_lobbies`, the row `noticeLobbyOf` picks), worded to be true
 *   whether or not an account is selected there; the module's refusal still shows on an attempt either way. While the
 *   first answer is awaited for a short time (`locksPending`, fix pass L2) neither shows, so the notice never flashes
 *   before the lock note. Each lock's note has its own id (the lobby's or tournament's id; fix pass M1).
 * - The delete and copy dialogs act on the account they were opened for (`subject`); if it leaves the list meanwhile
 *   they close and say so. After a deletion focus goes to the shown account's chip (`fallbackFocus`).
 * - States: loading, failed, guest (Link Discord), no accounts (an inviting empty card with the create action).
 * - The character grid (S14.5b3) comes from the caller (`grid`), for the shown account only. Before another account
 *   is shown, `onSwitchAccount` hears which one is left, so its unsent edits are sent at once (A231 item 10). An account
 *   in `pendingIds` has edits on their way: its rating is marked as updating (the stored value until the batch lands).
 */

export type RosterPanelState = 'loading' | 'failed' | 'guest' | 'ready';

/** Each answers null when done, else the sentence to show (the module's refusal or a connection sentence). */
export type RosterActions = {
    create: (uid: string, name: string) => Promise<string | null>;
    rename: (account: GameAccount, name: string) => Promise<string | null>;
    setActive: (account: GameAccount) => Promise<string | null>;
    remove: (account: GameAccount) => Promise<string | null>;
    /** `migrate_roster` in copy mode: out of `source` into `target`. */
    copy: (source: GameAccount, target: GameAccount) => Promise<string | null>;
};

export type RosterLobby = { id: number; code: string };

type Dialogs = 'create' | 'copy' | 'delete' | null;

export function RosterAccountsPanel({
    state,
    accounts,
    ratingConfig,
    lobby,
    locks,
    locksPending = false,
    actions,
    onLinkDiscord,
    renameFlushRef,
    grid,
    pendingIds,
    onSwitchAccount,
}: {
    state: RosterPanelState;
    accounts: readonly GameAccount[];
    ratingConfig: AccountRatingConfig | undefined;
    /** The lobby the person is in now, if any (the fallback notice; `noticeLobbyOf`). */
    lobby: RosterLobby | undefined;
    /** The locked accounts (`view_my_locked_accounts`); undefined until that view answers. */
    locks?: AccountLocks;
    /** The locks' first answer is still awaited, for a short time (`useAccountLocks`): the fallback notice waits. */
    locksPending?: boolean;
    actions: RosterActions;
    onLinkDiscord: (trigger: HTMLElement | null) => void;
    /** The page's leave guard reads the name field's flush here. */
    renameFlushRef?: MutableRefObject<InlineEditFlush | null>;
    /** The character grid of the shown account (S14.5b3), with its lobby lock when the view says one. */
    grid?: (account: GameAccount, lock: LobbyLock | undefined) => ReactNode;
    /** Accounts with edits on their way (their rating is marked as updating). */
    pendingIds?: ReadonlySet<number>;
    /** Another account is about to be shown: `from` is the one left. */
    onSwitchAccount?: (from: GameAccount) => void;
}) {
    const group = useId();
    const [selectedId, setSelectedId] = useState<number | undefined>(undefined);
    const [dialog, setDialog] = useState<Dialogs>(null);
    /**
     * The account the delete or copy dialog was opened for (S14.5b2 fix S4), as it was then: the dialog acts on this id
     * only, never on whichever account is shown later. Kept after a close, so the closing dialog keeps its text.
     */
    const [subject, setSubject] = useState<GameAccount | null>(null);
    /** Each opening of the delete or copy dialog is a new instance (its choice and error start fresh). */
    const [opening, setOpening] = useState(0);
    /** A delete or copy call is on its way: its own row changes are expected and do not close the dialog. */
    const [inFlight, setInFlight] = useState(false);
    /** Why an open dialog closed by itself (its account left the list); shown and read out. */
    const [note, setNote] = useState('');
    const [announce, setAnnounce] = useState('');
    /**
     * The UID being created (S14.5b2 fix M1): set before the call, cleared on a refusal, resolved during render once a
     * row with it is in `accounts`, whether that row arrives before or after the call's promise. Picking a chip drops it.
     */
    const [pendingUid, setPendingUid] = useState<string | null>(null);
    const linkRef = useRef<HTMLButtonElement>(null);
    const addRef = useRef<HTMLButtonElement>(null);
    const emptyRef = useRef<HTMLButtonElement>(null);
    const chipsRef = useRef<HTMLFieldSetElement>(null);
    // Where focus goes when a dialog's trigger is gone (the deleted account's button, the empty state's button): the
    // shown account's chip, else "New account", else the empty state's button. Read when the dialog closes, after the
    // commit, so it finds the chips of the new rows (S14.5b2 fix S3).
    const fallbackFocus = useMemo<RefObject<HTMLElement>>(
        () => ({
            get current() {
                return (
                    chipsRef.current?.querySelector<HTMLElement>('input:checked') ??
                    addRef.current ??
                    emptyRef.current
                );
            },
        }),
        [],
    );

    // The chosen account: the one picked, else the active one, else the first (a deleted one falls back the same way).
    const shown =
        accounts.find((a) => a.id === selectedId) ??
        accounts.find((a) => a.isActive) ??
        accounts[0];

    // Another account is about to be shown: the one left hears it first (its unsent edits go at once).
    const switchTo = (id: number) => {
        if (shown && shown.id !== id) onSwitchAccount?.(shown);
        setSelectedId(id);
    };

    if (pendingUid !== null) {
        const created = accounts.find((a) => a.uid === pendingUid);
        if (created) {
            setPendingUid(null);
            // Told after this render (a flush notifies other components; never during a render).
            const left = shown && shown.id !== created.id ? shown : undefined;
            if (left) queueMicrotask(() => onSwitchAccount?.(left));
            setSelectedId(created.id);
        }
    }

    // An open delete or copy dialog whose account left the list (another tab, another device, a moderator) closes and
    // says why; it never moves on to another account. Not while its own call is on its way: a deletion removes the row
    // before the call's promise resolves.
    const subjectLive = subject ? accounts.find((a) => a.id === subject.id) : undefined;
    const closeGone = (label: string) => {
        setDialog(null);
        // Shown beside the chips, and read out through the panel's status line.
        setNote(TEXT.dialogGone(label));
        setAnnounce(TEXT.dialogGone(label));
    };
    if ((dialog === 'copy' || dialog === 'delete') && subject && !subjectLive && !inFlight) {
        closeGone(subject.label);
    }

    const atLimit = accounts.length >= GAME_ACCOUNT_MAX;

    const open = (kind: Dialogs) => {
        setNote('');
        if (kind === 'copy' || kind === 'delete') {
            if (!shown) return;
            setSubject(shown);
            setOpening((n) => n + 1);
        }
        setDialog(kind);
    };

    if (state === 'loading') {
        return (
            <p className={styles.state} aria-busy="true">
                {TEXT.loading}
            </p>
        );
    }
    if (state === 'failed') {
        return (
            <p className={styles.state} role="alert">
                {TEXT.loadFailed}
            </p>
        );
    }
    if (state === 'guest') {
        return (
            <div className={styles.invite}>
                <span className={styles.inviteIcon} aria-hidden="true">
                    <DiscordIcon />
                </span>
                <h3 className={styles.inviteTitle}>{TEXT.guestTitle}</h3>
                <p className={styles.inviteText}>{TEXT.guestText}</p>
                <button
                    ref={linkRef}
                    type="button"
                    className={`${styles.action} ${styles.discord}`}
                    aria-haspopup="dialog"
                    onClick={() => onLinkDiscord(linkRef.current)}
                >
                    <DiscordIcon />
                    {TEXT.linkDiscord}
                </button>
            </div>
        );
    }

    const createDialog = (
        <CreateGameAccountDialog
            open={dialog === 'create'}
            accounts={accounts}
            fallbackFocus={fallbackFocus}
            onCancel={() => setDialog(null)}
            onCreate={async (uid, name) => {
                // The module's name for a blank one, from the count before the call (its row may arrive first).
                const label = name || defaultAccountName(accounts.length);
                setPendingUid(uid);
                const result = await actions.create(uid, name);
                if (result === null) {
                    setDialog(null);
                    setAnnounce(TEXT.created(label));
                } else {
                    setPendingUid(null);
                }
                return result;
            }}
        />
    );

    const others = shown ? accounts.filter((a) => a.id !== shown.id) : [];
    const activeId = accounts.find((a) => a.isActive)?.id;
    // The dialogs' account: the live row while it is there, else the one they were opened for.
    const subjectAccount = subjectLive ?? subject;
    const subjectOthers = subjectAccount ? accounts.filter((a) => a.id !== subjectAccount.id) : [];
    // The copy targets a lobby locks, with the lobby's code (A233 item 13: not offered).
    const lockedTargets = new Map<number, string | undefined>();
    if (locks) {
        for (const a of subjectOthers) {
            const lock = lobbyLockOf(locks, a.id);
            if (lock) lockedTargets.set(a.id, lock.joinCode);
        }
    }

    const runOnSubject = async (call: () => Promise<string | null>) => {
        setInFlight(true);
        try {
            return await call();
        } finally {
            setInFlight(false);
        }
    };

    const subjectDialogs = subjectAccount && (
        <>
            <CopyRosterDialog
                key={`copy-${opening}`}
                open={dialog === 'copy'}
                source={subjectAccount}
                targets={subjectOthers}
                locked={lockedTargets}
                fallbackFocus={fallbackFocus}
                onCancel={() => setDialog(null)}
                onTargetGone={(gone) => closeGone(gone.label)}
                onCopy={(into) =>
                    runOnSubject(async () => {
                        const result = await actions.copy(subjectAccount, into);
                        if (result === null) {
                            setDialog(null);
                            setAnnounce(TEXT.copied(subjectAccount.label, into.label));
                        }
                        return result;
                    })
                }
            />
            <DeleteGameAccountDialog
                key={`delete-${opening}`}
                open={dialog === 'delete'}
                account={subjectAccount}
                othersRemain={subjectOthers.length > 0}
                fallbackFocus={fallbackFocus}
                onCancel={() => setDialog(null)}
                onDelete={() =>
                    runOnSubject(async () => {
                        const result = await actions.remove(subjectAccount);
                        if (result === null) {
                            setDialog(null);
                            setAnnounce(TEXT.deleted(subjectAccount.label));
                        }
                        return result;
                    })
                }
            />
        </>
    );

    // One tree for both forms, so the status line and the create dialog stay mounted when the first account arrives.
    return (
        <div className={styles.panel}>
            {lobby && shown && locks === undefined && !locksPending && (
                <p className={styles.notice} role="note">
                    <ExclamationIcon className={styles.noticeIcon} />
                    <span>
                        {TEXT.lobbyNotice(lobby.code)}{' '}
                        <Link
                            to="/lobby/$lobbyId"
                            params={{ lobbyId: String(lobby.id) }}
                            className={styles.link}
                        >
                            {TEXT.goToLobby}
                        </Link>
                    </span>
                </p>
            )}
            {shown ? (
                <>
                    <ChipScroller selected={shown.id}>
                        <fieldset ref={chipsRef} className={styles.chipGroup}>
                            <legend className={hidden.visuallyHidden}>{TEXT.accountsLegend}</legend>
                            {accounts.map((a) => (
                                <GameAccountChip
                                    key={a.id}
                                    group={group}
                                    label={a.label}
                                    uid={a.uid}
                                    region={a.region}
                                    rating={a.rating}
                                    isActive={a.isActive}
                                    ownedCount={a.characters.size}
                                    pending={pendingIds?.has(a.id)}
                                    locked={locks ? locksOf(locks, a.id).length > 0 : false}
                                    checked={a.id === shown.id}
                                    onSelect={() => {
                                        setPendingUid(null);
                                        setNote('');
                                        switchTo(a.id);
                                    }}
                                />
                            ))}
                        </fieldset>
                        <GameAccountAddChip
                            buttonRef={addRef}
                            onClick={() => open('create')}
                            disabled={atLimit}
                            describedBy={atLimit ? `${group}-limit` : undefined}
                        >
                            {TEXT.newAccount}
                        </GameAccountAddChip>
                    </ChipScroller>
                    {atLimit && (
                        <p id={`${group}-limit`} className={styles.limit}>
                            {TEXT.limitReached}
                        </p>
                    )}
                    {note && <p className={styles.dialogNote}>{note}</p>}

                    {/* One account's details; keyed so a switch starts fresh (the name field, a press's lock line). */}
                    <AccountDetails
                        key={shown.id}
                        account={shown}
                        others={others}
                        active={accounts.find((a) => a.id === activeId)}
                        locks={locks}
                        ratingConfig={ratingConfig}
                        ratingPending={pendingIds?.has(shown.id) ?? false}
                        actions={actions}
                        renameFlushRef={renameFlushRef}
                        onOpen={open}
                        onAnnounce={setAnnounce}
                    />

                    {grid?.(shown, locks ? lobbyLockOf(locks, shown.id) : undefined)}
                </>
            ) : (
                <div className={styles.invite}>
                    <span className={styles.inviteIcon} aria-hidden="true">
                        <PlusIcon />
                    </span>
                    <h3 className={styles.inviteTitle}>{TEXT.emptyTitle}</h3>
                    <p className={styles.inviteText}>{TEXT.emptyText}</p>
                    <button
                        ref={emptyRef}
                        type="button"
                        className={`${styles.action} ${styles.primary}`}
                        aria-haspopup="dialog"
                        onClick={() => open('create')}
                    >
                        <PlusIcon />
                        {TEXT.emptyAction}
                    </button>
                    {note && <p className={styles.inviteText}>{note}</p>}
                </div>
            )}
            {createDialog}
            {subjectDialogs}
            <p className={hidden.visuallyHidden} role="status">
                {announce}
            </p>
        </div>
    );
}

/** The way to what locks an account: the lobby room, or the tournaments page (no tournament page of its own yet). */
function LockLink({ lock }: { lock: AccountLock }) {
    if (lock.kind === 'lobby') {
        if (lock.lobbyId === undefined) return null;
        return (
            <Link to="/lobby/$lobbyId" params={{ lobbyId: String(lock.lobbyId) }}>
                {TEXT.goToLobby}
            </Link>
        );
    }
    return <Link to="/tournaments">{TEXT.goToTournaments}</Link>;
}

function AccountDetails({
    account,
    others,
    active,
    locks,
    ratingConfig,
    ratingPending,
    actions,
    renameFlushRef,
    onOpen,
    onAnnounce,
}: {
    account: GameAccount;
    others: readonly GameAccount[];
    /** The active account (the one a switch away leaves). */
    active: GameAccount | undefined;
    locks: AccountLocks | undefined;
    ratingConfig: AccountRatingConfig | undefined;
    ratingPending: boolean;
    actions: RosterActions;
    renameFlushRef?: MutableRefObject<InlineEditFlush | null>;
    onOpen: (dialog: Dialogs) => void;
    onAnnounce: (text: string) => void;
}) {
    const id = useId();
    const [activating, setActivating] = useState(false);
    const [activeError, setActiveError] = useState<string | null>(null);
    /** Why a press on a locked copy or delete did nothing (shown under the actions, read out). */
    const [lockHint, setLockHint] = useState<string | null>(null);
    const activeMarkRef = useRef<HTMLParagraphElement>(null);
    const alive = useRef(true);

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);

    // After "Set as active" the button becomes the mark: focus follows it there.
    const focusMark = useRef(false);
    useEffect(() => {
        if (account.isActive && focusMark.current) {
            focusMark.current = false;
            activeMarkRef.current?.focus();
        }
    }, [account.isActive]);

    // What the module would refuse here (nothing while the locks are not known).
    const own = locks ? locksOf(locks, account.id) : [];
    const refusals = locks ? refusalsOf(locks, account, active?.id) : undefined;
    // One id per lock (fix pass M1): an account can hold two locks of one kind (two tournaments, or two lobbies awaiting
    // a result), so the lobby's or tournament's id is part of it; the lock's place in the list stands in when it is
    // unknown (the "i" keeps it apart from a real id).
    const lockId = (lock: AccountLock) => {
        const key = lock.kind === 'lobby' ? lock.lobbyId : lock.tournamentId;
        return `${id}-lock-${lock.kind}-${key ?? `i${own.indexOf(lock)}`}`;
    };
    const setActiveLock = refusals?.setActive;
    const setActiveBy =
        setActiveLock === undefined
            ? undefined
            : setActiveLock.accountId === account.id
              ? lockId(setActiveLock.lock)
              : `${id}-lock-active`;
    const pressText = (lock: AccountLock) =>
        lock.kind === 'lobby'
            ? TEXT.lockedLobbyPress(lock.joinCode)
            : TEXT.lockedTournamentPress(lock.name);
    // A lock that ends takes its press lines with it.
    const anyLock = Boolean(refusals?.copy || refusals?.remove || setActiveLock);
    useEffect(() => {
        if (anyLock) return;
        setLockHint(null);
        setActiveError(null);
    }, [anyLock]);

    const setActive = async () => {
        if (activating) return;
        if (setActiveLock) {
            setActiveError(
                setActiveLock.accountId === account.id
                    ? pressText(setActiveLock.lock)
                    : TEXT.lockedActivePress(active?.label ?? '', setActiveLock.lock.joinCode),
            );
            return;
        }
        setActivating(true);
        setActiveError(null);
        // Asked before the call: the SDK applies the rows (the mark) before the call's promise resolves.
        focusMark.current = true;
        const result = await actions.setActive(account);
        if (!alive.current) return;
        setActivating(false);
        if (result !== null) {
            focusMark.current = false;
            setActiveError(result);
            return;
        }
        onAnnounce(TEXT.activeSet(account.label));
    };

    const pressCopy = () => {
        if (refusals?.copy) {
            setLockHint(pressText(refusals.copy));
            return;
        }
        setLockHint(null);
        onOpen('copy');
    };
    const pressDelete = () => {
        if (refusals?.remove) {
            setLockHint(pressText(refusals.remove));
            return;
        }
        setLockHint(null);
        onOpen('delete');
    };

    const rename = (draft: string) => actions.rename(account, draft.trim());
    const nameRule = (draft: string) => gameAccountNameError(draft);

    return (
        <section className={styles.account} aria-label={TEXT.accountSection(account.label)}>
            {own.length > 0 && (
                <div className={styles.locks}>
                    {own.map((lock) => (
                        <LockNote
                            key={lockId(lock)}
                            id={lockId(lock)}
                            title={
                                lock.kind === 'lobby'
                                    ? TEXT.lockLobby(lock.joinCode)
                                    : TEXT.lockTournament(lock.name)
                            }
                            action={<LockLink lock={lock} />}
                            detail={
                                lock.kind === 'tournament'
                                    ? TEXT.lockTournamentDetail
                                    : account.isActive
                                      ? TEXT.lockLobbyDetailActive
                                      : TEXT.lockLobbyDetail
                            }
                        />
                    ))}
                </div>
            )}
            <div className={styles.fields}>
                <div className={styles.field}>
                    <span className={styles.fieldLabel} id={`${id}-name`}>
                        {TEXT.nameLabel}
                    </span>
                    <OpenEditField
                        labelledBy={`${id}-name`}
                        value={account.label}
                        maxLength={GAME_ACCOUNT_NAME_MAX}
                        validate={nameRule}
                        onSave={rename}
                        flushRef={renameFlushRef}
                        hint={TEXT.nameHint}
                    />
                </div>
                {/* Each read-only value is a group named by its label (review L6). */}
                {/* biome-ignore lint/a11y/useSemanticElements: a read-only value with its label, not a form fieldset */}
                <div className={styles.field} role="group" aria-labelledby={`${id}-uid`}>
                    <span className={styles.fieldLabel} id={`${id}-uid`}>
                        {TEXT.uidLabel}
                    </span>
                    <UidDisplay uid={account.uid} />
                    <span className={styles.fieldHint}>{TEXT.uidFixed}</span>
                </div>
                {/* biome-ignore lint/a11y/useSemanticElements: a read-only value with its label, not a form fieldset */}
                <div className={styles.field} role="group" aria-labelledby={`${id}-region`}>
                    <span className={styles.fieldLabel} id={`${id}-region`}>
                        {TEXT.regionLabel}{' '}
                        <span className={styles.fieldLabelHint}>· {TEXT.regionHint}</span>
                    </span>
                    <span className={styles.readonly}>
                        <LockIcon className={styles.readonlyIcon} />
                        {regionLabel(account.region)}
                    </span>
                </div>
            </div>

            {account.isDuplicateUid && (
                <p className={styles.quietNote}>
                    <ExclamationIcon className={styles.quietIcon} />
                    {TEXT.duplicateUid}
                </p>
            )}

            <div className={styles.stats}>
                <span className={styles.rating}>
                    <span className={styles.ratingLabel}>{TEXT.ratingLabel}</span>
                    <AccountRatingInfo config={ratingConfig} />
                    <strong
                        className={styles.ratingValue}
                        data-pending={ratingPending || undefined}
                    >
                        {account.rating.toLocaleString('en-US')}
                    </strong>
                    {ratingPending && (
                        <span className={styles.ratingPending}>
                            <span className={styles.pendingDot} aria-hidden="true" />
                            <span className={hidden.visuallyHidden}>{TEXT.ratingPending}</span>
                        </span>
                    )}
                </span>
                <span className={styles.owned}>{TEXT.ownedCount(account.characters.size)}</span>
                <span className={styles.activeSlot}>
                    {account.isActive ? (
                        <p ref={activeMarkRef} className={styles.activeMark} tabIndex={-1}>
                            {TEXT.activeMark}
                        </p>
                    ) : (
                        <button
                            type="button"
                            className={`${styles.action} ${styles.secondary}`}
                            aria-disabled={activating || setActiveLock !== undefined || undefined}
                            data-locked={setActiveLock ? '' : undefined}
                            aria-describedby={
                                [setActiveBy, activeError ? `${id}-active-error` : undefined]
                                    .filter(Boolean)
                                    .join(' ') || undefined
                            }
                            onClick={() => void setActive()}
                        >
                            {activating ? TEXT.settingActive : TEXT.setActive}
                        </button>
                    )}
                </span>
            </div>
            {setActiveLock && setActiveLock.accountId !== account.id && (
                <LockNote
                    id={`${id}-lock-active`}
                    tone="quiet"
                    title={TEXT.lockActiveElsewhere(
                        active?.label ?? '',
                        setActiveLock.lock.joinCode,
                    )}
                    action={<LockLink lock={setActiveLock.lock} />}
                />
            )}
            <p id={`${id}-active-error`} className={styles.error} role="status">
                {activeError}
            </p>

            <div className={styles.actions}>
                {others.length > 0 && (
                    <button
                        type="button"
                        className={`${styles.action} ${styles.secondary}`}
                        aria-haspopup={refusals?.copy ? undefined : 'dialog'}
                        aria-disabled={refusals?.copy ? true : undefined}
                        data-locked={refusals?.copy ? '' : undefined}
                        aria-describedby={refusals?.copy ? lockId(refusals.copy) : undefined}
                        onClick={pressCopy}
                    >
                        <CopyIcon />
                        {TEXT.copyTo}
                    </button>
                )}
                <button
                    type="button"
                    className={`${styles.action} ${styles.delete}`}
                    aria-haspopup={refusals?.remove ? undefined : 'dialog'}
                    aria-disabled={refusals?.remove ? true : undefined}
                    data-locked={refusals?.remove ? '' : undefined}
                    aria-describedby={refusals?.remove ? lockId(refusals.remove) : undefined}
                    onClick={pressDelete}
                >
                    <TrashIcon />
                    {TEXT.deleteAccount}
                </button>
            </div>
            <p className={styles.lockHint} role="status">
                {lockHint}
            </p>
        </section>
    );
}
