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

export function releasePinned(
    manifest: PluginManifest,
    known: readonly KnownEntry[] = KNOWN_PLUGINS,
): boolean {
    const entry = knownEntry(manifest.id, known);
    return entry !== undefined && canonical(entry.manifest) === canonical(manifest);
}
