import type { JobStatus } from '@gameslate/sdk';
import { usePlugins } from './usePlugins.js';

/**
 * The PC's map build for `gameId`, while the Map has no map to show (MAP-45): the job the cog
 * shows, polled only while `wanted`. Running, or failed with nothing built (said until the next
 * build); a run where only some parts failed built maps, so the Map's own "no map of X was
 * built" says the rest. A build for another game, a finished one or none is null.
 */
export function useMapsJob(gameId: string | null, wanted: boolean): JobStatus | null {
    const job = usePlugins(wanted, false).data?.job;
    if (!wanted || !job || job.gameId !== gameId) return null;
    if (job.state === 'running') return job;
    return job.state === 'failed' && (job.built === 0 || job.error !== undefined) ? job : null;
}
