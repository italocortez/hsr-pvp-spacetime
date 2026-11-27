import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import {
    type ComponentType,
    type KeyboardEvent,
    type MouseEvent,
    type ReactNode,
    useEffect,
    useId,
    useRef,
    useState,
} from 'react';
import type { AuthSnapshot } from '@/auth/authStore';
import { loginSearchFor } from '@/auth/loginSearch';
import { signOut } from '@/auth/signOut';
import { AvatarImage } from '@/components/AvatarImage/AvatarImage';
import type { GuestSignOutDialogProps } from '@/components/GuestSignOutDialog/GuestSignOutDialog';
import { GUEST_SIGN_OUT_TEXT } from '@/components/GuestSignOutDialog/guestSignOutText';
import {
    openSignInDialog,
    preloadSignInDialog,
    preloadSignInDialogWhenIdle,
} from '@/pages/sign-in/signInDialogState';
import { useAvatarCharacter } from '@/stdb/avatarCharacter';
import {
    type ConnectionStatus,
    connectionStatusStore,
    retryConnection,
    useConnectionStatus,
} from '@/stdb/connectionStatus';
import {
    currentLobbyOf,
    getMyLobbies,
    type MyLobbiesState,
    useMyLobbiesState,
} from '@/stdb/myLobbies';
import styles from './AccountArea.module.css';

export { initialOf } from '@/components/AvatarImage/AvatarImage';

/** The menu's actions, an object so tests can spy on them. `signOut` is SDK-free (entry chunk). */
export const accountActions = {
    signOut: (): void => signOut(),
};

// --- the guest's sign-out warning: its own chunk (the shared Dialog stays out of the entry chunk) ------------------

type GuestDialogType = ComponentType<GuestSignOutDialogProps>;
let guestDialog: GuestDialogType | undefined;
let guestDialogLoading: Promise<GuestDialogType> | undefined;

/** Loads the guest sign-out dialog's chunk once; a failed load can be retried by the next call. */
export function loadGuestSignOutDialog(): Promise<GuestDialogType> {
    if (guestDialog) return Promise.resolve(guestDialog);
    guestDialogLoading ??= import('@/components/GuestSignOutDialog/GuestSignOutDialog').then(
        (m) => {
            guestDialog = m.GuestSignOutDialog;
            return guestDialog;
        },
        (error: unknown) => {
            guestDialogLoading = undefined;
            throw error;
        },
    );
    return guestDialogLoading;
}

/**
 * What holds a guest's sign-out (A233 item 1; fix pass, review M2, the orchestrator's choice on question 1): the lobby
 * the guest is in now (`currentLobbyOf`: not finished, not left; a lobby the guest left, `isAway`, does not hold it),
 * or `checking` while that is not known, so the rule fails closed: the lobbies view has not answered on the current
 * connection, or the connection is not open (connecting, reconnecting with the last rows, failed). A lobby in the last
 * rows still shows as the lobby. Read from the stores at the moment (`hold`), or from the hooks' values in a render.
 */
export type GuestHold =
    | { kind: 'free' }
    | { kind: 'checking' }
    | { kind: 'lobby'; id: number; code: string };

export function guestHoldOf(lobbies: MyLobbiesState, status: ConnectionStatus): GuestHold {
    const row = currentLobbyOf(lobbies.rows);
    if (row) return { kind: 'lobby', id: row.id, code: row.joinCode };
    if (!lobbies.ready || status.state !== 'connected') return { kind: 'checking' };
    return { kind: 'free' };
}

/** The hold now, read from the stores (a handler that runs after the render it was made in). */
function holdNow(): GuestHold {
    return guestHoldOf(getMyLobbies(), connectionStatusStore.getSnapshot().status);
}

/**
 * A plain click on "Sign in" opens the sign-in dialog over the page (S14.4b, A221 R1) instead of following the link.
 * A modified or middle click still opens the full-screen panel (`/?login=1&next=…`) in a new tab or window, and a
 * plain click goes there too if the dialog's chunk cannot be loaded (`SignInDialogHost`).
 */
