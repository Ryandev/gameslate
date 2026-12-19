import { useEffect, useState, useSyncExternalStore } from 'react';
import { DoneMark } from '../widgets/GuideBits.js';
import { engineBridge } from './engineBridge.js';
import {
    STEP_LABELS,
    STEP_ORDER,
    isSettled,
    loadSteps,
    settledCount,
    shownSteps,
    type StepId,
    type StepState,
} from './loadSteps.js';

/** An outline of the app, so the page does not look empty while the map builds. It is a drawing:
 * nothing in it can be reached, read or used, so it is hidden from assistive tech too. */
function AppOutline() {
    return (
        <div className="demo-app-outline" inert aria-hidden="true" data-testid="app-outline">
            <div className="demo-app-outline-bar">
                <span />
                <span />
                <span />
                <span />
            </div>
            <div className="demo-app-outline-map" />
        </div>
    );
}

export const BUILDING =
    'Building the map in your browser: this can take up to a minute, longer on a phone. It is built here, on your device, and sent nowhere.';
export const BUILDING_LONG =
    'Still building the map. This may take longer, especially on a phone. It is built here, on your device, and sent nowhere.';
const STARTING = 'Starting the game engine in your browser…';
const CONNECTING = 'Connecting the app to the game…';
/** Past the usual minute the map's sentence says so, once, rather than sit unchanged. */
export const USUAL_BUILD_MS = 60_000;

/* A step's state is said once, on the right: the Missions tick when done, a word only where
 * it is news (skipped, failed). In progress and waiting show as the row's ink; a reader hears it. */
function StepMark({ id, state }: { id: StepId; state: StepState }) {
    if (state === 'done') return <DoneMark />;
    if (state === 'skipped')
        return (
            <span className="demo-step-state">
                {id === 'engine' ? 'not in this build' : 'showing a recording'}
            </span>
        );
    if (state === 'failed') return <span className="demo-step-state">failed</span>;
    return (
        <span className="demo-step-state visually-hidden">
            {state === 'working' ? 'in progress' : 'waiting'}
        </span>
    );
}

/** The one sentence the page announces: it changes when a step does, never every second. */
function nowDoing(steps: Record<StepId, StepState>, longer: boolean): string {
    if (steps.map === 'working') return longer ? BUILDING_LONG : BUILDING;
    if (steps.engine === 'working') return STARTING;
    if (steps.live === 'working') return CONNECTING;
    return '';
}

/**
 * The live side's loading bar (DEMO-32): the engine, the map and the app's first reading, each
 * marked as it really goes, and a bar of how many of the three are through. Gone once all are.
 */
export function DemoLoading() {
    const reported = useSyncExternalStore(loadSteps.subscribe, loadSteps.get);
    const live = useSyncExternalStore(engineBridge.subscribe, engineBridge.status);
    const steps = shownSteps(reported, live);
    const building = steps.map === 'working';
    const [longer, setLonger] = useState(false);
    useEffect(() => {
        if (!building) return;
        const timer = setTimeout(() => setLonger(true), USUAL_BUILD_MS);
        return () => clearTimeout(timer);
    }, [building]);
    const through = settledCount(steps);
    if (through === STEP_ORDER.length) return null;
    return (
        <div className="demo-loading" data-testid="demo-loading">
            <p role="status" className="demo-loading-now">
                {nowDoing(steps, longer)}
            </p>
            <div
                className="demo-progress"
                role="progressbar"
                aria-label="Loading the live demo"
                aria-valuemin={0}
                aria-valuemax={STEP_ORDER.length}
                aria-valuenow={through}
                aria-valuetext={`${through} of ${STEP_ORDER.length} steps done`}
            >
                <div
                    className="demo-progress-fill"
                    style={{ width: `${Math.round((through / STEP_ORDER.length) * 100)}%` }}
                />
            </div>
            <ol className="demo-loading-steps">
                {STEP_ORDER.map(id => (
                    <li
                        key={id}
                        data-step={id}
                        data-state={steps[id]}
                        data-settled={isSettled(steps[id])}
                    >
                        <span>{STEP_LABELS[id]}</span>
                        <StepMark id={id} state={steps[id]} />
                    </li>
                ))}
            </ol>
        </div>
    );
}

/**
 * What the page shows in the app's place while the map is built in the visitor's browser: an
 * outline of the app (it cannot be used until its map exists) under the loading bar. The region
 * says it is busy. A failed build replaces both with the reason.
 */
export function MapBuildStatus(props: { error: string | null }) {
    if (props.error) {
        return (
            <div className="demo-building" data-testid="map-build">
                <p className="demo-building-failed" role="alert">
                    The map could not be built, so the app is not shown: {props.error}
                </p>
            </div>
        );
    }
    return (
        <div className="demo-building" aria-busy="true" data-testid="map-build">
            <AppOutline />
            <DemoLoading />
        </div>
    );
}
