import { useEffect, useState } from 'react';

/** How long after a question appears, or changes into another, a tap is not taken as an answer:
 * longer than a finger takes to land on what it saw a moment ago. The same 600 ms as the read
 * question's (SETTINGS-176, #748), kept here as that change is not on this branch. */
export const QUIET_MS = 600;

/** True from the first render, and again whenever `key` changes, until `QUIET_MS` have passed. */
export function useQuietAfter(key: string): boolean {
    const [seen, setSeen] = useState(key);
    const [quiet, setQuiet] = useState(true);
    /* in the render the change is seen in, so no tap lands between it and an effect */
    if (seen !== key) {
        setSeen(key);
        setQuiet(true);
    }
    useEffect(() => {
        const timer = window.setTimeout(() => setQuiet(false), QUIET_MS);
        return () => window.clearTimeout(timer);
    }, [key]);
    return quiet;
}
