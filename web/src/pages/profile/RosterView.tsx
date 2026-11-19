import type { MyRosterAccountRow } from '@bindings/types';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '@/auth/authStore';
import type { InlineEditFlush } from '@/components/InlineEditField/InlineEditField';
import { useSaveBeforeLeaving } from '@/components/InlineEditField/useSaveBeforeLeaving';
import { type GameAccount, gameAccountsFromRows } from '@/lib/gameAccounts';
import { reducerErrorText } from '@/lib/reducerError';
import type { RosterSaveStatus, Want } from '@/lib/rosterEdits';
import { archetypeNamesByCharacter, archetypeOptions } from '@/lib/rosterModel';
import { openSignInDialog } from '@/pages/sign-in/signInDialogState';
import { useStdbConnection } from '@/stdb/connectionContext';
import { useMyLobbies } from '@/stdb/myLobbies';
import { retryReferenceSet, useReferenceSet } from '@/stdb/referenceSet';
import { getRosterEditQueue } from '@/stdb/rosterEditQueue';
import { NotConnectedError, useReducerCall } from '@/stdb/useReducerCall';
import { useRows } from '@/stdb/useRows';
import { ProfileSubview } from './ProfileSubview';
import { useProfileFrameContext } from './profileFrameContext';
import { noticeLobbyOf } from './profileModel';
import {
    RosterAccountsPanel,
    type RosterActions,
    type RosterPanelState,
} from './RosterAccountsPanel';
import { RosterCharacterGrid } from './RosterCharacterGrid';
import { gridCharacters } from './rosterGridModel';
import { ROSTER_TEXT as TEXT } from './rosterText';
import { type RosterVariants, rosterVariants } from './rosterVariants';
import { useMyProfile } from './useProfileData';
import { useRosterEditing } from './useRosterEditing';

/*
 * `/profile/roster` (S14.5b2, S14.5b3): the sub-view's bar, the game accounts panel and the character grid. The rows
 * are the frame's `view_my_roster` and `account_rating_config` (read from the cache, with the frame's readiness from
 * `ProfileFrameContext`; one subscription per table per route), and the lobby notice reads Layer 0's
 * `view_my_lobbies`. The grid starts the reference set's base group (characters, archetypes, links; A226 R1) when it
 * first shows, so a guest or a person with no game account never starts it; the profile home never does.
 *
 * Each account action is one reducer call (`RosterReducersLike`): create, rename (the privacy flags sent back
 * unchanged, A226 R5), set active, delete, copy (`mode: 'copy'` only, A231 item 15). A failure becomes the module's
 * refusal or one of the profile's connection sentences (`reducerErrorText`), shown where the action was made.
 *
 * Character edits go through the session's save queue (`stdb/rosterEditQueue.ts`, rules in `lib/rosterEdits.ts`):
 * shown at once, sent 5 s after the last click and at the latest 15 s after the first (A231 item 10); sent at once when
 * another account is shown, before a copy, when the view is left (the leave guard waits up to 3 s) and when the tab is
 * hidden or closed.
 */

/** How long a copy waits for the unsent edits of its two accounts to be saved (a batch in flight is one round trip). */
const COPY_WAIT_MS = 10_000;

