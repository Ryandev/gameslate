import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { isPluginByGame, type PluginManifest } from '@mabelguide/sdk';
import { LIVE_ENGINE_MAX_BYTES, loadQuickJs } from '@mabelguide/sdk/host';

/** The engines a plugin is loaded or checked in: its live code has the memory it will be opened with, so one
 * that couldn't be opened is refused here, before an update replaces a version that can (PLUGINLOAD-33).
 * The asset code, which a player's game doesn't run, is looked at in another. */
export async function loadEngines(
    manifest: PluginManifest,
): Promise<{ engine: QuickJSWASMModule; assetEngine?: QuickJSWASMModule }> {
    const assetEngine = manifest.assets ? { assetEngine: await loadQuickJs() } : {};
    /* a plugin by game tries every game in this one engine, where each opens in its own: the share
     * each game has (`OPEN_GAME_MEMORY_BYTES`) already keeps it below what an opening gives */
    const maximum = isPluginByGame(manifest) ? {} : { maxBytes: LIVE_ENGINE_MAX_BYTES };
    return { engine: await loadQuickJs(maximum), ...assetEngine };
}
