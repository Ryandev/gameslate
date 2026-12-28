import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLocalEnv } from '../tools/local-env.mjs';
import { clearInstalled, recordInstalled } from '../tools/demo-stamp.mjs';
import { installLocalPlugins, localPluginDirs } from '../tools/local-plugins.mjs';
import { unpackPreset } from '../tools/unpack-preset.mjs';

/*
 * Preset plugins that live in their own repositories (plugins.lock.json): downloads each pinned
 * release once into .cache/presets/, refuses it unless its sha256 matches the lock, and unpacks it
 * into dist/plugins/<id>/ with the daemon's zip reader (tools/unpack-preset.mjs). Then the plugins
 * built from local checkouts that GAMESLATE_LOCAL_PLUGINS names go over them
 * (tools/local-plugins.mjs). What it installed is recorded for the demo stamp
 * (tools/demo-stamp.mjs), which takes only a demo run on the pins' own releases.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'plugins.lock.json'), 'utf8'));
/* the gaming PC's runner fetches a remote demo's releases itself and names its folder here
 * (tools/remote-check-demo.mjs): the build there has no network */
const cache = process.env.GAMESLATE_PRESETS_DIR ?? path.join(root, '.cache/presets');
const outRoot = path.join(root, 'dist/plugins');
fs.mkdirSync(cache, { recursive: true });
clearInstalled(root);

const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

for (const preset of lock.plugins) {
    const zip = path.join(cache, `${preset.id}-${preset.version}.zip`);
    if (!fs.existsSync(zip) || sha256(zip) !== preset.sha256) {
        const response = await fetch(preset.url);
        if (!response.ok)
            throw new Error(`${preset.id} ${preset.version}: HTTP ${response.status}`);
        fs.writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
    }
    const actual = sha256(zip);
    if (actual !== preset.sha256) {
        fs.rmSync(zip);
        throw new Error(
            `${preset.id} ${preset.version}: sha256 ${actual}, the lock says ${preset.sha256}`,
        );
    }
    fs.mkdirSync(outRoot, { recursive: true });
    const out = unpackPreset(fs.readFileSync(zip), preset, outRoot);
    const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
    if (manifest.id !== preset.id || manifest.version !== preset.version) {
        throw new Error(`${preset.id}: the release holds ${manifest.id} ${manifest.version}`);
    }
    console.log(
        `Preset plugin ${preset.id} ${preset.version} (${preset.repo}) -> dist/plugins/${preset.id}/`,
    );
}

const localIds = installLocalPlugins(
    localPluginDirs(findLocalEnv('GAMESLATE_LOCAL_PLUGINS')),
    outRoot,
    line => console.log(line),
);
/* read from what is installed now, not from the folder it came from */
const localVersions = Object.fromEntries(
    localIds.map(id => [
        id,
        JSON.parse(fs.readFileSync(path.join(outRoot, id, 'manifest.json'), 'utf8')).version,
    ]),
);
recordInstalled(root, lock, localIds, localVersions);
