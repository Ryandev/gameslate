import type { FileGrant, FileLine, JobStatus, PluginsResponse } from '@gameslate/sdk';
import { usePlugins, type PluginsApi } from './usePlugins.js';
import { mapsJobOf } from './useMapsJob.js';

/**
 * What the Map shows about building a game's maps while it has no map to show (MAP-45, MAP-82):
 * the PC's build, and the ask to let its plugin read the game's files when the player hasn't yet,
 * which is what holds the build the PC would otherwise start by itself on launch (MAP-80).
 */
export interface MapsAsk {
    lines: readonly FileLine[];
    grants: readonly FileGrant[];
    problem: string | null;
    /** records the yes (FILES-08), then starts the build; throws the PC's reason */
    allow: (grants: readonly FileGrant[]) => Promise<void>;
}

/* the ask for a game whose plugin builds maps but isn't allowed its files, or null */
function askFor(data: PluginsResponse, gameId: string, api: PluginsApi): MapsAsk | null {
    if (data.job?.state === 'running') return null;
    const plugin = data.plugins.find(p => p.games.some(g => g.id === gameId));
    const game = plugin?.games.find(g => g.id === gameId);
    const folder = game?.sources.find(s => !s.blocked)?.folder;
    if (!plugin || !game || folder === undefined) return null;
    if (!plugin.features.assets.on || plugin.files.accepted) return null;
    if (game.blocked || game.maps.state !== 'none') return null;
    const { lines, grants, problem } = plugin.files;
    return {
        lines,
        grants,
        problem,
        allow: async shown => {
            await api.acceptFiles(plugin.id, shown);
            await api.startJob(gameId, folder);
        },
    };
}

export function useMapsBuild(
    gameId: string | null,
    wanted: boolean,
): { job: JobStatus | null; ask: MapsAsk | null } {
    const api = usePlugins(wanted, false);
    const data = wanted ? api.data : null;
    const job = mapsJobOf(data?.job ?? null, gameId, wanted);
    return { job, ask: data && gameId !== null ? askFor(data, gameId, api) : null };
}
