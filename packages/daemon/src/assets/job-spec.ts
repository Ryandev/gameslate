import path from 'node:path';
import { REGISTRY_INPUT_NAME, type JobStatus } from '@mabelguide/sdk';
import { recordEnded } from './build-record.js';
import type { AssetJob } from './job.js';
import type { GameAssets } from '../plugins/loader.js';

/* An extraction job's spec, as the cog (plugin-control.ts) and `extract-assets` both build it. */

/** The game's registry manifest as an extraction input, when its plugin carries one: renders
 * must line up with the maps and pins the web app shows. */
export function registryInputsFor(
    registry: ReadonlyMap<string, string>,
    gameId: string,
): Array<{ path: string; name: string }> {
    const root = registry.get(gameId);
    return root
        ? [
              {
                  path: path.join(root, 'games', gameId, 'manifest.json'),
                  name: REGISTRY_INPUT_NAME,
              },
          ]
        : [];
}

/** An extraction job for one game, as the cog and `extract-assets` both start it. */
export function assetJobFor(o: {
    coreVersion: string;
    gameId: string;
    assets: GameAssets;
    registry: ReadonlyMap<string, string>;
    from: Pick<AssetJob, 'inputs' | 'inputRoot' | 'checkedDirs' | 'pick' | 'partial' | 'onlyParts'>;
    downloaded: ReadonlyArray<{ path: string; name: string }>;
    outDir: string;
    /** the place the player is in now, whose part is built first (MAP-51) */
    firstLocation?: string | null;
}): AssetJob {
    return {
        coreVersion: o.coreVersion,
        pluginId: o.assets.pluginId,
        gameId: o.gameId,
        code: o.assets.code,
        assetCode: o.assets.assetCode,
        wasm: o.assets.wasm,
        pinCategories: o.assets.pinCategories,
        ...o.from,
        namedInputs: [...registryInputsFor(o.registry, o.gameId), ...o.downloaded],
        outDir: o.outDir,
        ...(o.firstLocation ? { firstLocation: o.firstLocation } : {}),
    };
}

/** A job's status as it starts: running, with nothing listed yet. */
export function startedStatus(id: number, gameId: string, folder: string): JobStatus {
    return {
        id,
        gameId,
        folder,
        state: 'running',
        total: 0,
        done: 0,
        built: 0,
        upToDate: 0,
        failed: 0,
        notes: [],
        failures: [],
    };
}

/** A run that ended without a record of its own (cancelled or failed before its worker began)
 * still keeps its outcome, so the PC does not start it again by itself (MAP-81). */
export function keepOutcome(
    spec: AssetJob,
    state: JobStatus['state'],
    log: (line: string) => void,
): 'kept' | 'not kept' | 'nothing to keep' {
    if (state !== 'failed' && state !== 'cancelled') return 'nothing to keep';
    try {
        recordEnded(spec.outDir, state, spec.assetCode);
        return 'kept';
    } catch (e) {
        /* Reported: the outcome could not be kept; the log says it, the job's own state stands,
         * and the caller keeps it in memory for as long as Mabel runs (MAP-105) */
        log(`[maps] could not keep how ${spec.gameId}'s build ended: ${String(e)}`);
        return 'not kept';
    }
}
