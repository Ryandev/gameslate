import { useState } from 'react';
import type { JobStatus } from '@gameslate/sdk';
import type { AppModel } from '../hooks/useAppModel.js';
import { useMapsJob } from '../hooks/useMapsJob.js';
import { RebuildStripSlot } from './RebuildStrip.js';
import { buildFailureWhy, failureAfterWhy } from './buildFailure.js';

/**
 * The PC's map build in the notification area, on every tab (MAP-53): "Building maps: N of M" and
 * a bar of the same while the parts build, so the player's own level draws as soon as its part is
 * stored (MAP-51, MAP-52) and the rest shows here. Nothing before the run has listed its parts
 * (the Map's own words say the files are getting ready); when the build ends the toast goes, and
 * a build that failed says why until it is dismissed (the Map never carries the count: one count
 * on the page).
 */
export function MapsBuildToast({ job }: { job: JobStatus | null }) {
    const [dismissed, setDismissed] = useState<number | null>(null);
    if (!job) return null;
    if (job.state === 'running') {
        if (job.total === 0) return null;
        const count = `${job.done} of ${job.total}`;
        /* MAP-320: a gentle build says so, and that it is resting between parts */
        const text = job.gentle
            ? `Building slowly while you play: ${count}`
            : `Building maps: ${count}`;
        const shown = job.gentle && job.resting ? `${text} · resting` : text;
        return (
            <div
                className="maps-build-toast"
                data-testid="map-build-progress"
                data-done={job.done}
                data-total={job.total}
            >
                <p>{shown}</p>
                <div
                    className="map-build-bar"
                    role="progressbar"
                    aria-label="Building maps"
                    aria-valuemin={0}
                    aria-valuemax={job.total}
                    aria-valuenow={job.done}
                    aria-valuetext={text}
                >
                    <span style={{ width: `${Math.round((job.done / job.total) * 100)}%` }} />
                </div>
            </div>
        );
    }
    if (job.state !== 'failed' || dismissed === job.id) return null;
    return (
        <div className="maps-build-toast is-failed" role="status">
            <p>
                The maps could not be built: {buildFailureWhy(job)}
                {failureAfterWhy(job)}
            </p>
            <button
                type="button"
                className="host-switch-close"
                aria-label="Dismiss"
                onClick={() => setDismissed(job.id)}
            >
                ×
            </button>
        </div>
    );
}

/** The toast over the app's model: the build of the game on screen, when its maps are built here. */
export function MapsBuildToastSlot({
    m,
    mayChange,
}: {
    m: Pick<AppModel, 'gameId' | 'pack' | 'mapsOlderBy' | 'mapsOlderVersion' | 'shell'>;
    mayChange: boolean;
}) {
    const job = useMapsJob(m.gameId, m.pack?.buildsAssets === true);
    /* SHELL-54: the progress toast takes the rebuild one's place once a build is under way */
    if (job) return <MapsBuildToast job={job} />;
    return <RebuildStripSlot m={m} mayChange={mayChange} />;
}
