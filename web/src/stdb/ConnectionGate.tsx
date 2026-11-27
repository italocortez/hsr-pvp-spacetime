import type { ReactNode } from 'react';
import { MaintenancePage } from '@/pages/connection/MaintenancePage';
import { OfflinePage } from '@/pages/connection/OfflinePage';
import { OutdatedPage } from '@/pages/connection/OutdatedPage';
import { retryConnection, useConnectionStatus } from './connectionStatus';

/**
 * The root layout body: the routes, or a full-page splash once the connection has failed.
 * `connecting` and `reconnecting` block nothing (guarded routes wait on the auth store).
 */
export function ConnectionGate({ children }: { children?: ReactNode }) {
    const status = useConnectionStatus();
    if (status.state !== 'failed') return children;
    if (status.kind === 'maintenance') return <MaintenancePage onRetry={retryConnection} />;
    if (status.kind === 'outdated') return <OutdatedPage onRetry={retryConnection} />;
    return <OfflinePage onRetry={retryConnection} />;
}
