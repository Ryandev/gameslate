import fs from 'node:fs';
import path from 'node:path';
import { replaceFile, type ReplaceIo } from '../config/replace-file.js';
import { insideFolder, type ZipFile } from './zip.js';

/*
 * The folder moves behind installs, updates and rollbacks (layout in installer.ts). Each move that
 * can fail part-way puts back what it moved, so the version in use is never left in staging.
 */

export const PLUGINS_SUBDIR = 'plugins';
export const WORKING_SUBDIR = 'working';
const STAGING_SUBDIR = 'staging';

export const currentDir = (root: string, id: string) => path.join(root, PLUGINS_SUBDIR, id);
/** where the working version waits while its replacement loads (PLUGINS-09) */
export const workingDir = (root: string, id: string) => path.join(root, WORKING_SUBDIR, id);

/** The loader's `isHidden`: a found plugin is hidden when the player hid its id and it is a
 * preset (one added by URL, under `<root>/plugins/`, is never hidden). */
export function hiddenPresets(
    root: string,
    hidden: ReadonlySet<string>,
): (found: { manifest: { id: string }; dir: string }) => boolean {
    const installed = path.resolve(root, PLUGINS_SUBDIR);
    return c => hidden.has(c.manifest.id) && path.dirname(path.resolve(c.dir)) !== installed;
}

/** Unpacks a release's files into a fresh staging folder; returns the plugin's folder in it and
 * a cleanup that removes the staging folder. A failed unpack leaves nothing behind. */
export function unpackToStaging(
    root: string,
    files: readonly ZipFile[],
    id: string,
): { dir: string; cleanup: () => void } {
    const stagingRoot = path.join(root, STAGING_SUBDIR);
    fs.mkdirSync(stagingRoot, { recursive: true });
    const staging = fs.mkdtempSync(path.join(stagingRoot, `${id}-`));
    const cleanup = () => fs.rmSync(staging, { recursive: true, force: true });
    try {
        for (const file of files) {
            const target = insideFolder(staging, file.name);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, file.data, { mode: 0o644, flag: 'wx' });
        }
    } catch (e) {
        cleanup();
        throw e;
    }
    return { dir: path.join(staging, id), cleanup };
}

/** Makes `staged` the version in use. With `keep`, the version it replaces moves to the working
 * folder, to be put back if the new one doesn't load; returns whether one was kept. */
export function swapIn(
    root: string,
    staged: string,
    id: string,
    how: { keep: boolean; io?: ReplaceIo },
): boolean {
    const { keep, io = {} } = how;
    const current = currentDir(root, id);
    const kept = workingDir(root, id);
    const keeping = keep && fs.existsSync(current);
    if (keeping) {
        fs.rmSync(kept, { recursive: true, force: true });
        fs.mkdirSync(path.dirname(kept), { recursive: true });
        replaceFile(current, kept, io);
    } else fs.rmSync(current, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(current), { recursive: true });
    replaceFile(staged, current, io);
    return keeping;
}

/** Undoes `swapIn` after the new version failed to load: the working version is in use again. */
export function undoSwapIn(root: string, id: string, kept: boolean, io: ReplaceIo = {}): void {
    fs.rmSync(currentDir(root, id), { recursive: true, force: true });
    if (kept) replaceFile(workingDir(root, id), currentDir(root, id), io);
}

/** Deletes the working copy once the new version has loaded. */
export function dropWorkingCopy(root: string, id: string): void {
    fs.rmSync(workingDir(root, id), { recursive: true, force: true });
}

/** Deletes a plugin's folders: the version in use and any working copy. */
export function removeFolders(root: string, id: string): void {
    fs.rmSync(currentDir(root, id), { recursive: true, force: true });
    fs.rmSync(workingDir(root, id), { recursive: true, force: true });
}

/** Whether this version of the plugin is among those loaded, from the install folder. */
export function loadedFrom(
    loaded: ReadonlyArray<{ manifest: { id: string; version: string }; dir: string }>,
    root: string,
    manifest: { id: string; version: string },
): boolean {
    return loaded.some(
        p =>
            p.manifest.id === manifest.id &&
            p.manifest.version === manifest.version &&
            path.resolve(p.dir) === path.resolve(currentDir(root, manifest.id)),
    );
}
