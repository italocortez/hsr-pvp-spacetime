import type { AccountRatingConfig } from '@bindings/types';
import { createContext, useContext } from 'react';

/*
 * What the profile's frame (the layout) has already read for its routes' views (S14.5a): the active season's id, so
 * the home's stats use the same season without a second subscription to `season`. `seasonReady` says the id is known
 * (0 before that is not a season); `seasonFailed` says the season could not be read (S14.5a-fix, review S4).
 *
 * S14.5b2: the roster view reads the frame's `view_my_roster` rows from the cache (one subscription per table per
 * route): `rosterState` says whether they have arrived or the subscription failed, and `ratingConfig` is the frame's
 * `account_rating_config` row (the rating explanation's weights).
 */
export type ProfileFrame = {
    seasonId: number;
    seasonReady: boolean;
    seasonFailed: boolean;
    rosterState: 'loading' | 'ready' | 'failed';
    /** S14.5b3 fix S4: the roster rows have answered since the connection was last open (the save queue reads them
     * only then: after a reconnect the old rows stay until the replay lands). */
    rosterFresh: boolean;
    ratingConfig: AccountRatingConfig | undefined;
};

export const ProfileFrameContext = createContext<ProfileFrame>({
    seasonId: 0,
    seasonReady: false,
    seasonFailed: false,
    rosterState: 'loading',
    rosterFresh: false,
    ratingConfig: undefined,
});

export function useProfileFrameContext(): ProfileFrame {
    return useContext(ProfileFrameContext);
}
