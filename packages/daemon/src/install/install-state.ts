import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { z } from 'zod';
import {
    PluginBundleSchema,
    PluginIdSchema,
    guard,
    PluginManifestSchema,
    PluginPermissionSchema,
    PluginVersionSchema,
    Sha256Schema,
} from '@mabelguide/sdk';
import { replaceFile } from '../config/replace-file.js';
import { ChoiceSchema } from './wanted-file.js';

/*
 * What the daemon remembers about plugins the player added by URL (`installed.json` in the install
 * folder): where each came from, the version and permissions the player accepted, and an update
 * found but not installed yet. Also the presets the player hid, and the mark of a load in progress.
 */

const debug = createDebug('mabel:install');

const PendingSchema = z.object({
    manifest: PluginManifestSchema,
    bundle: PluginBundleSchema,
    wants: z.array(PluginPermissionSchema),
    /** when a check first named this zip's sha256: the day's wait counts from it (PLUGINS-101) */
    firstSeenAt: z.number().nullable().default(null),
    /** a check a day or more after `firstSeenAt` named the same sha256 again, or the first check
     * after the player's own install found it: it may install by itself (PLUGINS-98, 101) */
    waitedOut: z.boolean().default(false),
});

/* An update found by an older core is checked against this core's manifest rules (a name that
 * is no longer plain text, #32): one that no longer passes is forgotten, and the next update
 * check finds it again if it still applies, rather than the whole install state failing
 * (decided 2026-12-14, #32 review). */
const pendingStillValid = (raw: unknown): unknown => {
    if (raw === null || raw === undefined) return raw;
    const parsed = PendingSchema.safeParse(raw);
    if (parsed.success) return raw;
    debug('dropped a pending update that no longer validates: %s', parsed.error.issues[0]?.message);
    return null;
};

const AcceptedSchema = z.object({
    version: PluginVersionSchema,
    sha256: Sha256Schema,
    /** permission keys and labels the plugin was installed with. It means "installed with", not
     * "answered yes": a plain Windows program build is kept here though a PC that is not Windows
     * never asked about it (SETTINGS-650), and nothing reads an entry as an Allow. */
    permissions: z.array(PluginPermissionSchema),
});

export const InstalledPluginSchema = AcceptedSchema.extend({
    url: z.string(),
    /** `index`: a plugin of the core's own index (SETTINGS-93): no manifest to re-read */
    kind: z.enum(['manifest', 'zip', 'index']),
    autoUpdate: z.boolean(),
    installedAt: z.number(),
    /** a newer version found at the URL: its published manifest, its zip (absolute URL), and the
     * permissions it adds */
    pending: z.preprocess(pendingStillValid, PendingSchema.nullable()),
    checkError: z.string().nullable(),
    /** the zip of an update that passed its hash and then failed the checks or didn't load: not
     * tried again by itself (PLUGINS-09) */
    failedSha256: Sha256Schema.nullable().default(null),
});
export type InstalledPlugin = z.infer<typeof InstalledPluginSchema>;

/** A new version being loaded in place of the working one (PLUGINS-09). Written before the swap and
 * cleared once the new one has loaded or been undone: `settleInstall` (install-recovery.ts) puts the
 * working copy back. `working` is null for a plugin that had no version before; `sha256` is the
 * new zip's, recorded as failed by the start that finds the mark (PLUGINS-39). */
export const LoadingMarkSchema = z.object({
    id: PluginIdSchema,
    working: PluginVersionSchema.nullable(),
    next: PluginVersionSchema,
    sha256: Sha256Schema.nullable().default(null),
});

/** A plugin the installer's choice still has to install (PLUGINS-26): the permissions shown for it
 * when the choice was read, and why it isn't installed yet (the core's words), or null. */
export const WantedEntrySchema = z.object({
    permissions: z.array(PluginPermissionSchema),
    reason: z.string().max(300).nullable(),
    /** the zip of this plugin that stopped the process while it loaded, with no record to keep it
     * at: not fetched again by the start (PLUGINS-64); Try again or another pin clears it */
    failedSha256: Sha256Schema.nullable().default(null),
});
export type WantedEntry = z.infer<typeof WantedEntrySchema>;

export const InstallStateSchema = z.object({
    plugins: z.record(PluginIdSchema, InstalledPluginSchema),
    /** preset ids the player hid */
    hidden: z.array(PluginIdSchema),
    loading: LoadingMarkSchema.nullable().default(null),
    /** the installer's choice as last read (PLUGINS-26): null before any file was read */
    chosen: ChoiceSchema.nullable().default(null),
    /** each chosen id still to install */
    wanted: z.record(PluginIdSchema, WantedEntrySchema).default({}),
    /** chosen ids the player removed: not wanted again until a new choice (PLUGINS-91) */
    removed: z.array(PluginIdSchema).default([]),
});
export type InstallState = z.infer<typeof InstallStateSchema>;

export const NOTHING_INSTALLED: InstallState = {
    plugins: {},
    hidden: [],
    loading: null,
    chosen: null,
    wanted: {},
    removed: [],
};

/** The auto-update switch a plugin added by URL starts with: that of the one it replaces, unless
 * that was an index install, which has none. */
export const keepsAutoUpdate = (previous: InstalledPlugin | undefined): boolean =>
    previous?.kind === 'manifest' ? previous.autoUpdate : true;

export const STATE_FILE = 'installed.json';

/** The saved state; none yet is expected (nothing installed). A file that doesn't parse throws:
 * the folders it describes would be orphaned, and guessing their sources isn't possible. */
export function readInstallState(root: string): InstallState {
    const file = path.join(root, STATE_FILE);
    if (!fs.existsSync(file)) return NOTHING_INSTALLED;
    const parsed = InstallStateSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    guard(
        parsed.success,
        () => `${file} is damaged: ${parsed.error?.issues[0]?.message ?? 'invalid'}`,
    );
    return parsed.data;
}

/** Saves the state atomically (a temporary file renamed over the old one). */
export function writeInstallState(root: string, state: InstallState): void {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const file = path.join(root, STATE_FILE);
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    replaceFile(temp, file);
}
