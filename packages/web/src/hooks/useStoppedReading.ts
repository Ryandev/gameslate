import { useCallback, useEffect, useState } from 'react';
import type { ReadingStopped } from '@mabelguide/sdk';
import type { StoppedReading, TryAgain } from '../banners/stopped-words.js';

const MINUTE_MS = 60_000;

interface Told {
    stopped: Omit<ReadingStopped, 'retryInMs'>;
    /** when the PC tries again, on this page's clock; null when it won't */
    tryAt: number | null;
    next: TryAgain;
    /** how long what the page says holds, or null while it holds for good */
    holdsMs: number | null;
}

/* under a minute, and past it, it is being tried: a count of seconds helps nobody */
function told(stopped: Told['stopped'], tryAt: number | null): Told {
    if (tryAt === null) return { stopped, tryAt, next: { kind: 'over' }, holdsMs: null };
    const leftMs = tryAt - performance.now();
    if (leftMs < MINUTE_MS) return { stopped, tryAt, next: { kind: 'soon' }, holdsMs: null };
    const minutes = Math.ceil(leftMs / MINUTE_MS);
    /* the wait falls under the minute below at the end of this one */
    const holdsMs = leftMs - (minutes - 1) * MINUTE_MS + 1;
    return { stopped, tryAt, next: { kind: 'minutes', minutes }, holdsMs };
}

/** The game whose reading stopped as the PC said it last, with the minutes to its next try counted
 * down here (REPORTS-58, 61), and the setter for what the PC says. */
export function useStoppedReading(): [
    StoppedReading | null,
    (stopped: ReadingStopped | null) => void,
] {
    const [now, setNow] = useState<Told | null>(null);
    const say = useCallback((stopped: ReadingStopped | null) => {
        if (stopped === null) return setNow(null);
        /* a service that doesn't say tries again by itself */
        const { retryInMs = 0, ...rest } = stopped;
        setNow(told(rest, retryInMs === null ? null : performance.now() + retryInMs));
    }, []);
    useEffect(() => {
        if (now === null || now.holdsMs === null) return undefined;
        const timer = setTimeout(() => setNow(told(now.stopped, now.tryAt)), now.holdsMs);
        return () => clearTimeout(timer);
    }, [now]);
    return [now && { ...now.stopped, next: now.next }, say];
}
