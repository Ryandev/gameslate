/*
 * Plugins built from local checkouts of their repositories, installed over the pinned presets:
 * `GAMESLATE_LOCAL_PLUGINS` (environment or `.env.local`) lists built plugin folders
 * (`<repo>/dist/<id>`), separated by `:`. For a plugin that isn't released yet, or one being
 * changed beside the core; `yarn build` copies each into dist/plugins/<id>/.
 */
import fs from 'node:fs';
import path from 'node:path';

/** The built plugin folders `value` names (none when unset). */
export const localPluginDirs = value => (value ? value.split(':').filter(Boolean) : []);

/* A link in a plugin's folder would let the daemon serve the file it leads to (security audit L6):
 * a build writes plain files, so one is refused, as a preset release's is. */
function refuseLinks(dir) {
    for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (entry.isSymbolicLink()) {
            const name = path.relative(dir, path.join(entry.parentPath, entry.name));
            throw new Error(`GAMESLATE_LOCAL_PLUGINS: ${dir} holds a symlink, ${name}: refused`);
        }
    }
}

/** Copies each built plugin folder into `outRoot/<id>/`, replacing what is there; returns the ids. */
export function installLocalPlugins(dirs, outRoot, log) {
    return dirs.map(dir => {
        const file = path.join(dir, 'manifest.json');
        if (!fs.existsSync(file)) {
            throw new Error(
                `GAMESLATE_LOCAL_PLUGINS: ${dir} has no manifest.json (build the plugin first)`,
            );
        }
        const { id, version } = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)) {
            throw new Error(`GAMESLATE_LOCAL_PLUGINS: ${file} has no valid id`);
        }
        refuseLinks(dir);
        const out = path.join(outRoot, id);
        fs.rmSync(out, { recursive: true, force: true });
        fs.cpSync(dir, out, { recursive: true });
        log(`Local plugin ${id} ${version} (${dir}) -> dist/plugins/${id}/, over any preset`);
        return id;
    });
}
