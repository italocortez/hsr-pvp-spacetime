import type { ReactNode } from 'react';
import { IpcActionButton } from '@/components/IpcButton/IpcButton';
import { SplashLayout } from '@/components/SplashLayout/SplashLayout';

const IMAGE = { src: '/standby.webp', width: 1920, height: 1080 };

type Props = {
    /** Optional: the maintenance and out-of-date screens have none (user ruling 2026-11-27). */
    eyebrow?: string;
    title: ReactNode;
    lede: ReactNode;
    onRetry: () => void;
    /** The action's label: "Retry" unless the screen says otherwise (UPG1: "Reload" when the tab is out of date). */
    actionLabel?: string;
};

/**
 * The connection screens (offline, maintenance, out of date): `SplashLayout` with the standby art,
 * like `ErrorSplash`, but with one action (Retry) in place of the link back to base. No CSS of its own.
 */
export function ConnectionSplash({ eyebrow, title, lede, onRetry, actionLabel = 'Retry' }: Props) {
    return (
        <SplashLayout
            image={IMAGE}
            eyebrow={eyebrow}
            title={title}
            lede={lede}
            action={<IpcActionButton onClick={onRetry}>{actionLabel}</IpcActionButton>}
        />
    );
}
