import { useEffect, useState } from 'react';

/** How long the spoiler question waits for the PC to say who this page is and whether the build
 * question is asked (FIRSTRUN-21): then it is asked all the same, so a PC that never answers
 * leaves no blank page (SPOILERS-03 holds the game's pages until it is answered). */
export const SPOILER_WAIT_MS = 4000;

/** True while `waiting`, until it has gone on for `ms`: then false, until `waiting` is false and
 * true again, or `about` changes (what is waited for is another thing: the time starts again).
 * Starts true in the render `waiting` is first true in, and so does a new `about`: the reset is
 * made in the render that sees it, not in an effect after the paint. */
export function useGivenUp(waiting: boolean, ms: number, about = ''): boolean {
    const [given, setGiven] = useState({ about, expired: false });
    if (given.about !== about || (!waiting && given.expired)) setGiven({ about, expired: false });
    useEffect(() => {
        if (!waiting) return undefined;
        const timer = window.setTimeout(() => setGiven({ about, expired: true }), ms);
        return () => window.clearTimeout(timer);
    }, [waiting, ms, about]);
    return waiting && !(given.about === about && given.expired);
}
