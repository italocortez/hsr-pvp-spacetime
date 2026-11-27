/*
 * The guest sign-out warning's words (S14.5a2, A231 item 8), apart from the dialog so the bar (entry chunk) can name
 * them without loading the dialog's chunk. S14.5w (A233 item 1): the words for a guest in a lobby, who cannot sign out
 * until they leave it.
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
};
