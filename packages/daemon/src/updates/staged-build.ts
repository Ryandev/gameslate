import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
    addedPermissions,
    ASK_NAME_MAX_CHARS,
    ASK_WANT_MAX_CHARS,
    ASK_WANTS_MAX,
    fileGrantPermissions,
    pluginFileGrants,
    PluginManifestSchema,
    pluginPermissions,
    SDK_API,
    type PluginAsk,
    type PluginManifest,
    type PluginPermission,
} from '@gameslate/sdk';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
import { addedHere } from '../config/permissions-here.js';
import { insideFolder, readZip, type ZipLimits } from '../install/zip.js';
import { sha256Hex, UpdateRefused, type UpdateManifest } from './signed-files.js';

/*
 * A downloaded tester zip, checked against its signed manifest in memory, compared with the
 * running build's plugins, and only then written to update/next (docs/specs/updates.md,
 * UPDATES-11, 14). Nothing from the zip is written before every check passed.
 */

const ZIP_LIMITS: ZipLimits = {
    maxEntries: 20_000,
    maxEntryBytes: 256 * 1024 * 1024,
    maxTotalBytes: 1024 * 1024 * 1024,
};

/** What the launcher swaps in: the zip's `app/`, written whole to `update/next`. */
export const NEXT_DIR = 'next';
const APP_PREFIX = 'app/';
const PLUGINS_PREFIX = 'app/plugins/';
const INCOMING_PREFIX = 'incoming-';

/** The permission a plugin is shown with when the running GameSlate can't read its manifest. */
export const UNREADABLE_ASK =
    'Everything its new version asks for: this version of GameSlate can’t read its manifest';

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

/** A plugin of the new build: its manifest, or null when the running core can't read it all. */
export interface IncomingPlugin {
    id: string;
    name: string;
    manifest: PluginManifest | null;
}

const IdAndVersion = z.object({ id: z.string(), version: z.string() });

function parseJson(data: Buffer): unknown {
    try {
        return JSON.parse(data.toString('utf8'));
    } catch {
        /* Recovered: unparseable data yields undefined, which the caller's schema check refuses */
        return undefined;
    }
}

/** The new build's plugins, refused unless they are exactly the manifest's lock (ids and
 * versions). A manifest the running core's strict schema refuses, or of a newer contract, is
 * kept as unreadable: it asks for everything (UPDATES-14). */
export function incomingPlugins(
    files: ReadonlyMap<string, Buffer>,
    manifest: UpdateManifest,
): IncomingPlugin[] {
    const ids = new Set<string>();
    for (const name of files.keys())
        if (name.startsWith(PLUGINS_PREFIX))
            ids.add(name.slice(PLUGINS_PREFIX.length).split('/')[0] ?? '');
    const lock = new Map(manifest.plugins.map(p => [p.id, p.version]));
    if (ids.size !== lock.size) throw new UpdateRefused('plugins-mismatch');
    return [...ids].map(id => {
        const raw = parseJson(files.get(`${PLUGINS_PREFIX}${id}/manifest.json`) ?? Buffer.alloc(0));
        const named = IdAndVersion.safeParse(raw);
        if (!named.success || named.data.id !== id || lock.get(id) !== named.data.version)
            throw new UpdateRefused('plugins-mismatch');
        const parsed = PluginManifestSchema.safeParse(raw);
        const readable = parsed.success && parsed.data.sdkApi <= SDK_API;
        return {
            id,
            name: parsed.success ? parsed.data.name : id,
            manifest: readable ? parsed.data : null,
        };
    });
}

/* what a plugin may do, its file grants one a line (FILES-10): a build that adds a grant lists
 * it, which its first map build asks for again (FILES-09: only the cog's yes records it) */
const permissionsOf = (manifest: PluginManifest): PluginPermission[] => [
    ...pluginPermissions(manifest, PERMISSION_CONTEXT),
    ...fileGrantPermissions(pluginFileGrants(manifest)),
];

/** The permissions of the running build's plugins (`app/plugins/*`), hidden ones included: what
 * the tester accepted. Throws when one can't be read: it is the core's own install. */
export function installedPermissions(pluginsDir: string): Map<string, PluginPermission[]> {
    const out = new Map<string, PluginPermission[]>();
    for (const entry of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const file = path.join(pluginsDir, entry.name, 'manifest.json');
        const manifest = PluginManifestSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
        out.set(manifest.id, permissionsOf(manifest));
    }
    return out;
}

/** The new build's plugins that ask for more than the installed build's copy did, or are new,
 * each with what it asks for in the cog's words (UPDATES-14). */
export function pluginsAsking(
    installed: ReadonlyMap<string, readonly PluginPermission[]>,
    incoming: readonly IncomingPlugin[],
): PluginAsk[] {
    const asks: PluginAsk[] = [];
    for (const plugin of incoming) {
        const had = installed.get(plugin.id);
        if (!plugin.manifest) {
            asks.push(askOf(plugin.id, plugin.name, [UNREADABLE_ASK]));
            continue;
        }
        const wants = permissionsOf(plugin.manifest);
        const added = had
            ? [
                  ...addedHere(had, plugin.manifest),
                  ...addedPermissions(had, fileGrantPermissions(pluginFileGrants(plugin.manifest))),
              ]
            : wants;
        if (!had || added.length > 0)
            asks.push(
                askOf(
                    plugin.id,
                    plugin.name,
                    added.map(p => p.label),
                ),
            );
    }
    return asks;
}

const clip = (text: string, max: number): string =>
    text.length > max ? `${text.slice(0, max - 1)}\u2026` : text;

/** One plugin's ask within the record's bounds: a long name or label clipped, a long list's
 * rest counted in its last line, so the tester still sees how much it asks for. */
export function askOf(id: string, name: string, labels: readonly string[]): PluginAsk {
    const shown =
        labels.length > ASK_WANTS_MAX
            ? [
                  ...labels.slice(0, ASK_WANTS_MAX - 1),
                  `and ${labels.length - ASK_WANTS_MAX + 1} more`,
              ]
            : labels;
    return {
        id,
        name: clip(name, ASK_NAME_MAX_CHARS),
        wants: shown.map(w => clip(w, ASK_WANT_MAX_CHARS)),
    };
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
