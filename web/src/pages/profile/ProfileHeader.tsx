import type { HsrCharacter, MyProfileRow } from '@bindings/types';
import {
    USERNAME_MAX_LENGTH,
    usernameRuleError,
    usernameTakenText,
} from '@shared/identity/username';
import { type MutableRefObject, useRef, useState } from 'react';
import { AvatarImage } from '@/components/AvatarImage/AvatarImage';
import { CameraIcon, CheckCircleIcon, CheckIcon, CopyIcon } from '@/components/Icons/Icons';
import { InfoPopover } from '@/components/InfoPopover/InfoPopover';
import {
    InlineEditField,
    type InlineEditFlush,
    type InlineEditNote,
} from '@/components/InlineEditField/InlineEditField';
import { useSaveBeforeLeaving } from '@/components/InlineEditField/useSaveBeforeLeaving';
import { reducerErrorText } from '@/lib/reducerError';
import { useCopyText } from '@/lib/useCopyText';
import { NotConnectedError, useReducerCall } from '@/stdb/useReducerCall';
import { useUsernameCheck } from '@/stdb/useUsernameCheck';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './ProfileHeader.module.css';
import { displayNameRuleError } from './profileModel';
import { PROFILE_TEXT as TEXT } from './profileText';

/*
 * The profile's header band (profile.html `.profileTop`): the avatar button (opens the picker), the display name as
 * the page's `h1` with its edit field, the account badges, and the username block (`.uidCluster`: the label
 * "Username" with its rule in the shared info popover, the pill with its copy button and, for a verified user, its
 * edit field, A226 R2). Both names edit in place (A231 item 3): Enter or a click elsewhere on the page saves, Escape
 * cancels. The rules are the module's: the display name's (1 to 32 after trimming) and the username's from
 * `@shared/identity/username`, the very function `update_username` runs. "Taken" shows while typing (after a pause,
 * through `view_username_taken`) and from the refusal on Save. Each name's once-per-hour limit is the module's refusal
 * text, shown as sent (no clock here); the display name's field says the limit while open, the username's info icon
 * says it. A navigation inside the app first saves an open draft, and stays on the page when the module refuses it
 * (`useSaveBeforeLeaving`, S14.5a2-fix S5). The username's label and info icon are the field's companions: opening the
 * rule while editing is not leaving the field (S3).
 */

const ERRORS = { notConnected: TEXT.notConnected, failed: TEXT.failed };

export function ProfileHeader({
    profile,
    fallbackName,
    avatar,
    onOpenPicker,
}: {
    profile: MyProfileRow | undefined;
    /** The name until the profile row is in (the bar's, from the auth store). */
    fallbackName: string | undefined;
    avatar: HsrCharacter | undefined;
    onOpenPicker: (trigger: HTMLButtonElement) => void;
}) {
    const updateDisplayName = useReducerCall((r, newDisplayName: string) => {
        if (!r.updateDisplayName) throw new NotConnectedError();
        return r.updateDisplayName({ newDisplayName });
    });
    const name = profile?.displayName ?? fallbackName ?? TEXT.nameFallback;
    const nameFlush = useRef<InlineEditFlush | null>(null);
    const usernameFlush = useRef<InlineEditFlush | null>(null);
    useSaveBeforeLeaving([nameFlush, usernameFlush]);

    return (
        // A `div`, not a `header`: a header outside a sectioning element counts as a second banner beside the bar's.
        <div className={styles.band}>
            <div className={styles.inner}>
                <div className={styles.identity}>
                    <button
                        type="button"
                        className={styles.avatar}
                        aria-haspopup="dialog"
                        aria-label={TEXT.avatarButton}
                        disabled={!profile}
                        onClick={(e) => onOpenPicker(e.currentTarget)}
                    >
                        <AvatarImage
                            name={name}
                            imageUrl={avatar?.imageUrl}
                            size={60}
                            className={styles.avatarDisc}
                        />
                        <span className={styles.avatarBadge} aria-hidden="true">
                            <CameraIcon className={styles.avatarBadgeIcon} />
                        </span>
                    </button>
                    <div className={styles.nameBlock}>
                        {profile ? (
                            <InlineEditField
                                label={TEXT.displayName}
                                editLabel={TEXT.editDisplayName}
                                value={profile.displayName}
                                maxLength={USERNAME_MAX_LENGTH}
                                validate={displayNameRuleError}
                                // One change per hour (A231 item 2): said while the field is open (review M4).
                                hint={TEXT.displayNameHint}
                                flushRef={nameFlush}
                                inputClassName={styles.nameInput}
                                // The page keeps its h1 while the name is a field (review M2).
                                whileEditing={<h1 className={hidden.visuallyHidden}>{name}</h1>}
                                onSave={async (draft) => {
                                    try {
                                        await updateDisplayName(draft.trim());
                                        return null;
                                    } catch (error) {
                                        // The module's refusal as sent: the once-per-hour limit included (A231 item 2).
                                        return reducerErrorText(error, ERRORS);
                                    }
                                }}
                            >
                                <h1 className={styles.name}>{name}</h1>
                            </InlineEditField>
                        ) : (
                            <h1 className={styles.name}>{name}</h1>
                        )}
                        <Badges profile={profile} />
                    </div>
                </div>
                {profile && <UsernameCluster profile={profile} flushRef={usernameFlush} />}
            </div>
        </div>
    );
}

