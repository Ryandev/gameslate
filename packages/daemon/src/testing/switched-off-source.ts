import type { GameState } from '@mabelguide/sdk';
import type { PinnedSource } from '../config/build-pins.js';

/**
 * A source whose plugin a test switches off, as the core's sandbox does (REPORTS-53, 54): its
 * session reads `state` until `switchOff`, and a session opened once `retryInMs` is 0 lives.
 */
export function switchedOffSource(source: PinnedSource, state: GameState) {
    let retryInMs = 0;
    /* the session that lives; null while the plugin is switched off */
    let live: object | null = null;
    const counts = { opened: 0, closed: 0, polled: 0 };
    let failing = false;
    const off = () => ({ retryInMs });
    const plugin: PinnedSource = {
        ...source,
        switchedOff: () => (counts.opened > 0 && live === null ? off() : null),
        createSession: () => {
            counts.opened++;
            const me = {};
            live = me;
            return {
                switchedOff: () => (live === me ? null : off()),
                poll: () => {
                    if (live !== me) return null;
                    counts.polled++;
                    return failing ? null : state;
                },
                close: () => void counts.closed++,
            };
        },
    };
    return {
        plugin,
        counts,
        /** breaks a limit: the next session gets a fresh runtime in `ms` */
        switchOff: (ms: number) => {
            live = null;
            retryInMs = ms;
        },
        /** the wait is over */
        allow: () => void (retryInMs = 0),
        /** an ordinary failed read: no state, but the session lives */
        failReads: (on: boolean) => void (failing = on),
    };
}
