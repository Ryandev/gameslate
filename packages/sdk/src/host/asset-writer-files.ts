import {
    LocalManifestSchema,
    usesRetiredPinFields,
    type MissionLabelsFile,
    type SharedLayer,
} from '../index.js';
import { guard } from '../guard.js';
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

/** How the lists are written while parts land: `gapMs` is the least time between two writes
 * (ASSETS-71), on a monotonic clock a test steps. With none given there is no gap: every part is
 * listed as it lands, which a caller that never flushes (the web demo) needs. */
export interface ListsGap {
    gapMs: number;
    now: () => number;
}

/* Lets the lists be written at once for the first part and then at most once a gap; what was held
 * back is `pending` until the next write. */
export class WriteGate {
    private writtenAt: number | null = null;
    private stale = false;
    private readonly gap: ListsGap;

    constructor(gap: ListsGap = { gapMs: 0, now: () => 0 }) {
        this.gap = gap;
    }

    /** a part landed: whether the lists are due now */
    landed(): boolean {
        this.stale = true;
        return this.writtenAt === null || this.gap.now() - this.writtenAt >= this.gap.gapMs;
    }

    get pending(): boolean {
        return this.stale;
    }

    /** ms until the lists are due again; 0 when due now */
    waitMs(): number {
        if (this.writtenAt === null) return 0;
        return Math.max(0, this.gap.gapMs - (this.gap.now() - this.writtenAt));
    }

    wrote(): void {
        this.writtenAt = this.gap.now();
        this.stale = false;
    }
}

/* An index without imageExt means WebP (the web app's default) if it lists any images. */
export function earlierFormat(
    before: unknown,
    imageLists: readonly string[],
): 'png' | 'webp' | null {
    const ext =
        typeof before === 'object' && before !== null && 'imageExt' in before
            ? before.imageExt
            : null;
    if (ext === 'png' || ext === 'webp') return ext;
    return imageLists.some(key => namesIn(before, key).length > 0) ? 'webp' : null;
}

export function binaryAt(binaries: readonly Uint8Array[], index: number): Uint8Array {
    const data = binaries[index];
    guard(data, `output refers to missing data ${index}`);
    return data;
}
