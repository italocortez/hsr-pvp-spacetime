import type { AccountRatingConfig } from '@bindings/types';
import { Link } from '@tanstack/react-router';
import { type MutableRefObject, useEffect, useId, useRef, useState } from 'react';
import { AccountRatingInfo } from '@/components/AccountRatingInfo/AccountRatingInfo';
import { DiscordIcon } from '@/components/DiscordIcon/DiscordIcon';
import { ExclamationIcon } from '@/components/ExclamationIcon/ExclamationIcon';
import { GameAccountAddChip, GameAccountChip } from '@/components/GameAccountChip/GameAccountChip';
import { CopyIcon, LockIcon, PlusIcon, TrashIcon } from '@/components/Icons/Icons';
import {
    InlineEditField,
    type InlineEditFlush,
} from '@/components/InlineEditField/InlineEditField';
import { SectionLabel } from '@/components/SectionLabel/SectionLabel';
import { UidDisplay } from '@/components/UidDisplay/UidDisplay';
import {
    GAME_ACCOUNT_MAX,
    GAME_ACCOUNT_NAME_MAX,
    type GameAccount,
    gameAccountNameError,
    regionLabel,
} from '@/lib/gameAccounts';
import { NO_AUTOFILL } from '@/lib/noAutofill';
import hidden from '@/styles/visuallyHidden.module.css';
import { CopyRosterDialog } from './CopyRosterDialog';
import { CreateGameAccountDialog } from './CreateGameAccountDialog';
import { DeleteGameAccountDialog } from './DeleteGameAccountDialog';
import styles from './RosterAccountsPanel.module.css';
import { ROSTER_TEXT as TEXT } from './rosterText';
import type { RosterVariants } from './rosterVariants';

/*
 * The roster view's game accounts panel (S14.5b2; design/mockups/profile.html `#viewRoster`: `.rosterAccounts`,
 * `.acctPanel`). Presentational: it takes the accounts (from `view_my_roster`, grouped by `gameAccountsFromRows`) and
 * the actions as functions that answer null (done) or the sentence to show, so the route (`RosterView`) and the dev
 * fixture page (`dev/RosterDemo`) drive the same panel. It never subscribes anything.
 *
 * - The accounts as choice chips (shared `GameAccountChip`, one radio group): the chip picks the account shown below;
 *   it does not change the active account (A226 R4). "New account" opens the create dialog, shown but not offered at
 *   the limit of 5, with the reason under the row.
 * - The shown account: its name (renamed in place; A the pencil field, B the mockup's open field), the UID read-only
 *   with copy (shared `UidDisplay`) and the line that a moderator corrects a UID, the region from the UID, the rating
 *   with the shared explanation, the owned count, "Set as active" as its own action (the active one shows the mark),
 *   the quiet note on a UID another account also uses (A231 item 14), "Copy roster from…" and "Delete account" (A a
 *   dialog, B the mockup's two-press button).
 * - While the person is in a lobby (Layer 0's `view_my_lobbies`), a notice at the top (A231 item 13); the module's
 *   refusal still shows on an attempt.
 * - States: loading, failed, guest (Link Discord), no accounts (an inviting empty card with the create action).
 * - The character grid is S14.5b3: a marked placeholder holds its place.
 */

export type RosterPanelState = 'loading' | 'failed' | 'guest' | 'ready';

/** Each answers null when done, else the sentence to show (the module's refusal or a connection sentence). */
export type RosterActions = {
    create: (uid: string, name: string) => Promise<string | null>;
    rename: (account: GameAccount, name: string) => Promise<string | null>;
    setActive: (account: GameAccount) => Promise<string | null>;
    remove: (account: GameAccount) => Promise<string | null>;
    copy: (source: GameAccount, target: GameAccount) => Promise<string | null>;
};

export type RosterLobby = { id: number; code: string };

/** How long the two-press delete (look B) stays armed: the mockup's 3 s. */
export const DELETE_ARM_MS = 3000;

type Dialogs = 'create' | 'copy' | 'delete' | null;

