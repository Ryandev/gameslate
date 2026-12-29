import debug from 'debug';
import { retryDelayMs } from '../session/retryDelay.js';
import { loadMeshAndAtlas, type ParsedMeshData } from './mesh-gl.js';

const log = debug('gameslate:map');

export interface MeshAddress {
    gameId: string;
    layerId: string;
    assetRev: string;
    imageExt: 'webp' | 'png';
}

/** Why a floor's mesh isn't here: the PC didn't give it (asked again), or its file is damaged. */
export type MeshProblem = 'not-loaded' | 'unreadable';

/**
 * Loads a floor's mesh and picture, asking again until the PC gives them (MAP-585): one lost
 * request used to leave the floor blank for as long as it was shown. Returns what stops it.
 */
export function keepLoadingMesh(
    at: MeshAddress,
    on: { loaded: (data: ParsedMeshData) => void; problem?: (problem: MeshProblem) => void },
): () => void {
    let stopped = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async (): Promise<void> => {
        try {
            const data = await loadMeshAndAtlas(at.gameId, at.layerId, at.assetRev, at.imageExt);
            if (stopped) return;
            if (data) return on.loaded(data);
            failures += 1;
            log('mesh not loaded for %s, try %d', at.layerId, failures);
            on.problem?.('not-loaded');
            /* safe to drop: ask recovers from every failure itself */
            timer = setTimeout(() => void ask(), retryDelayMs(failures));
        } catch (e) {
            /* Recovered: the file came and is no mesh, so asking again gives the same: it is said */
            log('mesh unreadable for %s: %O', at.layerId, e);
            if (!stopped) on.problem?.('unreadable');
        }
    };
    /* safe to drop: as above */
    void ask();
    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}
