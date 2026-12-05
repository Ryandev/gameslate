import { z } from 'zod';
import { PluginVersionSchema, type PluginManifest } from './plugin-manifest.js';

/*
 * What a plugin may do, in the player's words, derived from its manifest (docs/plugin-architecture.md,
 * "Capabilities"): read the memory of each game it names, read the folders it offers for building
 * maps, fetch each file it declares from the web. The cog shows these before an install, and an
 * update that adds one waits for the player's consent. No plugin code runs outside the sandbox,
 * so no permission names that.
 */

export const PluginPermissionSchema = z.object({
    /** stable across versions: an update is compared key by key */
    key: z.string(),
    label: z.string(),
});
export type PluginPermission = z.infer<typeof PluginPermissionSchema>;

export function pluginPermissions(manifest: PluginManifest): PluginPermission[] {
    const memory = manifest.games.map(g => ({
        key: `memory:${g.id}`,
        label: `Read ${g.title}'s memory while it runs`,
    }));
    /* the offered folders are read only by asset code */
    const folders = manifest.assets
        ? [...new Set(manifest.games.flatMap(g => g.inputs.flatMap(i => i.folders)))].map(f => ({
              key: `files:${f}`,
              label: `Read your game files in ${f} to build maps`,
          }))
        : [];
    /* keyed by URL and hash: pointing a download at other bytes asks again */
    const downloads = new Map(
        manifest.games.flatMap(g =>
            g.downloads.map(d => [
                `download:${d.url}#${d.sha256}`,
                `Downloads ${downloadPlace(d.url)} to build maps`,
            ]),
        ),
    );
    return [...memory, ...folders, ...[...downloads].map(([key, label]) => ({ key, label }))];
}

/* host and path, as the player reads a link ("example.com/a/b.tar.gz") */
function downloadPlace(url: string): string {
    const u = new URL(url);
    return `${u.host}${u.pathname}${u.search}`;
}

/** The permissions `next` asks for that `current` didn't have. */
export function addedPermissions(
    current: readonly PluginPermission[],
    next: readonly PluginPermission[],
): PluginPermission[] {
    const had = new Set(current.map(p => p.key));
    return next.filter(p => !had.has(p.key));
}

/** -1, 0 or 1 as version `a` (major.minor.patch) is older than, the same as or newer than `b`.
 * Throws on any other form: a guess would install the wrong version or none. */
export function compareVersions(a: string, b: string): number {
    const pa = versionParts(a);
    const pb = versionParts(b);
    for (let i = 0; i < 3; i++) {
        const d = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (d !== 0) return Math.sign(d);
    }
    return 0;
}

function versionParts(version: string): number[] {
    return PluginVersionSchema.parse(version).split('.').map(Number);
}
