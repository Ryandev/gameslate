import { useEffect, useRef, useState } from 'react';
import { RestartResponseSchema } from '@mabelguide/sdk';
import type { ConnStatus } from '../session/liveMessages.js';
import { askPc, messageOf, NoAnswerError } from './pairingRequests.js';

/* Settings' Restart Mabel (docs/specs/steam-entry.md, STEAMENTRY-10, 32): the press, and the wait
 * for the page's live connection to close and open again. */

/** How long the page waits for Mabel before it says so. */
export const RESTART_WAIT_MS = 60_000;

/** A lost answer to whether Restart is offered is asked for once more after this. */
export const OFFER_AGAIN_MS = 2_000;

export type RestartState =
    | { kind: 'idle' }
    | { kind: 'asking' }
    /** the press is on its way */
    | { kind: 'asked' }
    | { kind: 'refused'; why: string }
    | { kind: 'restarting' }
    /** a minute passed: `gone` when the connection closed and nothing came back, else Mabel never
     * stopped */
    | { kind: 'late'; gone: boolean };

/* what the PC says it offers, read as the page opens and when it is back (another build may have
 * started); undefined until then */
function useOffered(live: boolean): boolean {
    const [offered, setOffered] = useState(false);
    useEffect(() => {
        if (!live) return undefined;
        let here = true;
        let again: number | undefined;
        const ask = (retry: boolean) => {
            askPc('/api/restart')
                .then(json => {
                    if (here) setOffered(RestartResponseSchema.parse(json).offered);
                })
                .catch((e: unknown) => {
                    /* Recovered: asked once more; a PC that can't say twice gets no row. `messageOf`
                     * logs what can't be read, and its words are for a page that shows them */
                    void messageOf(e);
                    if (here && retry) again = window.setTimeout(() => ask(false), OFFER_AGAIN_MS);
                });
        };
        ask(true);
        return () => {
            here = false;
            window.clearTimeout(again);
        };
    }, [live]);
    return offered;
}

export function useRestart(connStatus: ConnStatus) {
    const live = connStatus === 'live';
    const offered = useOffered(live);
    const [state, setState] = useState<RestartState>({ kind: 'idle' });
    /* the connection closed since the press */
    const closed = useRef(false);
    const waiting = state.kind === 'restarting' || state.kind === 'late';
    useEffect(() => {
        if (!live) closed.current = true;
        else if (waiting && closed.current) setState({ kind: 'idle' });
    }, [live, waiting]);
    const restarting = state.kind === 'restarting';
    useEffect(() => {
        if (!restarting) return undefined;
        const timer = window.setTimeout(
            () => setState({ kind: 'late', gone: closed.current }),
            RESTART_WAIT_MS,
        );
        return () => window.clearTimeout(timer);
    }, [restarting]);

    const restart = () => {
        closed.current = false;
        setState({ kind: 'asked' });
        askPc('/api/restart', {}).then(
            () => setState({ kind: 'restarting' }),
            (e: unknown) => {
                /* Reported: a refusal in the PC's words. With no answer it may be on its way down, which
                 * the connection tells */
                const lost = e instanceof NoAnswerError && live;
                setState(lost ? { kind: 'restarting' } : { kind: 'refused', why: messageOf(e) });
            },
        );
    };
    return {
        offered,
        state,
        restart,
        ask: () => setState({ kind: 'asking' }),
        dismiss: () => setState({ kind: 'idle' }),
    };
}
