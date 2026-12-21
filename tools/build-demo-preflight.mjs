#!/usr/bin/env node
/**
 * The first step of `yarn build:demo` (DEMO-46): the plugin's build must be there before the web
 * app's demo build starts, which empties packages/web/dist-demo. Also run by build-demo.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_PLUGIN } from './demo-snapshot.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** the folder of the plugin's build: `GAMESLATE_DEMO_PLUGIN_DIR`, else `yarn build`'s */
export const demoPluginDir = (root, env = process.env) =>
    env.GAMESLATE_DEMO_PLUGIN_DIR ?? path.join(root, `dist/plugins/${DEMO_PLUGIN}`);

export function assertPluginBuilt(root, pluginDir, env = process.env) {
    const assets = path.join(pluginDir, 'assets.js');
    if (fs.existsSync(assets)) return;
    // a folder named by the env var may sit anywhere: show it as given, not relative to the root
    const shown = env.GAMESLATE_DEMO_PLUGIN_DIR ? assets : path.relative(root, assets) || assets;
    throw new Error(
        env.GAMESLATE_DEMO_PLUGIN_DIR
            ? `${shown} is missing: GAMESLATE_DEMO_PLUGIN_DIR names a folder without the plugin's build`
            : `${shown} is missing: run yarn build first`,
    );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    assertPluginBuilt(ROOT, demoPluginDir(ROOT));
}
