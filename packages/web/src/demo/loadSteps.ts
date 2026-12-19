import type { LiveStatus } from './engineBridge.js';

/*
 * What the live side of the demo is waiting for (DEMO-32): the engine running, the map built in
 * the browser, the app's first live reading. Real steps, reported by what does each one; nothing
 * here is an estimate.
 */

export type StepState = 'waiting' | 'working' | 'done' | 'skipped' | 'failed';

export interface LoadSteps {
    engine: StepState;
    map: StepState;
    /** the line the app is given: the live reader (`working` until it reads) or the recording */
    live: StepState;
}

export const STEP_ORDER = ['engine', 'map', 'live'] as const;
export type StepId = (typeof STEP_ORDER)[number];

export const STEP_LABELS: Record<StepId, string> = {
    engine: 'Start the game engine',
    map: 'Build the map in your browser',
    live: 'Connect the app to the game',
};

const SETTLED: ReadonlySet<StepState> = new Set(['done', 'skipped', 'failed']);
export const isSettled = (s: StepState): boolean => SETTLED.has(s);

/**
 * The steps as the page shows them: the live step is done once the app has had a reading, failed
 * when the reading stopped, and skipped when there is no engine to read (the recording stays).
 */
export function shownSteps(reported: LoadSteps, live: LiveStatus): LoadSteps {
    let liveStep = reported.live;
    if (liveStep === 'working') {
        if (live.state === 'running' && live.readings > 0) liveStep = 'done';
        else if (live.state === 'failed') liveStep = 'failed';
        else if (reported.engine === 'skipped' || reported.engine === 'failed')
            liveStep = 'skipped';
    }
    return { ...reported, live: liveStep };
}

export const settledCount = (s: LoadSteps): number =>
    STEP_ORDER.filter(id => isSettled(s[id])).length;

type Listener = () => void;
let steps: LoadSteps = { engine: 'working', map: 'waiting', live: 'waiting' };
const listeners = new Set<Listener>();

export const loadSteps = {
    get: (): LoadSteps => steps,
    set: (id: StepId, state: StepState): void => {
        if (steps[id] === state) return;
        steps = { ...steps, [id]: state };
        for (const l of listeners) l();
    },
    subscribe: (l: Listener): (() => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
    },
    /** for tests: back to a page that has just opened */
    reset: (): void => {
        steps = { engine: 'working', map: 'waiting', live: 'waiting' };
        for (const l of listeners) l();
    },
};
