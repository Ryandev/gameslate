import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEMO_OLDER_MAPS } from './demo-games.mjs';
import { writeDemoCloseUps } from './make-demo-closeups.mjs';

/* packages/daemon/src/assets/build-record.ts `assetCodeHash`, the same way */
export function assetCodeHash(manifest) {
    const modules = (manifest.wasm ?? []).map(w => `${w.file}:${w.sha256}`).sort();
    return createHash('sha256')
        .update(JSON.stringify([manifest.assets.sha256, modules]))
        .digest('hex');
}

/* The record the daemon keeps beside built maps (packages/daemon/src/assets/build-record.ts),
 * naming the asset code that built them: the installed plugin's, or an older version's for the
 * games in DEMO_OLDER_MAPS. A copy of its format: if the two drift, `yarn ui:demo` fails, as the
 * Map then shows the notice for a game it shouldn't (tools/ui-check-maps-build.mjs). */
export function writeBuildRecord(root, outDir, game) {
    const pluginsDir = path.join(root, 'dist/plugins');
    const manifest = fs
        .readdirSync(pluginsDir)
        .map(id => JSON.parse(fs.readFileSync(path.join(pluginsDir, id, 'manifest.json'), 'utf8')))
        .find(m => m.games.some(g => g.id === game));
    if (!manifest?.assets) throw new Error(`no plugin in dist/plugins builds maps for ${game}`);
    const older = DEMO_OLDER_MAPS[game];
    const builtWith = {
        pluginId: manifest.id,
        name: manifest.name,
        version: older ?? manifest.version,
        sha256: older ? '0'.repeat(64) : assetCodeHash(manifest),
    };
    const record = { schemaVersion: 1, builtAt: new Date().toISOString(), builtWith };
    fs.writeFileSync(path.join(outDir, '.last-build.json'), JSON.stringify(record));
    /* the pictures a build would have made that are not committed: the made-up close rooms (MAP-620) */
    writeDemoCloseUps(game, path.join(outDir, 'maps'));
}
