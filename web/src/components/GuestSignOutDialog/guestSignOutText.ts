/*
 * The guest sign-out warning's words (S14.5a2, A231 item 8), apart from the dialog so the bar (entry chunk) can name
 * them without loading the dialog's chunk. S14.5w (A233 item 1): the words for a guest in a lobby, who cannot sign out
 * until they leave it, and (fix pass M2) for the moment the page cannot tell yet.
 */

export const GUEST_SIGN_OUT_TEXT = {
    title: 'Sign out of this guest account?',
    body: 'You are a guest. If you sign out you cannot return to this account. Link Discord to keep it.',
    linkDiscord: 'Link Discord',
    signOut: 'Sign out',
    close: 'Cancel',
    inLobbyTitle: 'Leave the lobby to sign out',
    inLobbyBody: (code: string) =>
        `You are in lobby ${code}. A guest can sign out only after leaving the lobby. Signing out also ends this guest account for good: link Discord to keep it.`,
    goToLobby: 'Go to lobby',
    // S14.5w fix pass (review M2, the orchestrator's choice on question 1): the lobbies view has not answered on this
    // connection (connecting, reconnecting, just after a reload), so sign-out waits until it is known whether the guest
    // is in a lobby.
    checkingTitle: 'Checking your lobby',
    checkingBody:
        'A guest can sign out only outside a lobby, and the page is still checking whether you are in one. This needs the connection to the server.',
    checkingAgain: 'Still checking: the connection to the server is not back yet.',
    retry: 'Try again',
};
