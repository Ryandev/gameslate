import { createContext, useContext, type ReactNode } from 'react';
import { settingsProblem } from '../ai/ai-settings.js';
import type { LlmSettings } from '../ai/ai-settings.js';
import { useChatOff } from './chatOff.js';

/*
 * Whether a button that only asks the chat may be drawn (CHAT-30): with no AI set up on this
 * device (what Chat itself asks, `settingsProblem`) or with Chat off, such a button leads only to
 * Chat's "No AI set up yet" note. The one place that decides it: every asking button reads
 * `useCanAsk` or is drawn inside `AskOnly`; the app provides the AI's state once, at the page.
 */

/** Whether the device's AI is set up; the app provides it, a page rendered alone has one (true). */
export const AiReadyContext = createContext(true);

/** Whether these settings leave Chat an AI to ask. */
export const aiReady = (settings: LlmSettings): boolean => settingsProblem(settings) === null;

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
