import { useEffect, useState } from 'react';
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
function askFor(
    data: PluginsResponse,
    gameId: string,
    api: PluginsApi,
    onRefused: (reason: string | null) => void,
): MapsAsk | null {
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
            onRefused(null);
            await api.acceptFiles(plugin.id, shown);
            /* the ask is gone once the files are accepted: the reason is held for the Map (MAP-89) */
            await api.startJob(gameId, folder).catch((e: unknown) => {
                onRefused(e instanceof Error ? e.message : String(e));
            });
        },
    };
}

/** how long the Map looks every second after it opens, for a build the PC started at once (MAP-98) */
const EARLY_LOOK_MS = 10_000;

/** `mayChange`: this page may change plugins (PAIRING-16, 17); one that may not is offered no ask. */
export function useMapsBuild(
    gameId: string | null,
    wanted: boolean,
    mayChange: boolean,
): { job: JobStatus | null; ask: MapsAsk | null; refused: string | null } {
    const [early, setEarly] = useState(true);
    const [refused, setRefused] = useState<string | null>(null);
    useEffect(() => {
        setEarly(true);
        const timer = window.setTimeout(() => setEarly(false), EARLY_LOOK_MS);
        return () => window.clearTimeout(timer);
    }, [gameId]);
    const api = usePlugins(wanted, false, early ? 1000 : undefined);
    const data = wanted ? api.data : null;
    const job = mapsJobOf(data?.job ?? null, gameId, wanted);
    const ask = data && gameId !== null && mayChange ? askFor(data, gameId, api, setRefused) : null;
    return { job, ask, refused: job === null && mayChange ? refused : null };
}
