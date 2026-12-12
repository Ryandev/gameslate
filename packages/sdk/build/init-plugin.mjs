import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * Scaffolds a new plugin repository from template/: a working example plugin, a test that runs
 * its built bundle in the core's own sandbox, CI, and the build/validate scripts.
 */

const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../template');
const ID = /^[a-z0-9][a-z0-9-]*$/;
/* files whose leading dot npm would drop from the package, renamed on the way out */
const DOTFILES = new Map([
    ['gitignore', '.gitignore'],
    /* the machine settings the repo's tools and tests read, with made-up values */
    ['env.local.example', '.env.local.example'],
    ['github', '.github'],
    /* the agent skills for building and verifying the plugin, and the rules they cite */
    ['claude', '.claude'],
    /* the pre-commit hook, which postinstall points git at */
    ['githooks', '.githooks'],
]);
/* git runs a hook only when it is executable, and npm may not keep the bit: hooks are always 0755 */
const EXECUTABLE_DIRS = new Set(['githooks']);

function copy(from, to, fill, executable = false) {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        const src = path.join(from, entry.name);
        const dest = path.join(to, DOTFILES.get(entry.name) ?? entry.name);
        if (entry.isDirectory()) {
            fs.mkdirSync(dest, { recursive: true });
            copy(src, dest, fill, executable || EXECUTABLE_DIRS.has(entry.name));
        } else {
            fs.writeFileSync(dest, fill(fs.readFileSync(src, 'utf8')));
            if (executable) fs.chmodSync(dest, 0o755);
        }
    }
}

/**
 * Writes a new plugin into `dir` (which must not exist or be empty). `sdkApi` and `sdkVersion`
 * are this sdk's; `coreVersion` the GameSlate version it's built and tested for.
 */
export function initPlugin({ dir, id, name, sdkApi, sdkVersion, coreVersion }) {
    if (!ID.test(id)) throw new Error(`plugin ids are lower-case words and dashes, not "${id}"`);
    if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) throw new Error(`${dir} isn't empty`);
    fs.mkdirSync(dir, { recursive: true });
    const values = { id, name, sdkVersion, coreVersion };
    copy(TEMPLATE, dir, text => text.replace(/\{\{(\w+)\}\}/g, (m, key) => values[key] ?? m));
    /* the manifest stays valid JSON in the template; the contract version is a number */
    const manifestFile = path.join(dir, 'plugin/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    fs.writeFileSync(manifestFile, `${JSON.stringify({ ...manifest, sdkApi }, null, 2)}\n`);
}
