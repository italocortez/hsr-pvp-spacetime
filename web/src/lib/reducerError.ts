import { NotConnectedError } from '@/stdb/useReducerCall';

/*
 * S14.5a: the sentence to show for a failed reducer call (shared; the lobby placeholder and the create dialog read
 * the same three cases inline). The module's refusal is its own sentence (the SDK rejects with an error named
 * `SenderError`; checked by name, so no SDK import here); no open connection and any other failure get the caller's
 * sentences.
 */

export type ReducerErrorTexts = {
    /** Nothing was sent: there is no open connection. */
    notConnected: string;
    /** Anything else (a dropped connection: the result is unknown). */
    failed: string;
};

/** The module's refusal text, cut to 200 characters, or undefined when `error` is not a refusal. */
export function refusalOf(error: unknown): string | undefined {
    if (!(error instanceof Error) || error.name !== 'SenderError') return undefined;
    const text = error.message.trim().slice(0, 200);
    return text === '' ? undefined : text;
}

export function reducerErrorText(error: unknown, texts: ReducerErrorTexts): string {
    if (error instanceof NotConnectedError) return texts.notConnected;
    return refusalOf(error) ?? texts.failed;
}
