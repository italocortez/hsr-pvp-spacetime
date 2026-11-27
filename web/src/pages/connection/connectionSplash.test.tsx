import {
    createMemoryHistory,
    createRootRoute,
    createRouter,
    RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectionGate } from '@/stdb/ConnectionGate';
import {
    INVALID_SERVER_MESSAGE,
    pageReload,
    resetConnectionStatus,
    setConnectionStatus,
} from '@/stdb/connectionStatus';
import { MaintenancePage } from './MaintenancePage';
import { OfflinePage } from './OfflinePage';
import { OutdatedPage } from './OutdatedPage';

/*
 * The two connection splashes (M6 brief item 8). Each renders the brand link, so it is mounted as
 * the only route of a throwaway router.
 */
function renderPage(page: ReactNode) {
    const router = createRouter({
        routeTree: createRootRoute({ component: () => page }),
        history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    return render(<RouterProvider router={router} />);
}

/** `eyebrow` null: the screen has no line above the heading (user ruling 2026-11-27). */
async function expectSplash(
    headline: string,
    eyebrow: string | null,
    chip: string,
    onRetry: () => void,
) {
    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent(headline);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    if (eyebrow === null) expect(heading.previousElementSibling).toBeNull();
    else expect(screen.getByText(eyebrow)).toBeInTheDocument();
    // No top-right chip (user ruling, SUS2 fix pass): the old label is gone.
    expect(screen.queryByText(chip)).toBeNull();
    // One action: Retry (no "Return to Base" link).
    expect(screen.queryByRole('link', { name: 'Return to Base' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
}

describe('connection splashes', () => {
    it('offline: one main, one h1 "Connection lost.", no eyebrow, the lede, and Retry', async () => {
        const onRetry = vi.fn();
        renderPage(<OfflinePage onRetry={onRetry} />);
        await expectSplash('Connection lost.', null, 'SYS://OFFLINE', onRetry);
        // The old eyebrow is gone (user ruling 2026-11-27).
        expect(screen.queryByText('Error // Offline')).toBeNull();
        expect(
            screen.getByText(
                'The link to the IPC servers is down. Check your connection and try again.',
            ),
        ).toBeInTheDocument();
        expect(document.title).toBe('Connection lost — IPC Battlegrounds');
    });

    it('maintenance: one main, one h1 "Under maintenance.", no eyebrow, the module text, and Retry', async () => {
        const onRetry = vi.fn();
        renderPage(<MaintenancePage onRetry={onRetry} />);
        await expectSplash('Under maintenance.', null, 'SYS://MAINTENANCE', onRetry);
        // The old eyebrow is gone (user ruling 2026-11-27).
        expect(screen.queryByText('Status // Maintenance')).toBeNull();
        expect(
            screen.getByText('The site is in maintenance. Please try again later.'),
        ).toBeInTheDocument();
        expect(document.title).toBe('Under maintenance — IPC Battlegrounds');
    });
});

/*
 * UPG1 (user ruling 2026-11-27): a tab that gets "Invalid server message" from the SDK shows its
 * own text on the same splash, and the action is labelled Reload.
 */
describe('the out-of-date splash', () => {
    afterEach(() => {
        resetConnectionStatus();
        vi.restoreAllMocks();
    });

    it('one main, one h1, no eyebrow, the ruled text, and a Reload action', async () => {
        const onRetry = vi.fn();
        renderPage(<OutdatedPage onRetry={onRetry} />);
        const heading = await screen.findByRole('heading', { level: 1 });
        expect(heading).toHaveTextContent('A new version is available');
        expect(screen.getAllByRole('main')).toHaveLength(1);
        // Nothing above the heading: the old eyebrow is gone (user ruling 2026-11-27).
        expect(heading.previousElementSibling).toBeNull();
        expect(screen.queryByText('Status // Update')).toBeNull();
        expect(
            screen.getByText('This tab is out of date. Reload to continue.'),
        ).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
        await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
        expect(onRetry).toHaveBeenCalledTimes(1);
        expect(document.title).toBe('A new version is available — IPC Battlegrounds');
    });

    it('the root gate shows it for kind outdated, and its action reloads the page', async () => {
        const reload = vi.spyOn(pageReload, 'run').mockImplementation(() => {});
        setConnectionStatus({
            state: 'failed',
            kind: 'outdated',
            reason: INVALID_SERVER_MESSAGE,
            recovery: 'reload',
        });
        renderPage(
            <ConnectionGate>
                <p>routes</p>
            </ConnectionGate>,
        );
        expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
            'A new version is available',
        );
        expect(screen.queryByText('routes')).toBeNull();
        await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
        expect(reload).toHaveBeenCalledTimes(1);
    });
});
