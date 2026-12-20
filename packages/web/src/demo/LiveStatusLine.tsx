import { useSyncExternalStore } from 'react';
import { engineBridge } from './engineBridge.js';
import { loadSteps, shownSteps } from './loadSteps.js';

/**
 * Where the app's numbers come from right now: said on the page, so a failed reading is not
 * silent. "A recording" only once the page has chosen it: before, the loading bar says what is
 * happening (DEMO-32).
 */
export function LiveStatusLine() {
    const status = useSyncExternalStore(engineBridge.subscribe, engineBridge.status);
    const steps = useSyncExternalStore(loadSteps.subscribe, loadSteps.get);
    /* as the loading bar shows it: a live line with no engine to read is the recording */
    const recording = shownSteps(steps, status).live === 'skipped';
    return (
        <p
            className="demo-readout"
            aria-live="off"
            data-testid="live-status"
            data-readings={status.state === 'running' ? status.readings : undefined}
            data-phase={status.state === 'running' ? status.last?.phase : undefined}
            data-location={status.state === 'running' ? status.last?.locationId : undefined}
            data-heading={
                status.state === 'running' && status.last ? (status.last.heading ?? '') : undefined
            }
            data-position={
                status.state === 'running' && status.last
                    ? `${status.last.x},${status.last.y}`
                    : undefined
            }
        >
            {status.state === 'running' && 'The app is reading the game live.'}
            {recording && status.state === 'recorded' && 'The app shows a recording of the game.'}
            {status.state === 'failed' &&
                `The live reading stopped (${status.message}): the app shows the last thing it read, or the recording.`}
        </p>
    );
}
