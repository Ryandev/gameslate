import type { JobStatus } from '@gameslate/sdk';
import { usePlugins } from './usePlugins.js';

/** The job to say where the map will be (MAP-45): running, or failed with nothing built (or with
 * a reason); a run where only some parts failed built maps, so the Map's own words say the rest. A
 * build for another game, a finished one or none is null. */
export function mapsJobOf(
    job: JobStatus | null,
    gameId: string | null,
    wanted: boolean,
): JobStatus | null {
    if (!wanted || !job || job.gameId !== gameId) return null;
    if (job.state === 'running') return job;
    return job.state === 'failed' && (job.built === 0 || job.error !== undefined) ? job : null;
}

/**
 * The PC's map build for `gameId`, while the Map has no map to show (MAP-45): the job the cog
 * shows, polled only while `wanted`.
 */
export function useMapsJob(gameId: string | null, wanted: boolean): JobStatus | null {
    return mapsJobOf(usePlugins(wanted, false).data?.job ?? null, gameId, wanted);
}
