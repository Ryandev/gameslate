import { useEffect, useState } from 'react';

/** How long the spoiler question waits for the PC to say who this page is and whether the build
 * question is asked (FIRSTRUN-21): then it is asked all the same, so a PC that never answers
 * leaves no blank page (SPOILERS-03 holds the game's pages until it is answered). */
export const SPOILER_WAIT_MS = 4000;

/** True while `waiting`, until it has gone on for `ms`: then false, until `waiting` is false and
 * true again. Starts true in the render `waiting` is first true in. */
export function useGivenUp(waiting: boolean, ms: number): boolean {
    const [expired, setExpired] = useState(false);
    useEffect(() => {
        if (!waiting) {
            setExpired(false);
            return undefined;
        }
        const timer = window.setTimeout(() => setExpired(true), ms);
        return () => window.clearTimeout(timer);
    }, [waiting, ms]);
    return waiting && !expired;
}
