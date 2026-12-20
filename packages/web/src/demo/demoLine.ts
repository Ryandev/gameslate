import type { ServerWsMessage } from '@gameslate/sdk';

/*
 * What the page itself says on the app's line, besides the recording and the live readings: that
 * the map built in the browser is there (`assets:updated`, as the daemon says it when a build
 * ends), so the app loads it in place (DEMO-37).
 */
export interface DemoLine {
    announce(message: ServerWsMessage): void;
    /** each open line hears what is announced while it is open */
    subscribe(listener: (message: ServerWsMessage) => void): () => void;
}

export function createDemoLine(): DemoLine {
    const listeners = new Set<(message: ServerWsMessage) => void>();
    return {
        announce: message => {
            for (const l of listeners) l(message);
        },
        subscribe: listener => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}
