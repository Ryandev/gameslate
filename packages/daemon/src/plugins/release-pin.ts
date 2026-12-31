import type { PluginManifest } from '@mabelguide/sdk';
import { knownEntry, KNOWN_PLUGINS, type KnownEntry } from '../install/known-plugins.js';

/*
 * Whether a loaded plugin is the one this release pins (WINGAME-02). Never read from an install
 * record: a save that fails after the swap would leave a URL plugin's code beside an index
 * record. The one rule for a preset and an index install is that the loaded manifest equals this
 * plugin's manifest in the release's own `known-plugins.json`, whose hashes cover the live code
 * and the WebAssembly; inspect.ts runs the very bytes it hashed.
 */

/* the same text for equal values, whatever order a file wrote the keys in */
function canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (typeof value === 'object' && value !== null) {
        const keys = Object.keys(value).sort();
        return `{${keys.map(k => `${JSON.stringify(k)}:${canonical(Reflect.get(value, k))}`).join(',')}}`;
    }
    return JSON.stringify(value) ?? 'null';
}

/* `listed` is the kept verified plugin list's entries (PLUGINS-22): a plugin updated from the
 * list is the pinned one when its manifest equals the list's entry as well. */
export function releasePinned(
    manifest: PluginManifest,
    known: readonly KnownEntry[] = KNOWN_PLUGINS,
    listed: readonly KnownEntry[] = [],
): boolean {
    const mine = canonical(manifest);
    return [knownEntry(manifest.id, known), knownEntry(manifest.id, listed)].some(
        entry => entry !== undefined && canonical(entry.manifest) === mine,
    );
}
