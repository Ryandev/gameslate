import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { insideFolder, readZip, type ZipLimits } from '../install/zip.js';
import { sha256Hex, UpdateRefused, type UpdateManifest } from './signed-files.js';

/*
 * A downloaded tester zip, checked against its signed manifest in memory, and only then written
 * to update/next (docs/specs/updates.md, UPDATES-11). A build holds no plugin (PLUGINS-71), so
 * nothing about plugins is compared. Nothing from the zip is written before every check passed.
 */

const ZIP_LIMITS: ZipLimits = {
    maxEntries: 20_000,
    maxEntryBytes: 256 * 1024 * 1024,
    maxTotalBytes: 1024 * 1024 * 1024,
};

/** What the launcher swaps in: the zip's `app/`, written whole to `update/next`. */
export const NEXT_DIR = 'next';
const APP_PREFIX = 'app/';
const INCOMING_PREFIX = 'incoming-';

/** The zip's files by their path inside `GameSlate-<version>/`, each the manifest's to the byte;
 * refused unless the zip and its files are exactly the ones the manifest names. */
export function checkZip(zip: Buffer, manifest: UpdateManifest): Map<string, Buffer> {
    if (zip.length !== manifest.zip.size || sha256Hex(zip) !== manifest.zip.sha256)
        throw new UpdateRefused('zip-mismatch');
    let entries;
    try {
        entries = readZip(zip, ZIP_LIMITS);
    } catch {
        throw new UpdateRefused('zip-mismatch');
    }
    const root = `GameSlate-${manifest.version}/`;
    const files = new Map<string, Buffer>();
    for (const e of entries) {
        if (!e.name.startsWith(root)) throw new UpdateRefused('files-mismatch');
        files.set(e.name.slice(root.length), e.data);
    }
    if (files.size !== manifest.files.length) throw new UpdateRefused('files-mismatch');
    for (const f of manifest.files) {
        const data = files.get(f.path);
        if (!data || data.length !== f.size || sha256Hex(data) !== f.sha256)
            throw new UpdateRefused('files-mismatch');
    }
    return files;
}

/** Writes the zip's `app/` to a new folder under `updateDir`, then renames it to `next`,
 * replacing a staged build only once the new one is whole. */
export function stageBuild(updateDir: string, files: ReadonlyMap<string, Buffer>): void {
    fs.mkdirSync(updateDir, { recursive: true });
    const incoming = fs.mkdtempSync(path.join(updateDir, INCOMING_PREFIX));
    try {
        for (const [name, data] of files) {
            if (!name.startsWith(APP_PREFIX)) continue;
            const target = insideFolder(incoming, name.slice(APP_PREFIX.length));
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, data, { flag: 'wx' });
        }
        const next = path.join(updateDir, NEXT_DIR);
        fs.rmSync(next, { recursive: true, force: true });
        fs.renameSync(incoming, next);
    } catch (e) {
        fs.rmSync(incoming, { recursive: true, force: true });
        throw e;
    }
}

/** Removes half-written folders a stopped daemon left under `updateDir`. */
export function removeLeftovers(updateDir: string): void {
    if (!fs.existsSync(updateDir)) return;
    for (const entry of fs.readdirSync(updateDir, { withFileTypes: true }))
        if (entry.isDirectory() && entry.name.startsWith(INCOMING_PREFIX))
            fs.rmSync(path.join(updateDir, entry.name), { recursive: true, force: true });
}

/** Takes the staged build out of the launcher's reach in one rename, to a leftover's name that
 * the next `removeLeftovers` deletes: a removal stopped half-way (a file the disk won't let go
 * of) would leave a part of a build in update/next for the launcher to swap in. Throws, with
 * update/next as it was, when the rename is refused. */
export function unstage(updateDir: string): void {
    const next = path.join(updateDir, NEXT_DIR);
    if (!fs.existsSync(next)) return;
    fs.renameSync(next, path.join(updateDir, `${INCOMING_PREFIX}gone-${randomUUID()}`));
}

/** Removes the staged build. */
export function removeStaged(updateDir: string): void {
    unstage(updateDir);
    removeLeftovers(updateDir);
}

/** Whether a staged build is there. */
export const hasStaged = (updateDir: string): boolean =>
    fs.existsSync(path.join(updateDir, NEXT_DIR, 'gameslate.mjs'));
