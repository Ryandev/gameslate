import type { JobStatus, MapsBuilder, MapsBuilt } from '@mabelguide/sdk';
import {
    buildFailureWhy,
    failureAfterWhy,
    failureLines,
    failuresBeyondWhy,
} from '../banners/buildFailure.js';
import { olderMapsNote } from '../map/mapsCode.js';
import type { PluginGame } from '../settings/games-list.js';
import { checkedNothing } from '../settings/games-list.js';
import { jobSummary } from './PluginGameMaps.js';

/*
 * What a game's Maps block says besides its headline (SETTINGS-45, SETTINGS-141, MAP-119): that other
 * asset code built the maps, that the last build failed and why, and what a finished build left.
 * The running build is the bar at the top of Settings (NOTICE-08), not here.
 */

/** Only a `built` or `none` record can say its last run failed; `unknown` has no record to ask. */
export const lastBuildFailed = (maps: MapsBuilt): boolean =>
    maps.state !== 'unknown' && maps.lastBuildFailed === true;

/** What a finished build left: its summary, why it failed, and its notes. */
function JobResult(props: { job: JobStatus }) {
    const { job } = props;
    return (
        <div className="plugin-job" aria-live="polite">
            <div className="plugin-job-line">
                <span>{jobSummary(job)}</span>
            </div>
            {job.state === 'failed' && (
                <p className="plugin-job-note is-error">
                    The last build failed: {buildFailureWhy(job)}
                    {failureAfterWhy(job)}
                </p>
            )}
            {job.error && job.state !== 'failed' && (
                <p className="plugin-job-note is-error">{job.error}</p>
            )}
            {[
                ...job.notes,
                ...(job.state === 'failed' ? failuresBeyondWhy(job) : failureLines(job)),
            ].map(note => (
                <p key={note} className="plugin-job-note">
                    {note}
                </p>
            ))}
        </div>
    );
}

export function GameMapNotes(props: {
    game: PluginGame;
    installed: MapsBuilder;
    job: JobStatus | null;
}) {
    const { game } = props;
    const older = olderMapsNote(game.maps, props.installed);
    /* another game's job is not this game's (SETTINGS-141) */
    const ours = props.job?.gameId === game.id ? props.job : null;
    return (
        <>
            {older && <p className="plugin-job-note is-error">{older}</p>}
            {/* the record's word, so it outlives a restart; this game's failed job says it with its reason */}
            {lastBuildFailed(game.maps) && ours?.state !== 'failed' && (
                <p className="plugin-job-note is-error">The last build failed.</p>
            )}
            {/* a check that changed nothing is said once, in the Now row (SETTINGS-872) */}
            {ours && ours.state !== 'running' && !checkedNothing(ours) && <JobResult job={ours} />}
        </>
    );
}
