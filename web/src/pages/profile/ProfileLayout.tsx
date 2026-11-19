import type { HsrCharacter } from '@bindings/types';
import { Outlet } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/auth/authStore';
import { CharacterPickerDialog } from '@/components/CharacterPickerDialog/CharacterPickerDialog';
import { reducerErrorText } from '@/lib/reducerError';
import { NotConnectedError, useReducerCall } from '@/stdb/useReducerCall';
import hidden from '@/styles/visuallyHidden.module.css';
import { ProfileHeader } from './ProfileHeader';
import styles from './ProfileLayout.module.css';
import { ProfileRail } from './ProfileRail';
import { ProfileFrameContext } from './profileFrameContext';
import { PROFILE_TEXT as TEXT } from './profileText';
import { useMyProfile, useProfileFrame } from './useProfileData';

/*
 * The profile's frame (S14.5a), the layout of every `/profile` route: the header band, then the dashboard grid of the
 * rail and the main column, where the route's view renders (`Outlet`: the home, or a sub-view). In one column the rail
 * comes first on every view, without its portrait card (A231 item 6). The avatar picker
 * lives here (the header's avatar button opens it). Owner-only: the page always shows the viewer's own profile
 * (A226 R5, no public profiles). Guests count as signed in (the `_authed` guard), so a guest sees it too.
 */

export function ProfileLayout() {
    const auth = useAuth();
    const profile = useMyProfile();
    const frame = useProfileFrame(profile);
    const frameValue = useMemo(
        () => ({
            seasonId: frame.seasonId,
            seasonReady: frame.seasonReady,
            seasonFailed: frame.seasonFailed,
            rosterState: frame.accountState,
            rosterFresh: frame.accountFresh,
            ratingConfig: frame.ratingConfig,
            mmr: frame.mmr,
            mmrState: frame.mmrState,
        }),
        [
            frame.seasonId,
            frame.seasonReady,
            frame.seasonFailed,
            frame.accountState,
            frame.accountFresh,
            frame.ratingConfig,
            frame.mmr,
            frame.mmrState,
        ],
    );

    const [pickerOpen, setPickerOpen] = useState(false);
    const [picking, setPicking] = useState(false);
    const [pickError, setPickError] = useState<string | null>(null);
    const [announce, setAnnounce] = useState('');
    const trigger = useRef<HTMLButtonElement | null>(null);
    const alive = useRef(true);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);

    const updateAvatar = useReducerCall((r, characterName: string) => {
        if (!r.updateAvatar) throw new NotConnectedError();
        return r.updateAvatar({ characterName });
    });

    const pick = async (character: HsrCharacter) => {
        if (picking) return;
        setPicking(true);
        setPickError(null);
        try {
            await updateAvatar(character.name);
        } catch (error) {
            if (!alive.current) return;
            setPicking(false);
            setPickError(
                reducerErrorText(error, { notConnected: TEXT.notConnected, failed: TEXT.failed }),
            );
            return;
        }
        if (!alive.current) return;
        setPicking(false);
        setPickerOpen(false);
        setAnnounce(TEXT.avatarSaved(character.displayName));
        trigger.current?.focus();
    };

    return (
        <div className={styles.page}>
            <ProfileHeader
                profile={profile}
                fallbackName={auth.user?.displayName}
                avatar={frame.avatarCharacter}
                onOpenPicker={(button) => {
                    trigger.current = button;
                    setPickError(null);
                    setAnnounce('');
                    setPickerOpen(true);
                }}
            />
            <div className={styles.dash}>
                <div className={styles.rail}>
                    <ProfileRail
                        avatar={frame.avatarCharacter}
                        avatarLoading={frame.avatarLoading}
                        mmr={frame.mmr}
                        mmrState={frame.mmrState}
                        isGuest={profile?.isGuest ?? auth.user?.isGuest ?? false}
                        account={frame.account}
                        accountState={frame.accountState}
                        ratingConfig={frame.ratingConfig}
                    />
                </div>
                <div className={styles.main}>
                    <ProfileFrameContext.Provider value={frameValue}>
                        <Outlet />
                    </ProfileFrameContext.Provider>
                </div>
            </div>
            <CharacterPickerDialog
                open={pickerOpen}
                onClose={() => {
                    if (picking) return;
                    setPickerOpen(false);
                }}
                onPick={(c) => void pick(c)}
                current={profile?.avatarCharacterName}
                busy={picking}
                error={pickError}
                title={
                    <>
                        {TEXT.pickerTitleLead} <em>{TEXT.pickerTitleWord}</em>
                    </>
                }
                texts={{
                    close: TEXT.pickerClose,
                    search: TEXT.pickerSearch,
                    searchPlaceholder: TEXT.pickerPlaceholder,
                    loading: TEXT.pickerLoading,
                    failed: TEXT.pickerFailed,
                    retry: TEXT.pickerRetry,
                    empty: TEXT.pickerEmpty,
                    current: TEXT.pickerCurrent,
                }}
            />
            <p className={hidden.visuallyHidden} role="status">
                {announce}
            </p>
        </div>
    );
}