export function RosterView() {
    const auth = useAuth();
    const profile = useMyProfile();
    const frame = useProfileFrameContext();
    const isGuest = profile?.isGuest ?? auth.user?.isGuest ?? false;

    const rows = useRows<MyRosterAccountRow>((c) => c.db.viewMyRoster, frame.rosterState);
    const stored = useMemo(() => gameAccountsFromRows(rows), [rows]);
    // The same rows read from the cache at call time: what the save queue is fed (second review S1).
    const conn = useStdbConnection();
    const readStored = useCallback(() => {
        const table = conn?.db.viewMyRoster;
        return table ? gameAccountsFromRows([...table.iter()]) : [];
    }, [conn]);
    const queue = getRosterEditQueue();
    const editing = useRosterEditing(
        queue,
        stored,
        frame.rosterState === 'ready' && frame.rosterFresh,
        readStored,
    );
    const lobbies = useMyLobbies();
    const current = noticeLobbyOf(lobbies);
    const lobby = useMemo(
        () => (current ? { id: current.id, code: current.joinCode } : undefined),
        [current],
    );

    // The leave guard: an open changed name saves, and unsent character edits are sent, before an in-app navigation
    // (each waits at most LEAVE_SAVE_WAIT_MS, 3 s). Leaving by other means (sign-out) still sends them on unmount.
    const renameFlush = useRef<InlineEditFlush | null>(null);
    const rosterFlush = useRef<InlineEditFlush | null>(null);
    rosterFlush.current = async () => {
        // An account stopped by a server failure gets one attempt too (second review low 5).
        queue.leave();
        await queue.flushAndWait();
        return true;
    };
    useSaveBeforeLeaving([renameFlush, rosterFlush]);
    // Leaving: what is unsent goes, and a refusal's sentence is not shown again on return (review low 3).
    useEffect(
        () => () => {
            queue.leave();
            queue.dismissRefusal();
        },
        [queue],
    );

    const create = useReducerCall((r, uid: string, displayLabel: string) => {
        if (!r.createHsrAccount) throw new NotConnectedError();
        return r.createHsrAccount({ uid, displayLabel });
    });
    const update = useReducerCall((r, account: GameAccount, displayLabel: string) => {
        if (!r.updateHsrAccount) throw new NotConnectedError();
        return r.updateHsrAccount({
            hsrAccountId: account.id,
            displayLabel,
            // Kept but not offered (A226 R5): sent back as stored.
            isRosterPublic: account.isRosterPublic,
            isRatingPublic: account.isRatingPublic,
        });
    });
    const setActive = useReducerCall((r, account: GameAccount) => {
        if (!r.setActiveHsrAccount) throw new NotConnectedError();
        return r.setActiveHsrAccount({ hsrAccountId: account.id });
    });
    const remove = useReducerCall((r, account: GameAccount) => {
        if (!r.deleteHsrAccount) throw new NotConnectedError();
        return r.deleteHsrAccount({ hsrAccountId: account.id });
    });
    const copy = useReducerCall((r, source: GameAccount, target: GameAccount) => {
        if (!r.migrateRoster) throw new NotConnectedError();
        return r.migrateRoster({
            sourceAccountId: source.id,
            targetAccountId: target.id,
            mode: 'copy',
        });
    });

    const actions = useMemo<RosterActions>(() => {
        const run = async (call: () => Promise<void>): Promise<string | null> => {
            try {
                await call();
                return null;
            } catch (error) {
                return reducerErrorText(error, TEXT.callTexts);
            }
        };
        return {
            create: (uid, name) => run(() => create(uid, name)),
            rename: (account, name) => run(() => update(account, name)),
            setActive: (account) => run(() => setActive(account)),
            remove: (account) => run(() => remove(account)),
            // Both accounts' unsent edits go first, so the copy works on what the person sees; when they cannot be
            // sent now (no connection, too quick, a server failure), nothing is copied and the dialog says so (fix S3).
            copy: async (source, target) => {
                const sent = await queue.flushAndWait([source.id, target.id], COPY_WAIT_MS);
                if (!sent) return TEXT.copyUnsaved;
                return run(() => copy(source, target));
            },
        };
    }, [create, update, setActive, remove, copy, queue]);

    const state: RosterPanelState = isGuest
        ? 'guest'
        : profile === undefined
          ? 'loading'
          : frame.rosterState;
    const variants = rosterVariants();

    return (
        <ProfileSubview kind="roster">
            <RosterAccountsPanel
                state={state}
                accounts={editing.accounts}
                ratingConfig={frame.ratingConfig}
                lobby={lobby}
                actions={actions}
                variants={variants}
                onLinkDiscord={(trigger) => openSignInDialog(trigger)}
                renameFlushRef={renameFlush}
                pendingIds={editing.pendingIds}
                onSwitchAccount={(from) => {
                    editing.flush(from.id);
                    editing.dismissRefusal(from.id);
                }}
                grid={(account) => (
                    <LiveGrid
                        account={account}
                        status={editing.statusOf(account.id)}
                        now={queue.now}
                        onChange={editing.set}
                        onChangeMany={editing.setMany}
                        restoreLevelOf={editing.restoreLevelOf}
                        onRetrySave={editing.retry}
                        variants={variants}
                    />
                )}
            />
        </ProfileSubview>
    );
}

/** The grid with the reference set's characters (started here: the first grid of the session starts it). */
function LiveGrid({
    account,
    status,
    now,
    onChange,
    onChangeMany,
    restoreLevelOf,
    onRetrySave,
    variants,
}: {
    account: GameAccount;
    status: RosterSaveStatus;
    now: () => number;
    onChange: (accountId: number, name: string, want: Want) => void;
    onChangeMany: (accountId: number, changes: readonly (readonly [string, Want])[]) => void;
    restoreLevelOf: (accountId: number, name: string) => number;
    onRetrySave: (accountId: number) => void;
    variants: RosterVariants;
}) {
    const ref = useReferenceSet();
    const archetypesOf = useMemo(
        () => archetypeNamesByCharacter(ref.archetypes, ref.characterArchetypes),
        [ref.archetypes, ref.characterArchetypes],
    );
    const characters = useMemo(
        () => gridCharacters(ref.characters, archetypesOf),
        [ref.characters, archetypesOf],
    );
    const archetypeNames = useMemo(() => archetypeOptions(ref.archetypes), [ref.archetypes]);
    return (
        <RosterCharacterGrid
            account={account}
            characters={characters}
            dataState={ref.error ? 'failed' : ref.ready ? 'ready' : 'loading'}
            archetypeNames={archetypeNames}
            archetypesReady={ref.ready}
            status={status}
            now={now}
            onChange={onChange}
            onChangeMany={onChangeMany}
            restoreLevelOf={restoreLevelOf}
            onRetrySave={onRetrySave}
            onRetry={retryReferenceSet}
            variants={variants}
        />
    );
}
