import { useSyncExternalStore } from 'react';
import { engineBridge } from './engineBridge.js';

/** Where the app's numbers come from right now: said on the page, so a failed reading is not silent. */
export function LiveStatusLine() {
    const status = useSyncExternalStore(engineBridge.subscribe, engineBridge.status);
    return (
        <p className="demo-readout" aria-live="off" data-testid="live-status">
            {status.state === 'running' && 'The app is reading the game live.'}
            {status.state === 'recorded' && 'The app shows a recording of the game.'}
            {status.state === 'failed' &&
                `The live reading did not start (${status.message}): the app shows a recording.`}
        </p>
    );
}
