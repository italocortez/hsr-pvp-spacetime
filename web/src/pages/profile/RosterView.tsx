import type { MyRosterAccountRow } from '@bindings/types';
import { useMemo, useRef } from 'react';
import { useAuth } from '@/auth/authStore';
import type { InlineEditFlush } from '@/components/InlineEditField/InlineEditField';
import { useSaveBeforeLeaving } from '@/components/InlineEditField/useSaveBeforeLeaving';
import { type GameAccount, gameAccountsFromRows } from '@/lib/gameAccounts';
import { reducerErrorText } from '@/lib/reducerError';
import { openSignInDialog } from '@/pages/sign-in/signInDialogState';
import { useMyLobbies } from '@/stdb/myLobbies';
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
import { ROSTER_TEXT as TEXT } from './rosterText';
import { rosterVariants } from './rosterVariants';
import { useMyProfile } from './useProfileData';

/*
 * `/profile/roster` (S14.5b2): the sub-view's bar and the game accounts panel. No subscription of its own (the step's
 * egress rule): the rows are the frame's `view_my_roster` and `account_rating_config` (read from the cache, with the
 * frame's readiness from `ProfileFrameContext`), and the lobby notice reads Layer 0's `view_my_lobbies` (the lobby the
 * person is in now, `noticeLobbyOf`: not a finished one, not one they left). The character
 * grid (S14.5b3) will start the reference set here.
 *
 * Each action is one reducer call (`RosterReducersLike`): create, rename (the privacy flags sent back unchanged,
 * A226 R5), set active, delete, copy (`mode: 'copy'` only, A231 item 15). A failure becomes the module's refusal or one
 * of the profile's connection sentences (`reducerErrorText`), shown where the action was made.
 */

export function RosterView() {
    const auth = useAuth();
    const profile = useMyProfile();
    const frame = useProfileFrameContext();
    const isGuest = profile?.isGuest ?? auth.user?.isGuest ?? false;

    const rows = useRows<MyRosterAccountRow>((c) => c.db.viewMyRoster, frame.rosterState);
    const accounts = useMemo(() => gameAccountsFromRows(rows), [rows]);
    const lobbies = useMyLobbies();
    const current = noticeLobbyOf(lobbies);
    const lobby = useMemo(
        () => (current ? { id: current.id, code: current.joinCode } : undefined),
        [current],
    );

    // The pencil field's leave guard (A): an open changed name saves before an in-app navigation.
    const renameFlush = useRef<InlineEditFlush | null>(null);
    useSaveBeforeLeaving([renameFlush]);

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
            copy: (source, target) => run(() => copy(source, target)),
        };
    }, [create, update, setActive, remove, copy]);

    const state: RosterPanelState = isGuest
        ? 'guest'
        : profile === undefined
          ? 'loading'
          : frame.rosterState;

    return (
        <ProfileSubview kind="roster">
            <RosterAccountsPanel
                state={state}
                accounts={accounts}
                ratingConfig={frame.ratingConfig}
                lobby={lobby}
                actions={actions}
                variants={rosterVariants()}
                onLinkDiscord={(trigger) => openSignInDialog(trigger)}
                renameFlushRef={renameFlush}
            />
        </ProfileSubview>
    );
}
