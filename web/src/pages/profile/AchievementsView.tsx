import { useCallback } from 'react';
import { reducerErrorText } from '@/lib/reducerError';
import { openSignInDialog } from '@/pages/sign-in/signInDialogState';
import { NotConnectedError, useReducerCall } from '@/stdb/useReducerCall';
import { AchievementsPanel } from './AchievementsPanel';
import { ProfileSubview } from './ProfileSubview';
import { PROFILE_TEXT as TEXT } from './profileText';
import { useAchievementsData } from './useAchievementsData';

/*
 * `/profile/achievements` (S14.5e): the sub-view's bar and the achievements list on the live rows. Equip and unequip go
 * through `set_displayed_achievement` (own title only: no `targetUserId`); the module's refusals ("Guests cannot set
 * displayed achievements.", "User has not earned this achievement.", "Achievement #n not found.") show in the list's
 * status line. The worn title comes back through the profile row (Layer 0), which the home's title card reads too.
 */

export function AchievementsView() {
    const data = useAchievementsData();
    const setTitle = useReducerCall((r, achievementId: number | undefined) => {
        if (!r.setDisplayedAchievement) throw new NotConnectedError();
        return r.setDisplayedAchievement({ targetUserId: undefined, achievementId });
    });
    const errorText = useCallback(
        (error: unknown) =>
            reducerErrorText(error, { notConnected: TEXT.notConnected, failed: TEXT.failed }),
        [],
    );
    return (
        <ProfileSubview kind="achievements">
            <AchievementsPanel
                state={data.state}
                items={data.items}
                equippedId={data.equippedId}
                canEquip={!data.isGuest}
                onEquip={setTitle}
                errorText={errorText}
                onLinkDiscord={openSignInDialog}
            />
        </ProfileSubview>
    );
}
