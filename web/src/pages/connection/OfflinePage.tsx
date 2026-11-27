import { ConnectionSplash } from '@/components/ConnectionSplash/ConnectionSplash';
import { useDocumentTitle } from '@/lib/useDocumentTitle';

/**
 * The connection failed and the SDK is not retrying it (shown in place of every route). No eyebrow
 * (user ruling 2026-11-27; before: `Error // Offline`).
 */
export function OfflinePage({ onRetry }: { onRetry: () => void }) {
    useDocumentTitle('Connection lost — IPC Battlegrounds');

    return (
        <ConnectionSplash
            title={
                <>
                    Connection <em>lost.</em>
                </>
            }
            lede="The link to the IPC servers is down. Check your connection and try again."
            onRetry={onRetry}
        />
    );
}
