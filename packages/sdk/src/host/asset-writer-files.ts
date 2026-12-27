import {
    LocalManifestSchema,
    usesRetiredPinFields,
    type MissionLabelsFile,
    type SharedLayer,
} from '../index.js';
import type { AssetStore } from './asset-store.js';

/* The files an asset writer reads and writes beside its index (asset-writer.ts). */

/* the file the daemon reads back (packages/daemon/src/pack/mission-labels.ts) */
export function labelsFileText(missions: MissionLabelsFile['missions']): string {
    const file: MissionLabelsFile = { schemaVersion: 1, missions };
    return `${JSON.stringify(file)}\n`;
}

/* Notes and labels are read by folder or by name, not through an index, so a file no current
 * asset builds would show an old run's. */
export function removeStale(store: AssetStore, dir: string, current: ReadonlySet<string>): void {
    for (const file of store.list(dir)) {
        if (!current.has(file.replace(/\.json$/, ''))) store.remove(`${dir}/${file}`);
    }
}

export function readJson(store: AssetStore, file: string): unknown {
    const text = store.readText(file);
    return text === undefined ? undefined : JSON.parse(text);
}

/* The shared floors an earlier run left in manifest.json: none from one whose pins carry retired
 * fields (all of it rebuilds, stamps.ts). */
export function earlierSharedLayers(store: AssetStore): SharedLayer[] {
    const previous = readJson(store, 'manifest.json');
    if (previous === undefined || usesRetiredPinFields(previous)) return [];
    return LocalManifestSchema.parse(previous).sharedLayers ?? [];
}

export function namesIn(value: unknown, key: string): string[] {
    if (typeof value !== 'object' || value === null || !(key in value)) return [];
    const list: unknown = Reflect.get(value, key);
    return Array.isArray(list) ? list.filter((m): m is string => typeof m === 'string') : [];
}
