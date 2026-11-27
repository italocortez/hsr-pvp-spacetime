import { ConnectionSplash } from '@/components/ConnectionSplash/ConnectionSplash';
import { useDocumentTitle } from '@/lib/useDocumentTitle';

/**
 * UPG1: this tab's code cannot read what the module now sends (the SDK ended the connection with
 * "Invalid server message"), so only a reload helps. Shown in place of every route; the action
 * reloads the page (`recovery: 'reload'`). Wording: user ruling 2026-11-27.
 */
export function OutdatedPage({ onRetry }: { onRetry: () => void }) {
    useDocumentTitle('A new version is available — IPC Battlegrounds');

    return (
        <ConnectionSplash
            eyebrow="Status // Update"
            title={
                <>
                    A new version is <em>available</em>
                </>
            }
            lede="This tab is out of date. Reload to continue."
            onRetry={onRetry}
            actionLabel="Reload"
        />
    );
}
