import { z } from 'zod';
import {
    compareVersions,
    fileLines,
    guard,
    guardNotNull,
    type InstalledInfo,
    minSdkProblem,
    PluginIdSchema,
    PluginManifestSchema,
    PluginVersionSchema,
    pluginFileGrants,
    pluginPermissions,
    Sha256Schema,
    type KnownPlugin,
    type PluginManifest,
    type PluginPermission,
} from '@mabelguide/sdk';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
import { addedHere } from '../config/permissions-here.js';
import indexFile from './known-plugins.json' with { type: 'json' };

/*
 * The core's index of known plugins (docs/specs/settings.md, SETTINGS-86 to 88): each plugin
 * release the core pins, with the pinned release's manifest. It holds no plugin code. What
 * Settings → Plugins asks before an install, and what an install may fetch, come from here and
 * from nowhere on the network. tools/known-plugins-index.mjs makes the file from
 * plugins.lock.json; tests/known-plugins.test.ts fails when they differ.
 */

/* owner/name as GitHub writes them: nothing that could add a query, a fragment or a path */
export const RepoSchema = z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/, 'owner/name')
    .refine(r => r.split('/').every(part => !/^\.+$/.test(part)), 'owner/name, not . or ..');

/* the fields of an index entry, which a signed list's entry shares (PLUGINS-15) */
export const KnownEntryFieldsSchema = z.object({
    id: PluginIdSchema,
    repo: RepoSchema,
    version: z.string(),
    url: z.string(),
    sha256: Sha256Schema,
    manifest: PluginManifestSchema,
});

/** The zip of a release in its repository (SETTINGS-87's shape), made by the core. */
export const releaseZipUrl = (repo: string, id: string, version: string): string =>
    `https://github.com/${repo}/releases/download/v${version}/${id}-${version}.zip`;

/** The link of an index plugin's newest manifest, made by the core from the index (PLUGINS-97). */
export const latestManifestUrl = (repo: string): string =>
    `https://github.com/${repo}/releases/latest/download/manifest.json`;

/** The index entry whose manifest link is `url` (repositories compare without case, as GitHub's do). */
export const knownEntryForLink = (
    url: string,
    list: readonly KnownEntry[] = KNOWN_PLUGINS,
): KnownEntry | undefined =>
    list.find(k => latestManifestUrl(k.repo).toLowerCase() === url.toLowerCase());

/* the shape SETTINGS-86, 87 name, held at runtime as well as by the build's test */
export const namesItsOwnRelease = (k: z.infer<typeof KnownEntryFieldsSchema>): boolean =>
    k.manifest.id === k.id &&
    k.manifest.version === k.version &&
    k.url === releaseZipUrl(k.repo, k.id, k.version);
export const OWN_RELEASE_MESSAGE = 'a known plugin names its own id, version and release zip';

/* What the core takes back (PLUGINS-99): versions and zip hashes of this plugin that are not
 * loaded and never offered. Read strictly: one more key is refused. */
export const WithdrawnSchema = z
    .object({ versions: z.array(PluginVersionSchema), sha256: z.array(Sha256Schema) })
    .strict();

export const KnownEntrySchema = KnownEntryFieldsSchema.extend({
    withdrawn: WithdrawnSchema.optional(),
})
    .refine(namesItsOwnRelease, OWN_RELEASE_MESSAGE)
    .refine(
        k => !isWithdrawn(k, { version: k.version, sha256: k.sha256 }),
        'a known plugin does not withdraw its own pin',
    );
export type KnownEntry = z.infer<typeof KnownEntrySchema>;

/* 1.0.0, 01.0.0 and 1.0.00 are one version to the sdk's comparison, so to this one too */
const DIGITS = /^\d+\.\d+\.\d+$/;
const numbers = (v: string) => v.split('.').map(Number).join('.');
const sameVersion = (a: string, b: string): boolean =>
    a === b || (DIGITS.test(a) && DIGITS.test(b) && numbers(a) === numbers(b));

/** Whether the index takes this version or this zip back (PLUGINS-99). A hash is judged only when
 * one is given: a manifest read from a link has the zip's hash, an install record too. */
