import type { JobStatus, PluginsResponse } from '@mabelguide/sdk';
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

/** The title of the other game whose maps the PC is building now, for a game with none built: the
 * PC builds one game at a time, so this one waits on it (MAP-578). Null when no build runs, when
 * it is this game's own (MAP-45), or when this game has maps. */
export function buildingForOther(
    data: PluginsResponse | null,
    gameId: string | null,
): string | null {
    const running = data?.job;
    if (!data || running?.state !== 'running' || running.gameId === gameId) return null;
    const games = data.plugins.flatMap(p => p.games);
    if (games.find(g => g.id === gameId)?.maps.state !== 'none') return null;
    return games.find(g => g.id === running.gameId)?.title ?? null;
}

/**
 * The PC's map build for `gameId`, while the Map has no map to show (MAP-45): the job the cog
 * shows, polled only while `wanted`.
 */
export function useMapsJob(gameId: string | null, wanted: boolean): JobStatus | null {
    return mapsJobOf(usePlugins(wanted, false).data?.job ?? null, gameId, wanted);
}