function openDialogInstead(event: MouseEvent<HTMLAnchorElement>): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
    event.preventDefault();
    openSignInDialog(event.currentTarget);
}

/**
 * The bar's account area (S14.1), one fixed-size slot in every auth state so nothing moves when
 * the profile arrives: a neutral placeholder while auth is not ready; "Sign in" for a visitor (a
 * link to `/?login=1&next=<this page>` whose plain click opens the sign-in dialog, S14.4b); for a
 * member or a guest (S14.5a2, A231 item 8: a guest is signed in) the account chip (the mockups'
 * `.accountChip`: the avatar character's picture over the initial, A231 item 9) opening a menu
 * with Profile and Sign out; a guest's chip carries a "Guest" mark and its menu adds Link Discord,
 * and a guest's Sign out asks first (`GuestSignOutDialog`).
 *
 * S14.5w (A233 items 1 and 3): in the phone form (at and below the bar's menu switch point,
 * `--nav-menu`) the chip is the avatar picture alone, the name and the "Guest" mark kept as the
 * button's name only (CSS); the menu is unchanged. A guest in a lobby (Layer 0's `view_my_lobbies`,
 * `currentLobbyOf`, the roster's pick) cannot sign out: the warning says to leave the lobby first,
 * with "Go to lobby" and "Link Discord" and no "Sign out". While that is not known (fix pass M2:
 * the view has not answered, or the connection is not open) the warning says the lobby state is
 * being checked, with "Try again" and "Cancel" and no "Sign out" (`guestHoldOf`). A member's Sign
 * out is unchanged.
 */
export function AccountArea({ auth }: { auth: AuthSnapshot }) {
    const href = useRouterState({ select: (s) => s.location.href });
    const user = auth.user;
    const member = user && !user.isGuest ? user : undefined;
    // A visitor's "Sign in" or a guest's "Link Discord" can open the sign-in dialog.
    const mayOpenSignIn = auth.ready && !member;

    // Load the dialog's chunk once the browser is idle, so the first click finds it in.
    useEffect(() => (mayOpenSignIn ? preloadSignInDialogWhenIdle() : undefined), [mayOpenSignIn]);

    let content: ReactNode;
    if (!auth.ready) {
        content = <span className={styles.placeholder} aria-hidden="true" data-account="pending" />;
    } else if (user) {
        content = (
            <AccountMenu name={user.displayName?.trim() || 'Account'} isGuest={user.isGuest} />
        );
    } else {
        content = (
            <Link
                className={styles.signIn}
                to="/"
                search={loginSearchFor(href)}
                // The dialog replaces the panel here: no route preload on hover, the dialog's chunk instead.
                preload={false}
                aria-haspopup="dialog"
                onClick={openDialogInstead}
                onPointerEnter={preloadSignInDialog}
                onFocus={preloadSignInDialog}
            >
                Sign in
            </Link>
        );
    }
    return (
        <div className={styles.slot} data-account-slot="">
            {content}
        </div>
    );
}

/**
 * A menu button (web-guidance `menu`: one Tab stop on the trigger; arrow keys, Home and End
 * inside; Escape closes and returns focus to the trigger; Tab leaves and closes; a keyboard open
 * focuses the first item, a pointer open leaves focus on the trigger). Built on React state and
 * explicit `menu` / `menuitem` roles (the guide's fallback for browsers without focusgroup), not
 * the Popover API: the menu is positioned absolutely under the chip, so it needs no anchor
 * positioning (which the guide lists as missing in Chromium and Firefox) and no script placement.
 */
