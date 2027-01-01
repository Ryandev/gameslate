/*
 * The index of known plugins the core carries (SETTINGS-86 to 88): each pin of plugins.lock.json
 * with the manifest of the release it pins (tests/fixtures/plugin-manifests/), written to
 * packages/daemon/src/install/known-plugins.json. The core installs a known plugin from this and
 * nothing else; no plugin code is in it. `tools/pin-plugin.mjs` rewrites it with its pins, and
 * tests/known-plugins.test.ts fails when the file is not what this makes of the lock.
 *
 *   node tools/known-plugins-index.mjs        regenerate the index
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const INDEX_FILE = path.join(ROOT, 'packages/daemon/src/install/known-plugins.json');
const LOCK = path.join(ROOT, 'plugins.lock.json');
const COPIES = path.join(ROOT, 'tests/fixtures/plugin-manifests');

/** The text of the index for `lock`'s pins; `manifestOf(id)` is the pinned release's manifest. */
export function indexText(lock, manifestOf) {
    const plugins = lock.plugins.map(pin => {
        const manifest = manifestOf(pin.id);
        if (manifest.id !== pin.id || manifest.version !== pin.version)
            throw new Error(
                `${pin.id}: the manifest copy is ${manifest.id} ${manifest.version}, the lock pins ${pin.version}`,
            );
        return {
            id: pin.id,
            repo: pin.repo,
            version: pin.version,
            url: pin.url,
            sha256: pin.sha256,
            manifest,
            ...(pin.withdrawn ? { withdrawn: pin.withdrawn } : {}),
        };
    });
    return `${JSON.stringify({ plugins }, null, 4)}\n`;
}

export function writeIndex() {
    const lock = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
    const text = indexText(lock, id =>
        JSON.parse(fs.readFileSync(path.join(COPIES, `${id}.json`), 'utf8')),
    );
    fs.writeFileSync(INDEX_FILE, text);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeIndex();
