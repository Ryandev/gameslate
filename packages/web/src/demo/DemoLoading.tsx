import { useSyncExternalStore, type ReactNode } from 'react';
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
    type StepId,
    type StepState,
} from './loadSteps.js';

const STARTING = 'Starting the game engine in your browser…';
const CONNECTING = 'Connecting the app to the game…';
const DOWNLOADING = 'Downloading what the demo runs on. Nothing is installed.';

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
function nowDoing(steps: Record<StepId, StepState>): string {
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

/** A step's measure: bytes read of its files' sizes. Null where there is nothing to count yet
 * (a size the build did not write). */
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

/** What the steps are measured against: their downloads. */
interface Measures {
    paths: StepDownloads;
    all: Readonly<Record<string, Download>>;
    sizes: FileSizes;
}

function measureOf(id: StepId, m: Measures): Measure | null {
    if (id === 'engine' || id === 'live') return null;
    return bytesMeasure(m.paths[id], m.all, m.sizes);
}

/* The row's bar only: the count is said once, where the thing is (the game's stage for its files), and the bar here keeps the overview (#94's UI review) */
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

/** The steps as the page shows them, and whether all are through. */
function useLoadState() {
    const reported = useSyncExternalStore(loadSteps.subscribe, loadSteps.get);
    const live = useSyncExternalStore(engineBridge.subscribe, engineBridge.status);
    const steps = shownSteps(reported, live);
    const through = settledCount(steps);
    return { steps, through, loaded: through === STEP_ORDER.length };
}

/**
 * The app's frame while the demo loads (DEMO-44): the app is there, dimmed and inert, until it is
 * connected, with the page's own loading list on top of it; then the list is gone and the app is
 * as it is, its map build shown only by the app (MAP-45, MAP-53).
 */
export function DemoFrame(props: { paths: StepDownloads; sizes: FileSizes; children: ReactNode }) {
    const { loaded } = useLoadState();
    return (
        <div className="demo-app-stack" data-loading={!loaded}>
            <div className="demo-app-body" inert={!loaded} data-testid="demo-app-body">
                {props.children}
            </div>
            <DemoLoading paths={props.paths} sizes={props.sizes} />
        </div>
    );
}

/**
 * The demo's loading list (DEMO-32): each download with its bytes, the engine, the app's first
 * reading, each ticked as it really finishes, and a bar of how many steps are through. Gone once
 * all are.
 */
export function DemoLoading(props: { paths: StepDownloads; sizes: FileSizes }) {
    const all = useSyncExternalStore(downloads.subscribe, downloads.get);
    const { steps, through, loaded } = useLoadState();
    if (loaded) return null;
    /* the steps under way count by how far each is, so the bar moves through a long download */
    const measures: Measures = { paths: props.paths, all, sizes: props.sizes };
    const partly = STEP_ORDER.reduce((sum, id) => {
        const m = steps[id] === 'working' ? measureOf(id, measures) : null;
        return sum + (m?.fraction ?? 0);
    }, 0);
    const overall = (through + partly) / STEP_ORDER.length;
    return (
        <div className="demo-loading" data-testid="demo-loading">
            <p role="status" className="demo-loading-now">
                {nowDoing(steps)}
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
