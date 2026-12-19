import { createContext, useContext } from 'react';

/**
 * Why the AI chat is off, or null when it isn't (DEMO-06). The demo page provides a reason: the
 * chat is the one path in the app that sends something to another site, with a key the visitor
 * would have to paste, and the demo sends nothing anywhere.
 */
export const ChatOffContext = createContext<string | null>(null);

export const useChatOff = (): string | null => useContext(ChatOffContext);
