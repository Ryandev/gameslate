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

/**
 * A built plugin folder's id and version, and the real folder `at` (`dir` itself may be a link),
 * its manifest and files checked.
 */
export function readBuild(dir) {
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
    const at = fs.realpathSync(dir);
    refuseLinks(at);
    return { id, version, at };
}

/* a folder's plain files, relative to it, in order */
const filesIn = at =>
    fs
        .readdirSync(at, { recursive: true, withFileTypes: true })
        .filter(entry => !entry.isDirectory())
        .map(entry => path.relative(at, path.join(entry.parentPath, entry.name)))
        .sort();

/**
 * Why a run here wouldn't be over the builds `dirs` name: the first whose installed copy,
 * `<outRoot>/<id>`, isn't it file for file (`yarn build` hasn't run since); else undefined.
 */
export function notInstalled(dirs, outRoot) {
    for (const dir of dirs) {
        const { id, version, at } = readBuild(dir);
        const out = path.join(outRoot, id);
        const files = filesIn(at);
        const same =
            fs.existsSync(out) &&
            JSON.stringify(filesIn(out)) === JSON.stringify(files) &&
            files.every(f =>
                fs.readFileSync(path.join(at, f)).equals(fs.readFileSync(path.join(out, f))),
            );
        if (!same)
            return `dist/plugins/${id} here isn't the unreleased build of ${id} ${version} that GAMESLATE_LOCAL_PLUGINS names: build here first (yarn build, with the variable set)`;
    }
    return undefined;
}

/**
 * The built plugin folders as a remote demo sends them (remote-check-plugins.mjs): each folder's
 * files and nothing beside it, so only a `dist/<id>` is taken: a folder that merely holds a
 * manifest.json (a repo's `plugin/`) has more in it than its build. `{ builds, plugins, text }`:
 * each one's id and version, the files as they go, and the line that says them.
 */
export function packLocalPlugins(dirs) {
    const builds = [];
    const packed = dirs.map(dir => {
        const { id, version, at } = readBuild(dir);
        if (path.basename(at) !== id || path.basename(path.dirname(at)) !== 'dist')
            throw new Error(`GAMESLATE_LOCAL_PLUGINS: ${dir} isn't a dist/${id}: not sent`);
        builds.push({ id, version });
        const files = filesIn(at).map(file => ({
            path: file,
            base64: fs.readFileSync(path.join(at, file), 'base64'),
        }));
        return { id, files };
    });
    const text = JSON.stringify(packed);
    if (text.length > MAX_PLUGINS_BYTES)
        throw new Error(
            `GAMESLATE_LOCAL_PLUGINS: the builds are ${text.length} bytes to send, over ${MAX_PLUGINS_BYTES}`,
        );
    /* the PC's own rules, before anything is sent */
    return { builds, plugins: parsePlugins(text), text };
}

/** Copies each built plugin folder into `outRoot/<id>/`, replacing what is there; returns the ids. */
export function installLocalPlugins(dirs, outRoot, log) {
    return dirs.map(dir => {
        const { id, version, at } = readBuild(dir);
        const out = path.join(outRoot, id);
        fs.rmSync(out, { recursive: true, force: true });
        fs.cpSync(at, out, { recursive: true });
        log(`Local plugin ${id} ${version} (${dir}) -> dist/plugins/${id}/, over any preset`);
        return id;
    });
}