export function RosterAccountsPanel({
    state,
    accounts,
    ratingConfig,
    lobby,
    actions,
    variants,
    onLinkDiscord,
    renameFlushRef,
}: {
    state: RosterPanelState;
    accounts: readonly GameAccount[];
    ratingConfig: AccountRatingConfig | undefined;
    /** The first lobby the person is in, if any (the notice). */
    lobby: RosterLobby | undefined;
    actions: RosterActions;
    variants: RosterVariants;
    onLinkDiscord: (trigger: HTMLElement | null) => void;
    /** The page's leave guard reads the pencil field's flush here (look A). */
    renameFlushRef?: MutableRefObject<InlineEditFlush | null>;
}) {
    const group = useId();
    const [selectedId, setSelectedId] = useState<number | undefined>(undefined);
    const [dialog, setDialog] = useState<Dialogs>(null);
    const [announce, setAnnounce] = useState('');
    /** The UID just created: its account is chosen once its row arrives. */
    const pendingUid = useRef<string | null>(null);
    const linkRef = useRef<HTMLButtonElement>(null);
    const addRef = useRef<HTMLButtonElement>(null);

    // The chosen account: the one picked, else the active one, else the first (a deleted one falls back the same way).
    const shown =
        accounts.find((a) => a.id === selectedId) ??
        accounts.find((a) => a.isActive) ??
        accounts[0];

    useEffect(() => {
        const uid = pendingUid.current;
        if (uid === null) return;
        const created = accounts.find((a) => a.uid === uid);
        if (!created) return;
        pendingUid.current = null;
        setSelectedId(created.id);
    }, [accounts]);

    const atLimit = accounts.length >= GAME_ACCOUNT_MAX;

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
            onCancel={() => setDialog(null)}
            onCreate={async (uid, name) => {
                const result = await actions.create(uid, name);
                if (result === null) {
                    pendingUid.current = uid;
                    setDialog(null);
                    setAnnounce(TEXT.created(name || uid));
                }
                return result;
            }}
        />
    );

    const others = shown ? accounts.filter((a) => a.id !== shown.id) : [];

    // One tree for both forms, so the status line and the create dialog stay mounted when the first account arrives.
    return (
        <div className={styles.panel}>
            {lobby && (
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
                    <div className={styles.chips} data-chips={variants.chips}>
                        <fieldset className={styles.chipGroup}>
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
                                    checked={a.id === shown.id}
                                    onSelect={() => setSelectedId(a.id)}
                                />
                            ))}
                        </fieldset>
                        <GameAccountAddChip
                            buttonRef={addRef}
                            onClick={() => setDialog('create')}
                            disabled={atLimit}
                            describedBy={atLimit ? `${group}-limit` : undefined}
                        >
                            {TEXT.newAccount}
                        </GameAccountAddChip>
                    </div>
                    {atLimit && (
                        <p id={`${group}-limit`} className={styles.limit}>
                            {TEXT.limitReached}
                        </p>
                    )}

                    {/* One account's details; keyed so a switch starts fresh (an open name field, an armed delete). */}
                    <AccountDetails
                        key={shown.id}
                        account={shown}
                        others={others}
                        ratingConfig={ratingConfig}
                        actions={actions}
                        variants={variants}
                        renameFlushRef={renameFlushRef}
                        onOpen={setDialog}
                        onAnnounce={setAnnounce}
                    />

                    <GridPlaceholder />

                    <CopyRosterDialog
                        open={dialog === 'copy'}
                        target={shown}
                        sources={others}
                        onCancel={() => setDialog(null)}
                        onCopy={async (source) => {
                            const result = await actions.copy(source, shown);
                            if (result === null) {
                                setDialog(null);
                                setAnnounce(TEXT.copied(source.label, shown.label));
                            }
                            return result;
                        }}
                    />
                    <DeleteGameAccountDialog
                        open={dialog === 'delete'}
                        account={shown}
                        othersRemain={others.length > 0}
                        onCancel={() => setDialog(null)}
                        onDelete={async () => {
                            const result = await actions.remove(shown);
                            if (result === null) {
                                setDialog(null);
                                setAnnounce(TEXT.deleted(shown.label));
                                // Focus to the row, not to a button of the account that is gone.
                                addRef.current?.focus();
                            }
                            return result;
                        }}
                    />
                </>
            ) : (
                <div className={styles.invite}>
                    <span className={styles.inviteIcon} aria-hidden="true">
                        <PlusIcon />
                    </span>
                    <h3 className={styles.inviteTitle}>{TEXT.emptyTitle}</h3>
                    <p className={styles.inviteText}>{TEXT.emptyText}</p>
                    <button
                        type="button"
                        className={`${styles.action} ${styles.primary}`}
                        aria-haspopup="dialog"
                        onClick={() => setDialog('create')}
                    >
                        <PlusIcon />
                        {TEXT.emptyAction}
                    </button>
                </div>
            )}
            {createDialog}
            <p className={hidden.visuallyHidden} role="status">
                {announce}
            </p>
        </div>
    );
}

