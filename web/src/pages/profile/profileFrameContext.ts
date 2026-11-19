import { createContext, useContext } from 'react';

/*
 * What the profile's frame (the layout) has already read for its routes' views (S14.5a): the active season's id, so
 * the home's stats use the same season without a second subscription to `season`.
 */
export type ProfileFrame = { seasonId: number };

export const ProfileFrameContext = createContext<ProfileFrame>({ seasonId: 0 });

export function useProfileFrameContext(): ProfileFrame {
    return useContext(ProfileFrameContext);
}