function AccountMenu({ name, isGuest }: { name: string; isGuest: boolean }) {
    const avatar = useAvatarCharacter();
    const navigate = useNavigate();
    // A233 item 1: the lobby a guest is in now holds their sign-out, and so does not knowing yet (fix pass M2); members
    // are not asked.
    const hold = guestHoldOf(useMyLobbiesState(), useConnectionStatus());
    const guestHold: GuestHold = isGuest ? hold : { kind: 'free' };
    const guestLobby = guestHold.kind === 'lobby' ? guestHold : undefined;
    const [open, setOpen] = useState(false);
    const [Warning, setWarning] = useState<GuestDialogType | null>(() => guestDialog ?? null);
    const [warnOpen, setWarnOpen] = useState(false);
    const enterOnOpen = useRef(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const baseId = useId();
    const triggerId = `${baseId}-trigger`;
    const menuId = `${baseId}-menu`;

    // A navigation (the Profile item, a bar link, the back button) closes the menu.
    const href = useRouterState({ select: (s) => s.location.href });
    const lastHref = useRef(href);
    useEffect(() => {
        if (lastHref.current === href) return;
        lastHref.current = href;
        setOpen(false);
    }, [href]);

    const items = () =>
        Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

    // A keyboard open enters the menu once it is shown.
    useEffect(() => {
        if (!open || !enterOnOpen.current) return;
        enterOnOpen.current = false;
        menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    }, [open]);

    // Focus or a press outside the menu and its trigger closes it (no trap).
    useEffect(() => {
        if (!open) return;
        const outside = (event: Event) => {
            if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('pointerdown', outside);
        document.addEventListener('focusin', outside);
        return () => {
            document.removeEventListener('pointerdown', outside);
            document.removeEventListener('focusin', outside);
        };
    }, [open]);

    const closeToTrigger = () => {
        setOpen(false);
        triggerRef.current?.focus();
    };

    const onTriggerClick = (event: MouseEvent<HTMLButtonElement>) => {
        if (open) {
            setOpen(false);
            return;
        }
        // `detail` is 0 for a click made with Enter or Space.
        enterOnOpen.current = event.detail === 0;
        setOpen(true);
        if (isGuest) void loadGuestSignOutDialog().catch(() => {});
    };

    const linkDiscord = () => {
        setOpen(false);
        openSignInDialog(triggerRef.current);
    };

    const signOutNow = () => {
        setOpen(false);
        accountActions.signOut();
    };

    // A guest's Sign out asks first: the account cannot be reached again once its token is gone.
    const askGuest = () => {
        setOpen(false);
        loadGuestSignOutDialog().then(
            (Dialog) => {
                setWarning(() => Dialog);
                setWarnOpen(true);
            },
            () => {
                // The dialog's chunk did not load: the browser's own confirmation, so the warning is never skipped;
                // in a lobby, or while that is not known, only the browser's notice (no sign-out to confirm).
                const now = holdNow();
                if (now.kind === 'lobby') {
                    window.alert(
                        `${GUEST_SIGN_OUT_TEXT.inLobbyTitle}\n\n${GUEST_SIGN_OUT_TEXT.inLobbyBody(now.code)}`,
                    );
                    return;
                }
                if (now.kind === 'checking') {
                    window.alert(
                        `${GUEST_SIGN_OUT_TEXT.checkingTitle}\n\n${GUEST_SIGN_OUT_TEXT.checkingBody}`,
                    );
                    return;
                }
                if (!window.confirm(`${GUEST_SIGN_OUT_TEXT.title}\n\n${GUEST_SIGN_OUT_TEXT.body}`))
                    return;
                // The answer may have changed while the browser's dialog was up.
                if (holdNow().kind === 'free') accountActions.signOut();
            },
        );
    };

    const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key !== 'ArrowDown') return;
        event.preventDefault();
        if (open) items()[0]?.focus();
        else {
            enterOnOpen.current = true;
            setOpen(true);
        }
    };

    const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const list = items();
        const current = list.indexOf(document.activeElement as HTMLElement);
        let next: number | undefined;
        if (event.key === 'ArrowDown') next = (current + 1) % list.length;
        else if (event.key === 'ArrowUp') next = (current - 1 + list.length) % list.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = list.length - 1;
        else if (event.key === ' ' && event.target instanceof HTMLAnchorElement) {
            // Space activates a command like Enter (menu guide); a link has no Space action.
            event.preventDefault();
            event.target.click();
            return;
        } else if (event.key === 'Tab') {
            setOpen(false);
            return;
        }
        if (next === undefined) return;
        event.preventDefault();
        list[next]?.focus();
    };

    // Escape closes the open menu wherever focus is in the account area (the trigger after a
    // pointer open, or an item) and returns focus to the trigger.
    const onWrapKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'Escape' || !open) return;
        event.preventDefault();
        event.stopPropagation();
        closeToTrigger();
    };

    return (
        // biome-ignore lint/a11y/noStaticElementInteractions: a key listener for the menu's own controls
        <div className={styles.menuWrap} ref={wrapRef} onKeyDown={onWrapKeyDown}>
            <button
                ref={triggerRef}
                id={triggerId}
                type="button"
                className={styles.chip}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={menuId}
                data-guest={isGuest ? '' : undefined}
                onClick={onTriggerClick}
                onKeyDown={onTriggerKeyDown}
            >
                <span className={styles.chipInner}>
                    <AvatarImage
                        name={name}
                        imageUrl={avatar.character?.imageUrl}
                        size={32}
                        className={styles.avatar}
                    />
                    <span className={styles.chipName}>{name}</span>
                    {/* The space keeps the button's name two words ("Kafka Guest"). */}
                    {isGuest && ' '}
                    {isGuest && <span className={styles.guestMark}>Guest</span>}
                </span>
            </button>
            <div
                ref={menuRef}
                id={menuId}
                role="menu"
                aria-labelledby={triggerId}
                className={styles.menu}
                hidden={!open}
                onKeyDown={onMenuKeyDown}
            >
                {/* Items exist only while open: a closed menu holds nothing to find or focus. */}
                {open && (
                    <>
                        <Link
                            to="/profile"
                            role="menuitem"
                            tabIndex={-1}
                            className={styles.menuItem}
                            onClick={() => setOpen(false)}
                        >
                            Profile
                        </Link>
                        {isGuest && (
                            <button
                                type="button"
                                role="menuitem"
                                tabIndex={-1}
                                className={styles.menuItem}
                                aria-haspopup="dialog"
                                onClick={linkDiscord}
                                onPointerEnter={preloadSignInDialog}
                                onFocus={preloadSignInDialog}
                            >
                                Link Discord
                            </button>
                        )}
                        <button
                            type="button"
                            role="menuitem"
                            tabIndex={-1}
                            className={styles.menuItem}
                            aria-haspopup={isGuest ? 'dialog' : undefined}
                            onClick={isGuest ? askGuest : signOutNow}
                        >
                            Sign out
                        </button>
                    </>
                )}
            </div>
            {/* A portal into the body: the dialog is not inside the menu, whatever its place here. */}
            {Warning && (
                <Warning
                    open={warnOpen}
                    onCancel={() => setWarnOpen(false)}
                    returnFocus={triggerRef}
                    lobby={guestLobby ? { code: guestLobby.code } : undefined}
                    checking={guestHold.kind === 'checking'}
                    onRetry={() => {
                        // A failed connection is built again; otherwise the dialog follows the answer by itself.
                        if (connectionStatusStore.getSnapshot().status.state === 'failed')
                            retryConnection();
                    }}
                    onGoToLobby={() => {
                        setWarnOpen(false);
                        if (!guestLobby) return;
                        void navigate({
                            to: '/lobby/$lobbyId',
                            params: { lobbyId: String(guestLobby.id) },
                        });
                    }}
                    onLinkDiscord={() => {
                        setWarnOpen(false);
                        openSignInDialog(triggerRef.current);
                    }}
                    onSignOut={() => {
                        setWarnOpen(false);
                        // Never in a lobby or while that is not known (the dialog does not offer it then; the stores
                        // are read again here, as they may have changed since the render).
                        if (holdNow().kind !== 'free') return;
                        accountActions.signOut();
                    }}
                />
            )}
        </div>
    );
}
