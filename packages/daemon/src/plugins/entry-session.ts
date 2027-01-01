import type { PluginSession, SwitchedOff } from '@mabelguide/sdk/plugin';
import type { Entry } from './open-entry.js';

interface SessionHost {
    /** runs a call of the plugin's, and sees whether its engine was stopped in it */
    inCall: <T>(run: () => T) => T;
    switchedOff: () => SwitchedOff | null;
    /** a session of the entry has ended */
    ended: () => void;
}

/** A reader's session on an open plugin, counted on its entry until it is closed. Its engine may be
 * stopped under it (PLUGINLOAD-32): it reads nothing from then on and says it is switched off, so its reader
 * asks for another. */
export function entrySession(
    entry: Entry,
    session: PluginSession,
    host: SessionHost,
): PluginSession {
    entry.sessions++;
    /* null once its engine is stopped and it has told its reading ended: it holds the engine */
    let inner: PluginSession | null = session;
    let closed = false;
    return {
        poll: () => {
            const read = inner;
            if (!read) return null;
            const state = host.inCall(() => read.poll());
            if (entry.live === null) inner = null;
            return state;
        },
        switchedOff: () =>
            entry.live === null
                ? (host.switchedOff() ?? { retryInMs: 0 })
                : (inner?.switchedOff?.() ?? null),
        close: () => {
            if (closed) return;
            closed = true;
            try {
                host.inCall(() => inner?.close());
            } finally {
                entry.sessions--;
                host.ended();
            }
        },
    };
}
