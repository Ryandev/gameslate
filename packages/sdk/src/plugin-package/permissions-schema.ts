import { z } from 'zod';
import { PluginVersionSchema } from './manifest-schema.js';

/*
 * What a plugin may do, in the player's words, derived from its manifest (docs/plugin-architecture.md,
 * "Capabilities"): read the memory of each game it names, fetch each file it declares from the
 * web. The files it reads to build maps are listed apart (plugin-file-grants.ts, FILES-06). The cog shows these before an install, and an
 * update that adds one waits for the player's consent. No plugin code runs outside the sandbox,
 * so no permission names that.
 */

export const PluginPermissionSchema = z.object({
    /** stable across versions: an update is compared key by key */
    key: z.string(),
    label: z.string(),
});
export type PluginPermission = z.infer<typeof PluginPermissionSchema>;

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
