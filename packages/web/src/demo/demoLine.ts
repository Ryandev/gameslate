import type { ServerWsMessage } from '@mabelguide/sdk';

/*
 * What the page itself says on the app's line, besides the recording and the live readings: that
 * the map built in the browser is there (`assets:updated`, as the daemon says it when a build
 * ends), so the app loads it in place (DEMO-37).
 */
export interface DemoLine {
    announce(message: ServerWsMessage): void;
    /** each open line hears what is announced while it is open */
    subscribe(listener: (message: ServerWsMessage) => void): () => void;
    /** the live reading is in another place than it was (the first reading counts): the page builds
     * that place's map when it is not built (DEMO-52) */
    enter(locationId: string): void;
    onEnter(listener: (locationId: string) => void): () => void;
}

export function createDemoLine(): DemoLine {
    const listeners = new Set<(message: ServerWsMessage) => void>();
    const entered = new Set<(locationId: string) => void>();
    return {
        announce: message => {
            for (const l of listeners) l(message);
        },
        subscribe: listener => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        enter: locationId => {
            for (const l of entered) l(locationId);
        },
        onEnter: listener => {
            entered.add(listener);
            return () => entered.delete(listener);
        },
    };
}
