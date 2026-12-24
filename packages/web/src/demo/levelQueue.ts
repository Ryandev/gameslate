import type { LevelResult, MapBuilder } from './buildMap.js';
import type { DemoBuildJob } from './demoBuildJob.js';

/*
 * The places the page has been asked for, built one at a time (DEMO-51 to DEMO-55): the place the
 * recording opens on, then each one the visitor or the engine's reels enter. A place asked for that
 * is not built goes to the front of those waiting, as the app's queue does (#311); the one being
 * built finishes; none is built twice; a place nobody asks for is never built. Each stands for what
 * the PC's job would say: running while a place builds, done when nothing waits, failed with why
 * for the place asked for last when it could not be built.
 */

type Known =
    { state: 'queued' | 'building' | 'built' | 'none' } | { state: 'failed'; message: string };

/** How one place's asking ended, for the page to announce and to mark its step. */
export type Settled =
    | { place: string; outcome: 'built' | 'none' }
    | { place: string; outcome: 'failed'; message: string; stopped: boolean };

export interface LevelQueueDeps {
    /** the Worker with the plugin's code open, once (a rejection is its failure for good) */
    open(): Promise<MapBuilder>;
    job: Pick<DemoBuildJob, 'begin' | 'end' | 'fail'>;
    /** a place's asking is over (its files are already the page's answers, part by part) */
    settled(s: Settled): void;
}

export interface LevelQueue {
    /** the player is at `place`: build its map if it is not built, and say what is true of it */
    need(place: string): void;
    /** resolves when nothing is being built or waiting */
    idle(): Promise<void>;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const why = (r: LevelResult): string => r.failed.map(f => `${f.id}: ${f.error}`).join('; ');

export function createLevelQueue(deps: LevelQueueDeps): LevelQueue {
    const known = new Map<string, Known>();
    const waiting: string[] = [];
    let current: string | null = null;
    let running = false;
    let builder: Promise<MapBuilder> | null = null;
    const wake: Array<() => void> = [];

    /* nothing is being built: the job says what is true of the place the player is in */
    function say(): void {
        const here = current === null ? undefined : known.get(current);
        if (here?.state === 'failed') deps.job.fail(here.message);
        else deps.job.end();
        for (const w of wake.splice(0)) w();
    }

    async function build(place: string): Promise<Settled> {
        try {
            builder ??= deps.open();
            const result = await (await builder).level(place);
            if (result.failed.length > 0)
                return { place, outcome: 'failed', message: why(result), stopped: false };
            return { place, outcome: result.matched === 0 ? 'none' : 'built' };
        } catch (e) {
            /* Recovered: the Worker could not open or stopped; the place says why, the rest are asked as they come */
            return { place, outcome: 'failed', message: errorText(e), stopped: true };
        }
    }

    async function pump(): Promise<void> {
        if (running) return;
        const place = waiting.shift();
        if (place === undefined) return;
        running = true;
        known.set(place, { state: 'building' });
        deps.job.begin();
        const s = await build(place);
        known.set(
            place,
            s.outcome === 'failed' ? { state: 'failed', message: s.message } : { state: s.outcome },
        );
        running = false;
        /* the job says what is true before the page is told, so what it reads then is current */
        if (waiting.length === 0) say();
        deps.settled(s);
        if (waiting.length > 0) await pump();
    }

    return {
        need(place) {
            current = place;
            const state = known.get(place);
            if (state === undefined) {
                known.set(place, { state: 'queued' });
                waiting.unshift(place);
            } else if (state.state === 'queued') {
                waiting.splice(waiting.indexOf(place), 1);
                waiting.unshift(place);
            }
            if (running) return;
            /* pump never rejects: a failed place is a result, and the page's listener recovers its own faults */
            if (waiting.length > 0) void pump();
            else say();
        },
        idle: () =>
            running || waiting.length > 0
                ? new Promise<void>(resolve => wake.push(resolve))
                : Promise.resolve(),
    };
}
