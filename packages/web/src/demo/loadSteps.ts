import type { LiveStatus } from './engineBridge.js';

/*
 * What the demo is waiting for (DEMO-32): its downloads, the engine running, the map built in the
 * browser, the app's first live reading. Real steps, reported by what does each one; the numbers
 * beside them are bytes read and assets built (downloads.ts, `mapProgress`), never an estimate.
 */

export type StepState = 'waiting' | 'working' | 'done' | 'skipped' | 'failed';

export interface LoadSteps {
    /** the engine's WebAssembly and script, read and checked against the pin (DEMO-04) */
    engineFiles: StepState;
    /** the game's files (the WAD), downloaded once for the engine and the map (DEMO-35) */
    gameFiles: StepState;
    engine: StepState;
    /** QuickJS, the sandbox the plugin's code runs in, for the map and the live reading */
    sandbox: StepState;
    map: StepState;
    /** the line the app is given: the live reader (`working` until it reads) or the recording */
    live: StepState;
}

/** The steps the page's list shows. The map build is a step too (`LoadSteps.map`), but its
 * progress is shown only in the app, on the Map and in its notification area (DEMO-44), so the
 * list has no row for it. */
export const STEP_ORDER = ['engineFiles', 'gameFiles', 'engine', 'sandbox', 'live'] as const;
export type StepId = (typeof STEP_ORDER)[number];

export const STEP_LABELS: Record<StepId, string> = {
    engineFiles: 'Download the game engine',
    gameFiles: "Download the game's files",
    engine: 'Start the game engine',
    sandbox: "Download the plugin's sandbox",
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

/** How many of the listed steps are through (the map build is not one of them, DEMO-44). */
export const settledCount = (s: LoadSteps): number =>
    STEP_ORDER.filter(id => isSettled(s[id])).length;

/** How far the map build is: assets through of the run's total, as its Worker reports (DEMO-36). */
export interface BuildProgress {
    done: number;
    total: number;
}

type Listener = () => void;
const OPENING: LoadSteps = {
    engineFiles: 'working',
    gameFiles: 'working',
    engine: 'waiting',
    sandbox: 'working',
    map: 'waiting',
    live: 'waiting',
};
let steps: LoadSteps = OPENING;
let mapProgress: BuildProgress | null = null;
const listeners = new Set<Listener>();

export const loadSteps = {
    get: (): LoadSteps => steps,
    set: (id: keyof LoadSteps, state: StepState): void => {
        if (steps[id] === state) return;
        steps = { ...steps, [id]: state };
        for (const l of listeners) l();
    },
    mapProgress: (): BuildProgress | null => mapProgress,
    setMapProgress: (next: BuildProgress): void => {
        mapProgress = next;
        for (const l of listeners) l();
    },
    subscribe: (l: Listener): (() => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
    },
    /** for tests: back to a page that has just opened */
    reset: (): void => {
        steps = OPENING;
        mapProgress = null;
        for (const l of listeners) l();
    },
};
