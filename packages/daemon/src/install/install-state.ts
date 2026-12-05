import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PluginManifestSchema, PluginPermissionSchema } from '@gameslate/sdk';

/*
 * What the daemon remembers about plugins the player added by URL (`installed.json` in the install
 * folder): where each came from, the version and permissions the player accepted, the version kept
 * for a rollback, and an update found but not installed yet. Also the presets the player hid.
 */

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);

const AcceptedSchema = z.object({
    version: z.string(),
    sha256: Sha256,
    /** permission keys and labels as the player accepted them */
    permissions: z.array(PluginPermissionSchema),
});

export const InstalledPluginSchema = AcceptedSchema.extend({
    url: z.string(),
    kind: z.enum(['manifest', 'zip']),
    autoUpdate: z.boolean(),
    installedAt: z.number(),
    previous: AcceptedSchema.nullable(),
    /** the version a rollback stepped back from: not reinstalled automatically */
    skipVersion: z.string().nullable(),
    /** a newer version found at the URL: its published manifest, the zip's absolute URL, and the
     * permissions it adds */
    pending: z
        .object({
            manifest: PluginManifestSchema,
            bundleUrl: z.string(),
            wants: z.array(PluginPermissionSchema),
        })
        .nullable(),
    checkError: z.string().nullable(),
    /** the zip of an update that failed to install by itself: not tried again by itself */
    failedSha256: z.string().nullable().default(null),
});
export type InstalledPlugin = z.infer<typeof InstalledPluginSchema>;

export const InstallStateSchema = z.object({
    plugins: z.record(z.string(), InstalledPluginSchema),
    /** preset ids the player hid */
    hidden: z.array(z.string()),
});
export type InstallState = z.infer<typeof InstallStateSchema>;

export const STATE_FILE = 'installed.json';

/** The saved state; none yet is expected (nothing installed). A file that doesn't parse throws:
 * the folders it describes would be orphaned, and guessing their sources isn't possible. */
export function readInstallState(root: string): InstallState {
    const file = path.join(root, STATE_FILE);
    if (!fs.existsSync(file)) return { plugins: {}, hidden: [] };
    const parsed = InstallStateSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (!parsed.success)
        throw new Error(`${file} is damaged: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
    return parsed.data;
}

/** Saves the state atomically (a temporary file renamed over the old one). */
export function writeInstallState(root: string, state: InstallState): void {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const file = path.join(root, STATE_FILE);
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temp, file);
}
