import { useEffect, useState, useSyncExternalStore } from 'react';
import { DoneMark } from '../widgets/GuideBits.js';
import { bytesText, downloads, fractionOf, type Download, type FileSizes } from './downloads.js';
import { engineBridge } from './engineBridge.js';
import {
    STEP_LABELS,
    STEP_ORDER,
    isSettled,
    loadSteps,
    settledCount,
    shownSteps,
    type BuildProgress,
    type StepId,
    type StepState,
} from './loadSteps.js';

export const BUILDING =
    'Building the map in your browser: this can take up to a minute, longer on a phone. It is built here, on your device, and sent nowhere.';
export const BUILDING_LONG =
    'Still building the map. This may take longer, especially on a phone. It is built here, on your device, and sent nowhere.';
const STARTING = 'Starting the game engine in your browser…';
const CONNECTING = 'Connecting the app to the game…';
const DOWNLOADING = 'Downloading what the demo runs on. Nothing is installed.';
/** Past the usual minute the map's sentence says so, once, rather than sit unchanged. */
export const USUAL_BUILD_MS = 60_000;

/** The downloads each step reads, by where they come from (the page's own paths). */
export type StepDownloads = Readonly<
    Record<'engineFiles' | 'gameFiles' | 'sandbox', readonly string[]>
>;

/* A step's state is said once, on the right: the Missions tick when done, a word only where
 * it is news (skipped, failed). In progress and waiting show as the row's ink; a reader hears it. */
function StepMark({ id, state }: { id: StepId; state: StepState }) {
    if (state === 'done') return <DoneMark />;
    if (state === 'skipped')
        return (
            <span className="demo-step-state">
                {id === 'live' ? 'showing a recording' : 'not in this build'}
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
    if (
        steps.engineFiles === 'working' ||
        steps.gameFiles === 'working' ||
        steps.sandbox === 'working'
    )
        return DOWNLOADING;
    if (steps.live === 'working') return CONNECTING;
    return '';
}

/** A step's measure: bytes read of its files' sizes, or the map's assets built of its total.
 * Null where there is nothing to count yet (a size the build did not write, a run not listed). */
interface Measure {
    text: string;
    value: number;
    max: number;
    fraction: number;
}

function bytesMeasure(
    paths: readonly string[],
    all: Readonly<Record<string, Download>>,
    sizes: FileSizes,
): Measure | null {
    let loaded = 0;
    let total = 0;
    for (const p of paths) {
        const size = all[p]?.total ?? sizes[p];
        if (size === undefined) return null;
        loaded += all[p]?.loaded ?? 0;
        total += size;
    }
    if (paths.length === 0) return null;
    return {
        text: bytesText(loaded, total),
        value: loaded,
        max: total,
        fraction: fractionOf({ loaded, total }),
    };
}

function buildMeasure(p: BuildProgress | null): Measure | null {
    if (!p || p.total === 0) return null;
    return {
        text: `${p.done} of ${p.total} parts`,
        value: p.done,
        max: p.total,
        fraction: p.done / p.total,
    };
}

/** What the steps are measured against: their downloads and the map's count. */
interface Measures {
    paths: StepDownloads;
    all: Readonly<Record<string, Download>>;
    sizes: FileSizes;
    build: BuildProgress | null;
}

function measureOf(id: StepId, m: Measures): Measure | null {
    if (id === 'map') return buildMeasure(m.build);
    if (id === 'engine' || id === 'live') return null;
    return bytesMeasure(m.paths[id], m.all, m.sizes);
}

/* The row's bar only: the count is said once, where the thing is (the game's stage for its files,
 * the Map for its build), and the bar here keeps the overview (#94's UI review) */
function StepRow(props: { id: StepId; state: StepState; measure: Measure | null }) {
    const { id, state, measure } = props;
    const counting = measure !== null && state === 'working';
    return (
        <li
            data-step={id}
            data-state={state}
            data-settled={isSettled(state)}
            data-value={measure?.value}
        >
            <span className="demo-step-line">
                <span>{STEP_LABELS[id]}</span>
                <StepMark id={id} state={state} />
            </span>
            {counting && (
                <span
                    className="demo-step-bar"
                    role="progressbar"
                    aria-label={STEP_LABELS[id]}
                    aria-valuemin={0}
                    aria-valuemax={measure.max}
                    aria-valuenow={measure.value}
                    aria-valuetext={measure.text}
                >
                    <span style={{ width: `${Math.round(measure.fraction * 100)}%` }} />
                </span>
            )}
        </li>
    );
}

/**
 * The demo's loading list (DEMO-32): each download with its bytes, the engine, the map build with
 * its parts, the app's first reading, each ticked as it really finishes, and a bar of how many
 * steps are through. Gone once all are.
 */
export function DemoLoading(props: { paths: StepDownloads; sizes: FileSizes }) {
    const reported = useSyncExternalStore(loadSteps.subscribe, loadSteps.get);
    const build = useSyncExternalStore(loadSteps.subscribe, loadSteps.mapProgress);
    const live = useSyncExternalStore(engineBridge.subscribe, engineBridge.status);
    const all = useSyncExternalStore(downloads.subscribe, downloads.get);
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
    /* the steps under way count by how far each is, so the bar moves through the long map build */
    const measures: Measures = { paths: props.paths, all, sizes: props.sizes, build };
    const partly = STEP_ORDER.reduce((sum, id) => {
        const m = steps[id] === 'working' ? measureOf(id, measures) : null;
        return sum + (m?.fraction ?? 0);
    }, 0);
    const overall = (through + partly) / STEP_ORDER.length;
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
                    style={{ width: `${Math.round(overall * 100)}%` }}
                />
            </div>
            <ol className="demo-loading-steps">
                {STEP_ORDER.map(id => (
                    <StepRow key={id} id={id} state={steps[id]} measure={measureOf(id, measures)} />
                ))}
            </ol>
        </div>
    );
}
