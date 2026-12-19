import { useEffect, useState } from 'react';
import { buildProgress, takingLonger } from './buildProgress.js';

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

const BUILDING =
    'Building the map in your browser: this can take up to a minute, longer on a phone. It is built here, on your device, and sent nowhere.';
const BUILDING_LONG =
    'Still building the map. This may take longer, especially on a phone. It is built here, on your device, and sent nowhere.';

/**
 * What the page shows in the app's place while the map is built in the visitor's browser: an
 * outline of the app (it cannot be used until its map exists), a plain warning, and a progress
 * bar. The region says it is busy; the warning is the one live message and changes once, past the
 * usual time. A failed build replaces the outline and the bar with the reason.
 */
export function MapBuildStatus(props: { error: string | null }) {
    const [seconds, setSeconds] = useState(0);
    useEffect(() => {
        if (props.error) return;
        const timer = setInterval(() => setSeconds(s => s + 1), 1000);
        return () => clearInterval(timer);
    }, [props.error]);
    const percent = Math.round(buildProgress(seconds) * 100);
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
            <div className="demo-building-note">
                <p role="status">{takingLonger(seconds) ? BUILDING_LONG : BUILDING}</p>
                {/* no aria-valuenow: the bar is an estimate, so to a screen reader it is indeterminate */}
                <div
                    className="demo-progress"
                    role="progressbar"
                    aria-label="Building the map"
                    data-progress={percent}
                >
                    <div className="demo-progress-fill" style={{ width: `${percent}%` }} />
                </div>
            </div>
        </div>
    );
}