export function isWithdrawn(
    entry: { withdrawn?: z.infer<typeof WithdrawnSchema> | undefined } | undefined,
    what: { version: string; sha256?: string },
): boolean {
    const lists = entry?.withdrawn;
    if (!lists) return false;
    return (
        lists.versions.some(v => sameVersion(v, what.version)) ||
        (what.sha256 !== undefined && lists.sha256.includes(what.sha256))
    );
}

/** Whether the index takes this back from a plugin of this kind, the one rule for every place that
 * asks (PLUGINS-99): an index plugin is the index's, so its versions and zip hashes both count; a
 * plugin added by another link under an id of the index is another author's, whose 0.9.1 is not
 * ours, so only a zip hash we took back counts for it. */
export function takenBackFor(
    kind: 'manifest' | 'index' | 'zip',
    pin: KnownEntry | undefined,
    what: { version: string; sha256?: string },
): boolean {
    if (kind === 'index') return isWithdrawn(pin, what);
    const sha256 = pin?.withdrawn?.sha256 ?? [];
    return isWithdrawn({ withdrawn: { versions: [], sha256 } }, what);
}

export const KNOWN_PLUGINS: readonly KnownEntry[] = z
    .object({ plugins: z.array(KnownEntrySchema) })
    .parse(indexFile).plugins;

export const knownEntry = (
    id: string,
    list: readonly KnownEntry[] = KNOWN_PLUGINS,
): KnownEntry | undefined => list.find(k => k.id === id);

/** The index entry as a screen shows it before an install: its words are the manifest's (hostile
 * text, shown as text), its lines the core's. */
export function knownView(entry: KnownEntry): KnownPlugin {
    const m: PluginManifest = entry.manifest;
    return {
        id: entry.id,
        name: m.name,
        version: entry.version,
        games: m.games.map(g => ({ id: g.id, title: g.title })),
        permissions: pluginPermissions(m, PERMISSION_CONTEXT),
        files: fileLines(pluginFileGrants(m)),
        sha256: entry.sha256,
        blocked: minSdkProblem(m),
    };
}

/** What the pin of an index install would add to what the player accepted. */
export function addedByPin(
    entry: KnownEntry,
    accepted: readonly PluginPermission[],
): PluginPermission[] {
    return addedHere(accepted, entry.manifest);
}

/** Whether the index pins a newer version than `held` (SETTINGS-95: never an older or equal one). */
export const pinIsNewer = (entry: KnownEntry, held: string): boolean =>
    compareVersions(entry.version, held) > 0;

/** The index entry an install of `id` may fetch, or a thrown reason (SETTINGS-89, 93, 95): the
 * player was shown this sha256, and no copy loaded or recorded under the id is replaced, but an
 * index install of an older pin is. */
export function knownToInstall(
    index: readonly KnownEntry[],
    ask: { id: string; sha256: string },
    held: { kind: string; version: string } | undefined,
    loaded: ReadonlyArray<{ manifest: { id: string } }>,
): KnownEntry {
    const pin = knownEntry(ask.id, index);
    guardNotNull(pin, `${ask.id} isn't a plugin the core knows`);
    guard(pin.sha256 === ask.sha256, `${ask.id} changed since you looked at it: look again`);
    const open = held
        ? held.kind === 'index' && pinIsNewer(pin, held.version)
        : !loaded.some(p => p.manifest.id === ask.id);
    guard(open, `${ask.id} is already installed`);
    return pin;
}

/** The index's plugins with no loaded copy and no install record (SETTINGS-89). */
export function listKnown(
    index: readonly KnownEntry[],
    loaded: ReadonlyArray<{ manifest: { id: string } }>,
    recorded: object,
): KnownPlugin[] {
    const here = new Set(loaded.map(p => p.manifest.id));
    return index.filter(k => !here.has(k.id) && !Object.hasOwn(recorded, k.id)).map(knownView);
}

/** An index install's newer pin: what it adds to what was accepted, and when it can't install. */
export function pinAhead(
    pin: KnownEntry | undefined,
    held: { version: string; permissions: readonly PluginPermission[] },
    fileWantsOf: (manifest: PluginManifest) => PluginPermission[],
): InstalledInfo['index'] {
    if (!pin || !pinIsNewer(pin, held.version)) return null;
    return {
        version: pin.version,
        sha256: pin.sha256,
        wants: [...addedByPin(pin, held.permissions), ...fileWantsOf(pin.manifest)],
        blocked: knownView(pin).blocked,
    };
}
