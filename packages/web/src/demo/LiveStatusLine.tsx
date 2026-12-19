import { useSyncExternalStore } from 'react';
import { engineBridge } from './engineBridge.js';

/** Where the app's numbers come from right now: said on the page, so a failed reading is not silent. */
export function LiveStatusLine() {
    const status = useSyncExternalStore(engineBridge.subscribe, engineBridge.status);
    return (
        <p
            className="demo-readout"
            aria-live="off"
            data-testid="live-status"
            data-readings={status.state === 'running' ? status.readings : undefined}
            data-location={status.state === 'running' ? status.last?.locationId : undefined}
            data-position={
                status.state === 'running' && status.last
                    ? `${status.last.x},${status.last.y}`
                    : undefined
            }
        >
            {status.state === 'running' && 'The app is reading the game live.'}
            {status.state === 'recorded' && 'The app shows a recording of the game.'}
            {status.state === 'failed' &&
                `The live reading stopped (${status.message}): the app shows the last thing it read, or the recording.`}
        </p>
    );
}
