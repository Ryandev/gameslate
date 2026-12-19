import { useEffect, useState } from 'react';

/** What the page says in the app's place while the map is built in the visitor's browser. */
export function MapBuildStatus(props: { error: string | null }) {
    const [seconds, setSeconds] = useState(0);
    useEffect(() => {
        if (props.error) return;
        const timer = setInterval(() => setSeconds(s => s + 1), 1000);
        return () => clearInterval(timer);
    }, [props.error]);
    return (
        <div className="demo-building" role="status" data-testid="map-build">
            {props.error ? (
                <p>The map could not be built, so the app is not shown: {props.error}</p>
            ) : (
                <p>
                    Building the map from the game's own files, in your browser… {seconds} s. It is
                    built here, on your device, and sent nowhere.
                </p>
            )}
        </div>
    );
}
