/*
 * Plugins built from local checkouts of their repositories, installed over the pinned presets:
 * `GAMESLATE_LOCAL_PLUGINS` (environment or `.env.local`) lists built plugin folders
 * (`<repo>/dist/<id>`), separated by `:`. For a plugin that isn't released yet, or one being
 * changed beside the core; `yarn build` copies each into dist/plugins/<id>/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { MAX_PLUGINS_BYTES, parsePlugins } from './remote-check-plugins.mjs';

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

/* a built plugin folder's id and version, its manifest and files checked */
function readBuild(dir) {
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
    return { id, version };
}

/**
 * The built plugin folders as a remote demo sends them (remote-check-plugins.mjs): each folder's
 * files and nothing beside it, so only a `dist/<id>` is taken: a folder that merely holds a
 * manifest.json (a repo's `plugin/`) has more in it than its build. `{ names, text }`.
 */
export function packLocalPlugins(dirs) {
    const names = [];
    const plugins = dirs.map(dir => {
        const { id, version } = readBuild(dir);
        const at = path.resolve(dir);
        if (path.basename(at) !== id || path.basename(path.dirname(at)) !== 'dist')
            throw new Error(`GAMESLATE_LOCAL_PLUGINS: ${dir} isn't a dist/${id}: not sent`);
        names.push(`${id} ${version}`);
        const files = fs
            .readdirSync(at, { recursive: true, withFileTypes: true })
            .filter(entry => !entry.isDirectory())
            .map(entry => path.join(entry.parentPath, entry.name));
        return {
            id,
            files: files.map(file => ({
                path: path.relative(at, file),
                base64: fs.readFileSync(file, 'base64'),
            })),
        };
    });
    const text = JSON.stringify(plugins);
    if (text.length > MAX_PLUGINS_BYTES)
        throw new Error(
            `GAMESLATE_LOCAL_PLUGINS: the builds are ${text.length} bytes to send, over ${MAX_PLUGINS_BYTES}`,
        );
    /* the PC's own rules, before anything is sent */
    parsePlugins(text);
    return { names, text };
}

/** Copies each built plugin folder into `outRoot/<id>/`, replacing what is there; returns the ids. */
export function installLocalPlugins(dirs, outRoot, log) {
    return dirs.map(dir => {
        const { id, version } = readBuild(dir);
        const out = path.join(outRoot, id);
        fs.rmSync(out, { recursive: true, force: true });
        fs.cpSync(dir, out, { recursive: true });
        log(`Local plugin ${id} ${version} (${dir}) -> dist/plugins/${id}/, over any preset`);
        return id;
    });
}
