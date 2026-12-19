import { useEffect, useState } from 'react';
import { buildProgress, takingLonger } from './buildProgress.js';

/** A dimmed outline of the app, so the page does not look empty while the map builds. */
function AppOutline() {
    return (
        <div className="demo-app-outline" inert aria-busy="true" data-testid="app-outline">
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

/**
 * What the page shows in the app's place while the map is built in the visitor's browser: a
 * dimmed, inert outline of the app (it cannot be used until its map exists), a plain warning, and
 * a progress bar. A failed build replaces the bar with the reason and the outline stays inert.
 */
export function MapBuildStatus(props: { error: string | null }) {
    const [seconds, setSeconds] = useState(0);
    useEffect(() => {
        if (props.error) return;
        const timer = setInterval(() => setSeconds(s => s + 1), 1000);
        return () => clearInterval(timer);
    }, [props.error]);
    const percent = Math.round(buildProgress(seconds) * 100);
    return (
        <div className="demo-building" role="status" data-testid="map-build">
            <AppOutline />
            {props.error ? (
                <p>The map could not be built, so the app is not shown: {props.error}</p>
            ) : (
                <div className="demo-building-note">
                    <p>
                        Building the map in your browser: this can take up to a minute, longer on a
                        phone. It is built here, on your device, and sent nowhere. {seconds} s.
                    </p>
                    <div
                        className="demo-progress"
                        role="progressbar"
                        aria-label="Building the map"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={percent}
                    >
                        <div className="demo-progress-fill" style={{ width: `${percent}%` }} />
                    </div>
                    {takingLonger(seconds) && (
                        <p className="demo-progress-late">This may take longer.</p>
                    )}
                </div>
            )}
        </div>
    );
}