function AccountDetails({
    account,
    others,
    ratingConfig,
    actions,
    variants,
    renameFlushRef,
    onOpen,
    onAnnounce,
}: {
    account: GameAccount;
    others: readonly GameAccount[];
    ratingConfig: AccountRatingConfig | undefined;
    actions: RosterActions;
    variants: RosterVariants;
    renameFlushRef?: MutableRefObject<InlineEditFlush | null>;
    onOpen: (dialog: Dialogs) => void;
    onAnnounce: (text: string) => void;
}) {
    const id = useId();
    const [activating, setActivating] = useState(false);
    const [activeError, setActiveError] = useState<string | null>(null);
    const [armed, setArmed] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const armTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const activeMarkRef = useRef<HTMLParagraphElement>(null);
    const alive = useRef(true);

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            clearTimeout(armTimer.current);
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

    const setActive = async () => {
        if (activating) return;
        setActivating(true);
        setActiveError(null);
        const result = await actions.setActive(account);
        if (!alive.current) return;
        setActivating(false);
        if (result !== null) {
            setActiveError(result);
            return;
        }
        focusMark.current = true;
        onAnnounce(TEXT.activeSet(account.label));
    };

    // Look B: the mockup's two-press delete ("Confirm delete?" for 3 s, then back).
    const pressDelete = async () => {
        if (deleting) return;
        if (!armed) {
            setArmed(true);
            setDeleteError(null);
            clearTimeout(armTimer.current);
            armTimer.current = setTimeout(() => {
                if (alive.current) setArmed(false);
            }, DELETE_ARM_MS);
            return;
        }
        clearTimeout(armTimer.current);
        setArmed(false);
        setDeleting(true);
        const result = await actions.remove(account);
        // Said by the panel, which stays: this part may already be gone with the account.
        if (result === null) onAnnounce(TEXT.deleted(account.label));
        if (!alive.current) return;
        setDeleting(false);
        if (result !== null) setDeleteError(result);
    };

    const rename = (draft: string) => actions.rename(account, draft.trim());
    const nameRule = (draft: string) => gameAccountNameError(draft);

    return (
        <section className={styles.account} aria-label={TEXT.accountSection(account.label)}>
            <div className={styles.fields}>
                <div className={styles.field}>
                    <span className={styles.fieldLabel} id={`${id}-name`}>
                        {TEXT.nameLabel}
                    </span>
                    {variants.rename === 'pencil' ? (
                        <InlineEditField
                            label={TEXT.nameLabel}
                            editLabel={TEXT.editName}
                            value={account.label}
                            maxLength={GAME_ACCOUNT_NAME_MAX}
                            validate={nameRule}
                            onSave={rename}
                            flushRef={renameFlushRef}
                            inputClassName={styles.nameInput}
                        >
                            <h3 className={styles.name}>{account.label}</h3>
                        </InlineEditField>
                    ) : (
                        <OpenNameField
                            labelledBy={`${id}-name`}
                            value={account.label}
                            validate={nameRule}
                            onSave={rename}
                        />
                    )}
                </div>
                <div className={styles.field}>
                    <span className={styles.fieldLabel}>{TEXT.uidLabel}</span>
                    <UidDisplay uid={account.uid} />
                    <span className={styles.fieldHint}>{TEXT.uidFixed}</span>
                </div>
                <div className={styles.field}>
                    <span className={styles.fieldLabel}>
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
                    <strong className={styles.ratingValue}>
                        {account.rating.toLocaleString('en-US')}
                    </strong>
                </span>
                <span className={styles.owned}>{TEXT.ownedCount(account.characters.size)}</span>
                <span className={styles.activeSlot}>
                    {account.isActive ? (
                        <p
                            ref={activeMarkRef}
                            className={styles.activeMark}
                            tabIndex={-1}
                            title={TEXT.activeHint}
                        >
                            {TEXT.activeMark}
                        </p>
                    ) : (
                        <button
                            type="button"
                            className={`${styles.action} ${styles.secondary}`}
                            aria-disabled={activating || undefined}
                            aria-describedby={activeError ? `${id}-active-error` : undefined}
                            onClick={() => void setActive()}
                        >
                            {activating ? TEXT.settingActive : TEXT.setActive}
                        </button>
                    )}
                </span>
            </div>
            <p id={`${id}-active-error`} className={styles.error} role="status">
                {activeError}
            </p>

            <div className={styles.actions}>
                {others.length > 0 && (
                    <button
                        type="button"
                        className={`${styles.action} ${styles.secondary}`}
                        aria-haspopup="dialog"
                        onClick={() => onOpen('copy')}
                    >
                        <CopyIcon />
                        {TEXT.copyFrom}
                    </button>
                )}
                {variants.delete === 'dialog' ? (
                    <button
                        type="button"
                        className={`${styles.action} ${styles.delete}`}
                        aria-haspopup="dialog"
                        onClick={() => onOpen('delete')}
                    >
                        <TrashIcon />
                        {TEXT.deleteAccount}
                    </button>
                ) : (
                    <button
                        type="button"
                        className={`${styles.action} ${styles.delete}`}
                        data-armed={armed || undefined}
                        aria-disabled={deleting || undefined}
                        aria-describedby={deleteError ? `${id}-delete-error` : undefined}
                        onClick={() => void pressDelete()}
                    >
                        <TrashIcon />
                        {armed ? TEXT.confirmDelete : TEXT.deleteAccount}
                    </button>
                )}
            </div>
            {variants.delete === 'twoPress' && (
                <p id={`${id}-delete-error`} className={styles.error} role="status">
                    {deleteError}
                </p>
            )}
        </section>
    );
}

