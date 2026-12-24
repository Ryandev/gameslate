import path from 'node:path';
import { REGISTRY_INPUT_NAME } from '@gameslate/sdk';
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
    from: Pick<AssetJob, 'inputs' | 'inputRoot' | 'checkedDirs' | 'pick' | 'partial'>;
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
