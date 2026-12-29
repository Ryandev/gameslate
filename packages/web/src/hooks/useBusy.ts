import { useEffect, useRef, useState } from 'react';
import type { PluginsResponse } from '@gameslate/sdk';
import { busyOf, type Busy } from '../settings/busy.js';

/* NOTICE-09: a job that ends. Done: the bar fills and goes after a second, with no message.
 * Failed or cancelled: the bar goes at once (a failure is Needs you's to say). */

/** How long a finished build's full bar stays. */
export const DONE_LINGER_MS = 1000;

export interface BusyTimers {
    set: (fn: () => void, ms: number) => number;
    clear: (id: number) => void;
}
const WINDOW_TIMERS: BusyTimers = {
    set: (fn, ms) => window.setTimeout(fn, ms),
    clear: id => window.clearTimeout(id),
};

/** What a screen reader is told: once as a job starts, once as it ends, never the count (NOTICE-10). */
export type BusySaid =
    '' | 'GameSlate is busy' | 'GameSlate is done' | 'Map building stopped' | 'Map building failed';

/** What GameSlate is busy with now, from what the PC says it runs (`connected` false: the PC is out
 * of reach, and there is none). `timers` is the clock, given by tests. */
export function useBusy(
    data: PluginsResponse | null | undefined,
    connected: boolean,
    timers: BusyTimers = WINDOW_TIMERS,
): { busy: Busy | null; said: BusySaid } {
    const job = connected ? (data?.job ?? null) : null;
    /* the id of a finished job whose full bar has had its second */
    const [gone, setGone] = useState<number | null>(null);
    const [said, setSaid] = useState<BusySaid>('');
    /* the job this screen watched run: only that one fills and goes, an old finished one is history */
    const [watched, setWatched] = useState<number | null>(null);
    const was = useRef<string>('none');
    useEffect(() => {
        if (job?.state === 'running' && watched !== job.id) setWatched(job.id);
    }, [job?.state, job?.id, watched]);
    useEffect(() => {
        if (job?.state !== 'done' || job.id === gone || job.id !== watched) return undefined;
        const id = timers.set(() => setGone(job.id), DONE_LINGER_MS);
        return () => timers.clear(id);
    }, [job?.state, job?.id, gone, watched, timers]);
    useEffect(() => {
        /* the PC out of reach is not a job ending, nor a job starting again when it returns: what was
         * last known stands until the PC speaks (NOTICE-01, NOTICE-10) */
        if (!connected) return;
        const now = job ? `${job.id}:${job.state}` : 'none';
        if (now === was.current) return;
        const before = was.current;
        was.current = now;
        if (job?.state === 'running' && !before.endsWith(':running')) setSaid('GameSlate is busy');
        else if (before.endsWith(':running') && job?.state === 'done') setSaid('GameSlate is done');
        else if (before.endsWith(':running') && job?.state === 'failed')
            setSaid('Map building failed');
        /* the job went (cancelled, or gone from the PC's list): the only job the bar covers is a map build */
        else if (before.endsWith(':running')) setSaid('Map building stopped');
    }, [job, connected]);
    const over = job?.state === 'done' && (job.id === gone || job.id !== watched);
    const shown = over ? null : job;
    return { busy: busyOf(shown, data?.plugins), said };
}
