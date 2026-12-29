import fs from 'node:fs';
import path from 'node:path';
import { openExtraction } from '@gameslate/sdk/assets-core';
import { BytesInputSet, loadQuickJs } from '@gameslate/sdk/host';
import { encodePng } from '@gameslate/sources';
import { stalePluginBuild } from '../assets/built-plugin.js';
import type { FsAssetStore, MemoryAssetStore } from '../assets/store.js';

/* The real Doom extractor over Freedoom 1, for the tests that run it (assets/freedoom-*.test.ts):
 * a file each, so the first map and the whole run go side by side. */

const ROOT = path.resolve(import.meta.dirname, '../../../..');
export const FIXTURE = path.join(ROOT, 'tools/fixtures/doom-freedoom');
export const PLUGIN = path.join(ROOT, 'dist/plugins/idtech1/assets.js');
/* Freedoom 0.13.0's freedoom1.wad (BSD): never committed; fetched and checked by sha256 in the
 * plugin's repo (scripts/fetch-freedoom.mjs). */
export const WAD = process.env.GAMESLATE_FREEDOOM1_WAD;
/* `yarn ui:demo` fetches Freedoom and sets this, so the check can't skip where a pin is made
 * (DEMO-57, #288): a missing file or plugin build then fails the tests instead. */
export const REQUIRED = process.env.GAMESLATE_REQUIRE_FREEDOOM1 === '1';
/* set by the same tool when the plugin tried is an unreleased build (REMOTE-35) */
const UNRELEASED = process.env.GAMESLATE_EXTRACTOR_VERSION;

export const SKIP_REAL = !REQUIRED && (!WAD || !fs.existsSync(PLUGIN));

/** Why the built plugin isn't the one to test, or null. */
export const staleBuild = () => stalePluginBuild(ROOT, 'idtech1', UNRELEASED);

export async function openFreedoom(gameId: string, store: MemoryAssetStore | FsAssetStore) {
    return openExtraction({
        quickJs: await loadQuickJs(),
        pluginId: 'idtech1',
        code: fs.readFileSync(PLUGIN, 'utf8'),
        gameId,
        inputs: new BytesInputSet([{ name: 'freedoom1.wad', bytes: fs.readFileSync(WAD ?? '') }]),
        pick: 'files',
        store,
        encoders: { png: encodePng, webp: null },
    });
}