function Badges({ profile }: { profile: MyProfileRow | undefined }) {
    if (!profile) return null;
    const role = TEXT.roleBadge[profile.role.tag];
    if (!profile.isGuest && !role) return null;
    return (
        <p className={styles.badges}>
            {profile.isGuest && <span className={styles.badge}>{TEXT.guestBadge}</span>}
            {role && (
                <span className={styles.badge} data-tone="role">
                    {role}
                </span>
            )}
        </p>
    );
}

/**
 * The username block, the mockup's `.uidCluster` in one row: a rule, the label with the info icon, the pill (copy
 * button inside) and the pencil. While editing, the field takes the pill's place with its lines under it.
 */
function UsernameCluster({
    profile,
    flushRef,
}: {
    profile: MyProfileRow;
    flushRef: MutableRefObject<InlineEditFlush | null>;
}) {
    const verified = !profile.isGuest;
    const headRef = useRef<HTMLSpanElement>(null);
    const updateUsername = useReducerCall((r, newUsername: string) => {
        if (!r.updateUsername) throw new NotConnectedError();
        return r.updateUsername({ newUsername });
    });
    const [draft, setDraft] = useState<string | null>(null);
    const candidate =
        draft !== null && draft.trim() !== profile.username && usernameRuleError(draft) === null
            ? draft.trim()
            : null;
    const check = useUsernameCheck(candidate);
    const note = noteFor(check);

    const pill = <UsernamePill username={profile.username} />;

    return (
        <div className={styles.uid}>
            <span className={styles.uidRule} aria-hidden="true" />
            <span className={styles.uidHead} ref={headRef}>
                <span className={styles.uidLabel}>
                    {profile.hasDiscordLinked && (
                        <span className={styles.verified} title={TEXT.verified}>
                            <CheckCircleIcon className={styles.verifiedIcon} />
                            <span className={hidden.visuallyHidden}>{TEXT.verified}: </span>
                        </span>
                    )}
                    {TEXT.uidLabel}
                </span>
                {/* Beside the label, not in it: the panel would take the label's capitals and spacing. */}
                <InfoPopover label={verified ? TEXT.usernameInfo : TEXT.guestUsernameInfo}>
                    {verified ? TEXT.usernameHint : TEXT.guestUsernameHint}
                </InfoPopover>
            </span>
            {verified ? (
                <InlineEditField
                    label={TEXT.username}
                    editLabel={TEXT.editUsername}
                    value={profile.username}
                    maxLength={USERNAME_MAX_LENGTH}
                    validate={(value) =>
                        value.trim() === profile.username ? null : usernameRuleError(value)
                    }
                    onDraftChange={setDraft}
                    note={note}
                    // Reading the rule while editing is not leaving the field (review S3).
                    companions={[headRef]}
                    flushRef={flushRef}
                    // Typed letters become lowercase, the rule's only case (review M3).
                    transform={toLowerCase}
                    inputClassName={styles.usernameInput}
                    className={styles.uidField}
                    onSave={async (value) => {
                        try {
                            await updateUsername(value.trim());
                            return null;
                        } catch (error) {
                            return reducerErrorText(error, ERRORS);
                        }
                    }}
                >
                    {pill}
                </InlineEditField>
            ) : (
                pill
            )}
        </div>
    );
}

const toLowerCase = (raw: string) => raw.toLowerCase();

function noteFor(check: ReturnType<typeof useUsernameCheck>): InlineEditNote | null {
    switch (check.state) {
        case 'idle':
            return null;
        case 'checking':
            return { text: TEXT.usernameChecking, tone: 'quiet' };
        case 'free':
            return { text: TEXT.usernameFree, tone: 'ok' };
        case 'taken':
            return { text: usernameTakenText(check.name), tone: 'error' };
        case 'unknown':
            return { text: TEXT.usernameUnknown, tone: 'quiet' };
    }
}

/** The username in its pill with the copy button (`useCopyText`, web-guidance copy-button.md). */
function UsernamePill({ username }: { username: string }) {
    const { state, message, copy } = useCopyText(username, {
        copied: TEXT.copied(username),
        failed: TEXT.copyFailed(username),
    });
    return (
        <span className={styles.pill}>
            <span className={styles.pillText}>{username}</span>
            <button
                type="button"
                className={styles.copy}
                data-state={state}
                aria-label={TEXT.copyUsername}
                title={TEXT.copyUsername}
                onClick={() => void copy()}
            >
                {state === 'copied' ? (
                    <CheckIcon className={styles.copyIcon} />
                ) : (
                    <CopyIcon className={styles.copyIcon} />
                )}
            </button>
            <span className={hidden.visuallyHidden} role="status">
                {message}
            </span>
        </span>
    );
}