/** Look B of renaming: the mockup's always-open field; leaving it or Enter saves, Escape puts the name back. */
function OpenNameField({
    labelledBy,
    value,
    validate,
    onSave,
}: {
    labelledBy: string;
    value: string;
    validate: (draft: string) => string | null;
    onSave: (draft: string) => Promise<string | null>;
}) {
    const id = useId();
    const [draft, setDraft] = useState(value);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const focused = useRef(false);

    // A new saved name (from the server) shows while the field is not being edited.
    useEffect(() => {
        if (!focused.current) setDraft(value);
    }, [value]);

    const save = async () => {
        if (saving || draft.trim() === value.trim()) {
            setError(null);
            return;
        }
        const rule = validate(draft);
        if (rule) {
            setError(rule);
            return;
        }
        setSaving(true);
        const result = await onSave(draft);
        setSaving(false);
        setError(result);
    };

    return (
        <span className={styles.openField}>
            <input
                type="text"
                className={styles.openInput}
                aria-labelledby={labelledBy}
                aria-invalid={error !== null}
                aria-describedby={error ? `${id}-error` : undefined}
                value={draft}
                maxLength={GAME_ACCOUNT_NAME_MAX}
                readOnly={saving}
                {...NO_AUTOFILL}
                onFocus={() => {
                    focused.current = true;
                }}
                onChange={(e) => {
                    setDraft(e.currentTarget.value);
                    setError(null);
                }}
                onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        void save();
                    } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setDraft(value);
                        setError(null);
                    }
                }}
                onBlur={() => {
                    focused.current = false;
                    void save();
                }}
            />
            <span id={`${id}-error`} className={styles.error} role="status">
                {error}
            </span>
        </span>
    );
}

/** S14.5b3 puts the character grid here (the filter bar, the cards, the save line). */
function GridPlaceholder() {
    const titleId = useId();
    return (
        <section className={styles.grid} aria-labelledby={titleId} data-placeholder="S14.5b3">
            <SectionLabel id={titleId} level={3}>
                {TEXT.gridTitle}
            </SectionLabel>
            <p className={styles.gridStub}>{TEXT.gridPlaceholder}</p>
        </section>
    );
}
