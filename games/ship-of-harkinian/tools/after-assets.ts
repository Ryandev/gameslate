import os from 'node:os';
import path from 'node:path';
import type { AfterAssetsContext } from '@gameslate/sdk/plugin';
import { OOT_SCENE_KEYS } from '../../zelda/tools/data/scene-keys.js';
import type { LocMap } from './build.js';
import { writeCheckNotes } from './notes.js';

const CACHE_ROOT = path.join(os.homedir(), '.local/share/gameslate/cache');

/** Every registry location and the scene that renders it, in the renderer's order. */
export const OOT_LOC_MAP: LocMap = new Map(Object.entries(OOT_SCENE_KEYS));

/**
 * check-notes.json from SoH's own randomizer data, built on the player's PC after the assets
 * (data-licensing.md). Notes are optional: without them pins show their plain labels, so a failed
 * download is reported and the built assets are kept, rather than failing the extraction.
 * `GAMESLATE_SOH_SRC` points at a local SoH checkout instead of the pinned download.
 */
export async function writeCheckNotesAfterAssets(
    ctx: AfterAssetsContext,
    opts: { sohSrc?: string; cacheRoot?: string; locMap?: LocMap } = {},
): Promise<void> {
    try {
        await writeCheckNotes({
            outDir: ctx.outDir,
            locMap: opts.locMap ?? OOT_LOC_MAP,
            cacheRoot: opts.cacheRoot ?? CACHE_ROOT,
            sohSrc: opts.sohSrc ?? process.env.GAMESLATE_SOH_SRC,
        });
    } catch (e) {
        console.log(`[check-notes] Skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
}
