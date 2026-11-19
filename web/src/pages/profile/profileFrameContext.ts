import { createContext, useContext } from 'react';

/*
 * What the profile's frame (the layout) has already read for its routes' views (S14.5a): the active season's id, so
 * the home's stats use the same season without a second subscription to `season`. `seasonReady` says the id is known
 * (0 before that is not a season); `seasonFailed` says the season could not be read (S14.5a-fix, review S4).
 */
export type ProfileFrame = { seasonId: number; seasonReady: boolean; seasonFailed: boolean };

export const ProfileFrameContext = createContext<ProfileFrame>({
    seasonId: 0,
    seasonReady: false,
    seasonFailed: false,
});

export function useProfileFrameContext(): ProfileFrame {
    return useContext(ProfileFrameContext);
}
