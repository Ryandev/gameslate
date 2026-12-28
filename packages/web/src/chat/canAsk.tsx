import { createContext, useContext, type ReactNode } from 'react';
import { limitNeeded, settingsProblem, type LlmSettings } from '../ai/ai-settings.js';
import { insecureServerProblem } from '../connection/secure-page.js';
import { useChatOff } from './chatOff.js';

/*
 * Whether a button that only asks the chat may be drawn (CHAT-30): with no AI set up on this
 * device (what Chat itself asks, `settingsProblem`) or with Chat off, such a button leads only to
 * Chat's "No AI set up yet" note. The one place that decides it: every asking button reads
 * `useCanAsk` or is drawn inside `AskOnly`; the app provides the AI's state once, at the page.
 */

/** Whether the device's AI is set up; the app provides it, a page rendered alone has one (true). */
export const AiReadyContext = createContext(true);

/** Where the page is, which two of Chat's checks depend on: its host (a limit is not needed on the
 * player's own network) and its origin (an https page can't reach an http server). A test names them. */
export interface AskPage {
    host?: string;
    origin?: string;
}

/**
 * What Chat checks before it can answer, in the order `runCompletion` and the Chat panel check it,
 * as far as it is known when a page is drawn: the settings (`settingsProblem`: a key, an address, a
 * model), the usage limit they need (SETTINGS-36), and a server this page can reach (PAIRING-38).
 * The one function the Chat panel's notes and the asking buttons both read.
 *
 * Not here: a limit already reached. It is known only from the usage record, which moves with every
 * answer and with the clock, so the buttons stay and Chat says why when one is asked (`limitMessage`).
 */
export function aiAsk(settings: LlmSettings, page: AskPage = {}) {
    const setUp = settingsProblem(settings) === null;
    const needsLimit = limitNeeded(settings, page.host);
    const unreachable = setUp && insecureServerProblem(settings, page.origin) !== null;
    return { setUp, needsLimit, unreachable, ready: setUp && !needsLimit && !unreachable };
}

/** Whether these settings leave Chat an AI that can answer now. */
export const aiReady = (settings: LlmSettings, page?: AskPage): boolean =>
    aiAsk(settings, page).ready;

/** Whether a button that only asks the chat may be drawn now. */
export function useCanAsk(): boolean {
    const chatOff = useChatOff();
    const ready = useContext(AiReadyContext);
    return chatOff === null && ready;
}

/** Draws its children, an asking button, only while the chat can be asked. */
export function AskOnly({ children }: { children: ReactNode }) {
    return useCanAsk() ? <>{children}</> : null;
}
