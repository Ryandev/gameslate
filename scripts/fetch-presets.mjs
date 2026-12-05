import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLocalEnv } from '../tools/local-env.mjs';
import { installLocalPlugins, localPluginDirs } from '../tools/local-plugins.mjs';

/*
 * Preset plugins that live in their own repositories (plugins.lock.json): downloads each pinned
 * release once into .cache/presets/, refuses it unless its sha256 matches the lock, and unpacks it
 * into dist/plugins/<id>/. Then the plugins built from local checkouts that
 * GAMESLATE_LOCAL_PLUGINS names go over them (tools/local-plugins.mjs).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'plugins.lock.json'), 'utf8'));
const cache = path.join(root, '.cache/presets');
const outRoot = path.join(root, 'dist/plugins');
fs.mkdirSync(cache, { recursive: true });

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
    const out = path.join(outRoot, preset.id);
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(outRoot, { recursive: true });
    execFileSync('unzip', ['-q', '-o', zip, '-d', outRoot]);
    const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
    if (manifest.id !== preset.id || manifest.version !== preset.version) {
        throw new Error(`${preset.id}: the release holds ${manifest.id} ${manifest.version}`);
    }
    console.log(
        `Preset plugin ${preset.id} ${preset.version} (${preset.repo}) -> dist/plugins/${preset.id}/`,
    );
}

installLocalPlugins(localPluginDirs(findLocalEnv('GAMESLATE_LOCAL_PLUGINS')), outRoot, line =>
    console.log(line),
);
