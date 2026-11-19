import type { HsrCharacter, MyProfileRow } from '@bindings/types';
import {
    USERNAME_MAX_LENGTH,
    usernameRuleError,
    usernameTakenText,
} from '@shared/identity/username';
import { useState } from 'react';
import { CameraIcon, CheckCircleIcon, CheckIcon, CopyIcon } from '@/components/Icons/Icons';
import { InlineEditField, type InlineEditNote } from '@/components/InlineEditField/InlineEditField';
import { RemoteImage } from '@/components/RemoteImage/RemoteImage';
import { reducerErrorText } from '@/lib/reducerError';
import { useCopyText } from '@/lib/useCopyText';
import { NotConnectedError, useReducerCall } from '@/stdb/useReducerCall';
import { useUsernameCheck } from '@/stdb/useUsernameCheck';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './ProfileHeader.module.css';
import { displayNameRuleError } from './profileModel';
import { PROFILE_TEXT as TEXT } from './profileText';

/*
 * The profile's header band (profile.html `.profileTop`): the avatar button (opens the picker), the kicker, the display
 * name as the page's `h1` with its edit field, the account badges, and the username ("IPC Battleground UID") with its
 * copy button and, for a verified user, its edit field (A226 R2). The rules are the module's: the display name's
 * (1 to 32 after trimming) and the username's from `@shared/identity/username`, the very function `update_username`
 * runs. "Taken" shows while typing (after a pause, through `view_user_by_username`) and from the refusal on Save; the
 * once-per-hour limit is the module's refusal text, no clock here.
 */

const ERRORS = { notConnected: TEXT.notConnected, failed: TEXT.failed };

export function ProfileHeader({
    profile,
    fallbackName,
    avatar,
    nameForm,
    onOpenPicker,
}: {
    profile: MyProfileRow | undefined;
    /** The name until the profile row is in (the bar's, from the auth store). */
    fallbackName: string | undefined;
    avatar: HsrCharacter | undefined;
    nameForm: 'inline' | 'panel';
    onOpenPicker: (trigger: HTMLButtonElement) => void;
}) {
    const updateDisplayName = useReducerCall((r, newDisplayName: string) => {
        if (!r.updateDisplayName) throw new NotConnectedError();
        return r.updateDisplayName({ newDisplayName });
    });
    const name = profile?.displayName ?? fallbackName ?? TEXT.nameFallback;
    const initial = name.trim().charAt(0).toUpperCase() || '?';
    const initialMark = (
        <span className={styles.avatarInitial} aria-hidden="true">
            {initial}
        </span>
    );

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
                        {avatar ? (
                            <RemoteImage
                                src={avatar.imageUrl}
                                alt=""
                                width={60}
                                height={60}
                                aboveFold
                                className={styles.avatarImage}
                                fallback={initialMark}
                            />
                        ) : (
                            initialMark
                        )}
                        <span className={styles.avatarBadge} aria-hidden="true">
                            <CameraIcon className={styles.avatarBadgeIcon} />
                        </span>
                    </button>
                    <div className={styles.nameBlock}>
                        <p className={styles.kicker}>{TEXT.kicker}</p>
                        {profile ? (
                            <InlineEditField
                                label={TEXT.displayName}
                                editLabel={TEXT.editDisplayName}
                                value={profile.displayName}
                                form={nameForm}
                                maxLength={USERNAME_MAX_LENGTH}
                                validate={displayNameRuleError}
                                inputClassName={styles.nameInput}
                                // The page keeps its h1 while the name is a field (review M2).
                                whileEditing={<h1 className={hidden.visuallyHidden}>{name}</h1>}
                                onSave={async (draft) => {
                                    try {
                                        await updateDisplayName(draft.trim());
                                        return null;
                                    } catch (error) {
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
                {profile && <UsernameCluster profile={profile} nameForm={nameForm} />}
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

function UsernameCluster({
    profile,
    nameForm,
}: {
    profile: MyProfileRow;
    nameForm: 'inline' | 'panel';
}) {
    const verified = !profile.isGuest;
    const updateUsername = useReducerCall((r, newUsername: string) => {
        if (!r.updateUsername) throw new NotConnectedError();
        return r.updateUsername({ newUsername });
    });
    const [draft, setDraft] = useState<string | null>(null);
    const candidate =
        draft !== null && draft.trim() !== profile.username && usernameRuleError(draft) === null
            ? draft.trim()
            : null;
    const check = useUsernameCheck(candidate, profile.id);
    const note = noteFor(check);

    const pill = <UsernamePill username={profile.username} />;

    return (
        <div className={styles.uid}>
            <span className={styles.uidRule} aria-hidden="true" />
            <div className={styles.uidBody}>
                <span className={styles.uidLabel}>
                    {profile.hasDiscordLinked && (
                        <span className={styles.verified} title={TEXT.verified}>
                            <CheckCircleIcon className={styles.verifiedIcon} />
                            <span className={hidden.visuallyHidden}>{TEXT.verified}: </span>
                        </span>
                    )}
                    {TEXT.uidLabel}
                </span>
                {verified ? (
                    <InlineEditField
                        label={TEXT.username}
                        editLabel={TEXT.editUsername}
                        value={profile.username}
                        form={nameForm}
                        maxLength={USERNAME_MAX_LENGTH}
                        validate={(value) =>
                            value.trim() === profile.username ? null : usernameRuleError(value)
                        }
                        onDraftChange={setDraft}
                        note={note}
                        // One change per hour (A228): leaving the field never sends a username; Enter or Save does
                        // (review S2). Typed letters become lowercase, the rule's only case (review M3).
                        saveOnBlur={false}
                        transform={toLowerCase}
                        inputClassName={styles.usernameInput}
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
                <span className={styles.uidHint}>
                    {verified ? TEXT.usernameHint : TEXT.guestUsernameHint}
                </span>
            </div>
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
