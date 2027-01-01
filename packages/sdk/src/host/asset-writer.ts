import {
    LocalManifestSchema,
    floorplanFile,
    floorplanToSvg,
    floorplansFromOtherAssets,
    heightsFile,
    heightsProblem,
    meshProblem,
    usesRetiredPinFields,
    type AssetOutputWire,
    type ImagePurpose,
    type LocalManifest,
    type SharedLayer,
} from '../index.js';
import { z } from 'zod';
import type { AssetStore } from './asset-store.js';
import { guard } from '../guard.js';
import {
    earlierSharedLayers,
    labelsFileText,
    readJson,
    namesIn,
    removeStale,
    WriteGate,
    type ListsGap,
    binaryAt,
    earlierFormat,
} from './asset-writer-files.js';

/*
 * Stores what an extraction builds, in the layout the web app reads
 * (`local-assets/<gameId>/`, packages/web/src/session/registryData.ts). The core picks every file
 * name from validated ids, checks binary data before writing it, and keeps the two index files
 * (manifest.json for locations, assets-manifest.json for meshes and route graphs), merging into
 * what an earlier run left.
 */

/** RGBA pixels, row by row. */
export interface Rgba {
    width: number;
    height: number;
    pixels: Uint8Array;
}

/** The image encoders a writer is given: the daemon's are Node's zlib and libwebp's wasm, a page's
 * its own; the writer decides which image is encoded how. */
export interface ImageEncoders {
    png(img: Rgba): Uint8Array;
    webp: { encode(img: Rgba, quality: number | 'lossless'): Uint8Array } | null;
}

export type { ListsGap } from './asset-writer-files.js';
export const ASSETS_MANIFEST = 'assets-manifest.json';
export const MANIFEST = 'manifest.json';

type ImageOutput = Extract<AssetOutputWire, { kind: 'image' }>;
type ImageFormat = 'png' | 'webp';

const IMAGE_FOLDERS: Record<ImagePurpose, string> = {
    atlas: 'atlases',
    map: 'maps',
    icon: 'icons',
    actor: 'actors',
};

/* by code unit, not locale, so a rerun writes the same file on any machine */
const compareText = (first: string, second: string): number => {
    if (first === second) return 0;
    return first < second ? -1 : 1;
};

const formatOf = (o: ImageOutput): ImageFormat => o.encoding?.format ?? 'png';
const imageFile = (o: ImageOutput) =>
    `${IMAGE_FOLDERS[o.purpose ?? 'atlas']}/${o.id}.${formatOf(o)}`;
const atlasFile = (id: string, format: ImageFormat) => `${IMAGE_FOLDERS.atlas}/${id}.${format}`;

/** A mesh's atlas: its image in the same asset, else one another asset built (in `fallback`,
 * the game's format). An image built for another purpose isn't an atlas. */
function atlasOf(
    mesh: { id: string; atlas: string },
    outputs: readonly AssetOutputWire[],
    fallback: ImageFormat,
): { format: ImageFormat; inAsset: boolean } {
    const image = outputs.find(o => o.kind === 'image' && o.id === mesh.atlas);
    if (image?.kind !== 'image') return { format: fallback, inAsset: false };
    guard(
        (image.purpose ?? 'atlas') === 'atlas',
        `${mesh.id}: its atlas ${mesh.atlas} is an ${image.purpose} image`,
    );
    return { format: formatOf(image), inAsset: true };
}

/* One asset's images must share a format, and match the game's (`current`, when there is one). */
function assetFormat(
    outputs: readonly AssetOutputWire[],
    current: ImageFormat | null,
): ImageFormat | null {
    let format = current;
    for (const o of outputs) {
        if (o.kind !== 'image') continue;
        guard(
            format === null || formatOf(o) === format,
            () => `${o.id}: a ${formatOf(o)} image, but this game's images are ${format}`,
        );
        format = formatOf(o);
    }
    return format;
}

/* What an asset's outputs add to the indexes (floorplans and atlases are reached through others). */
function indexOfOutputs(outputs: readonly AssetOutputWire[]): AssetIndex {
    const index: AssetIndex = {
        entries: [],
        locations: [],
        notes: [],
        labels: [],
        sharedLayers: [],
    };
    for (const o of outputs) {
        if (o.kind === 'location') index.locations.push(o.id);
        else if (o.kind === 'sharedLayers') index.sharedLayers.push(...o.layers.map(l => l.id));
        else if (o.kind === 'nav') index.entries.push({ list: 'navs', id: o.id });
        else if (o.kind === 'mesh') index.entries.push({ list: 'meshes', id: o.id });
        else if (o.kind === 'notes') index.notes.push(o.id);
        else if (o.kind === 'labels') index.labels.push(o.id);
        else if (o.kind === 'image') {
            const list = LISTED[o.purpose ?? 'atlas'];
            if (list) index.entries.push({ list, id: o.id });
        }
    }
    return index;
}

/* The asset index's lists: what the web app knows exists. */
const IndexListSchema = z.enum(['icons', 'actors', 'maps', 'meshes', 'navs', 'sources']);
type IndexList = z.infer<typeof IndexListSchema>;

/** What one asset adds to the indexes: list entries and locations. Its stamp keeps a copy, so
 * an asset skipped as up to date stays listed whatever happened to the index files. */
export const AssetIndexSchema = z.object({
    entries: z.array(z.object({ list: IndexListSchema, id: z.string() })),
    locations: z.array(z.string()),
    /* notes files: read by a fixed path, not listed, so a complete run deletes the ones no asset
     * built or kept (a stamp from before notes existed has none) */
    notes: z.array(z.string()).default([]),
    /* labels files: likewise (a stamp from before labels existed has none) */
    labels: z.array(z.string()).default([]),
    /* the ids of the shared floors it built (a stamp from before them has none) */
    sharedLayers: z.array(z.string()).default([]),
});
export type AssetIndex = z.infer<typeof AssetIndexSchema>;
/* Images listed by purpose (atlases are reached through their meshes). */
const LISTED: Partial<Record<ImagePurpose, IndexList>> = {
    icon: 'icons',
    actor: 'actors',
    map: 'maps',
};
const IMAGE_LISTS: readonly IndexList[] = ['icons', 'actors', 'maps', 'meshes'];
const ALL_LISTS: readonly IndexList[] = [...IMAGE_LISTS, 'navs', 'sources'];

/* Images first: a mesh links to its atlas, which must already be written. */
const WRITE_ORDER: Record<AssetOutputWire['kind'], number> = {
    image: 0,
    floorplan: 0,
    location: 1,
    sharedLayers: 1,
    nav: 1,
    mesh: 2,
    notes: 0,
    labels: 0,
};

export class AssetWriter {
    private readonly locations: LocalManifest['locations'] = {};
    /** the shared floors this run wrote, and the ids of those it kept (as for locations) */
    private readonly sharedLayers = new Map<string, SharedLayer>();
    private readonly keptSharedLayers = new Set<string>();
    /** locations of assets this run kept rather than wrote (their data is in the earlier manifest) */
    private readonly keptLocations = new Set<string>();
    /** notes this run wrote or kept */
    private readonly notes = new Set<string>();
    /** labels files this run wrote or kept */
    private readonly labels = new Set<string>();
    private readonly lists: Record<IndexList, Set<string>> = {
        icons: new Set(),
        actors: new Set(),
        maps: new Set(),
        meshes: new Set(),
        navs: new Set(),
        sources: new Set(),
    };
    /** the locations an earlier run left (earlierLocations) */
    private earlier: LocalManifest['locations'] | undefined;
    /** the asset index an earlier run left (the Python renderer writes one too) */
    private readonly before: unknown;
    /** when the lists may next be written while parts land (ASSETS-71) */
    private readonly gate: WriteGate;
    /** the game's image format: what this run's code wrote (MAP-117), null until it writes an image */
    private imageFormat: ImageFormat | null = null;
    /** the format an earlier run left: what the index says only when this run wrote no image */
    private readonly earlierImageFormat: ImageFormat | null;
    /** the format of an atlas kept as up to date, for the index when this run wrote no image and
     * the earlier index is gone */
    private keptImageFormat: ImageFormat | null = null;
    /**
     * Atlas files a mesh may link to: written by this run, or kept with an up-to-date asset. One
     * merely on disk may be stale (its asset is being rebuilt, or failed, or is gone).
     */
    private readonly atlases = new Set<string>();
    /** Floorplan files a layer may draw from another asset (MAP-21), on the same terms as atlases. */
    private readonly floorplans = new Set<string>();
    /** the format of the files each listed picture or mesh stands on (`list/id`): a part kept from
     * an earlier run, or one written this run (a mesh's is its link's extension) */
    private readonly listedFormat = new Map<string, ImageFormat>();

    constructor(
        private readonly store: AssetStore,
        gameId: string,
        private readonly encoders: ImageEncoders,
        /** the least time between two writes of the lists; none by default (every part is listed as
         * it lands), the daemon passes one (ASSETS-71) */
        listsGap?: ListsGap,
    ) {
        this.gate = new WriteGate(listsGap);
        const dirs = ['maps', 'navs', 'meshes', 'notes', 'labels', ...Object.values(IMAGE_FOLDERS)];
        store.makeFolders(dirs);
        this.before = readJson(store, ASSETS_MANIFEST);
        this.lists.sources.add(gameId);
        this.earlierImageFormat = earlierFormat(this.before, IMAGE_LISTS);
    }

    /** The format this run's code writes, once it has written an image (MAP-117, MAP-118). */
    get writtenFormat(): ImageFormat | null {
        return this.imageFormat;
    }

    /**
     * Checks every output of one asset first, then writes them all (an asset is all or nothing).
     * Returns the files (relative to the game's folder, index files included) it lives in, and
     * what it added to the indexes.
     */
    write(
        outputs: readonly AssetOutputWire[],
        binaries: readonly Uint8Array[],
    ): { files: string[]; index: AssetIndex } {
        const format = assetFormat(outputs, this.imageFormat);
        const ordered = [...outputs].sort((a, b) => WRITE_ORDER[a.kind] - WRITE_ORDER[b.kind]);
        const writes = ordered.map(o =>
            this.fileFor(o, outputs, binaries, format ?? this.keptImageFormat ?? 'png'),
        );
        this.imageFormat = format;
        const files = [...new Set(writes.flatMap(write => write()))].sort();
        /* listed as it lands, not at the end: the Map draws this place while the rest build
         * (MAP-52), at most once a second so 300 parts ending together don't write the whole
         * list 300 times (ASSETS-71); `flush` and `finish` write what was held back */
        if (this.gate.landed()) this.flush();
        return { files, index: indexOfOutputs(outputs) };
    }

    /**
     * The atlases one asset's meshes link to that this run hasn't written or kept: another asset
     * builds each, and builder threads can finish that one after this one, so the job holds this
     * asset until they're written (job.ts).
     */
    missingAtlases(outputs: readonly AssetOutputWire[]): string[] {
        const format = assetFormat(outputs, this.imageFormat) ?? this.keptImageFormat ?? 'png';
        return outputs.flatMap(o => {
            if (o.kind !== 'mesh') return [];
            const { format: ext, inAsset } = atlasOf(o, outputs, format);
            return inAsset || this.atlases.has(atlasFile(o.atlas, ext)) ? [] : [o.atlas];
        });
    }

    /**
     * The floorplans one asset's layers draw that this run hasn't written or kept: another asset
     * builds each (MAP-21), so the job holds this asset until they're written, as for atlases.
     */
    missingFloorplans(outputs: readonly AssetOutputWire[]): string[] {
        return floorplansFromOtherAssets(outputs).filter(f => !this.floorplans.has(f));
    }

    /**
     * An up-to-date asset's files: its atlases and floorplans stand, so meshes and layers built
     * this run may use them. A kept atlas also gives the game's image format when the asset index
     * that records it is gone.
     */
    keepFiles(files: readonly string[]): void {
        for (const f of files) {
            if (f.startsWith('maps/') && f.endsWith('.svg')) this.floorplans.add(f);
            if (!f.startsWith(`${IMAGE_FOLDERS.atlas}/`)) continue;
            this.atlases.add(f);
            const ext = f.slice(f.lastIndexOf('.') + 1);
            if (this.keptImageFormat === null && (ext === 'png' || ext === 'webp'))
                this.keptImageFormat = ext;
        }
    }

    /**
     * Lists an asset this run didn't write (up to date, or failed after an earlier build). Its
     * `format` is the one its files are in: the index drops it if the game ends in another, as
     * its files can't be reached by that extension (MAP-118).
     */
    keep(index: AssetIndex, format: ImageFormat | null = null): void {
        for (const { list, id } of index.entries) {
            this.lists[list].add(id);
            const key = `${list}/${id}`;
            if (format && !this.listedFormat.has(key)) this.listedFormat.set(key, format);
        }
        for (const id of index.locations) this.keptLocations.add(id);
        for (const id of index.sharedLayers) this.keptSharedLayers.add(id);
        for (const id of index.notes) this.notes.add(id);
        for (const id of index.labels) this.labels.add(id);
    }

    /**
     * Writes the lists of the parts landed since they were last written (ASSETS-72): a build that
     * stops, cancelled or failed, calls it so a restart finds every part that finished.
     */
    flush(): void {
        /* the manifest it returns is for `finish`'s caller; a flush has none to hand it to */
        if (this.gate.pending) void this.writeIndexes({ complete: false });
    }

    /** ms until the lists held back are due, or null when none are held back (ASSETS-73) */
    heldBackMs(): number | null {
        return this.gate.pending ? this.gate.waitMs() : null;
    }

    /**
     * Writes the index files for good. A complete run lists exactly what the plugin's current
     * assets built or kept, so renamed and dropped assets leave the index; a cancelled one adds to
     * what the earlier index had. Returns the locations manifest it wrote.
     */
    finish({ complete }: { complete: boolean }): LocalManifest {
        const manifest = this.writeIndexes({ complete });
        if (complete) {
            removeStale(this.store, 'notes', this.notes);
            removeStale(this.store, 'labels', this.labels);
        }
        return manifest;
    }

    /* the locations an earlier run left, read once: this writer's own writes come after them */
    private earlierLocations(): LocalManifest['locations'] {
        if (this.earlier) return this.earlier;
        const previous = readJson(this.store, MANIFEST);
        /* one whose pins carry retired fields keeps nothing: all of it rebuilds (stamps.ts) */
        this.earlier =
            previous === undefined || usesRetiredPinFields(previous)
                ? {}
                : LocalManifestSchema.parse(previous).locations;
        return this.earlier;
    }

    /* this run's shared floors over the earlier run's (those kept, or all but a complete run's
     * dropped ones), by id so a rerun writes the same file */
    private sharedLayersToWrite(complete: boolean): SharedLayer[] {
        const earlier = earlierSharedLayers(this.store);
        const kept = complete ? earlier.filter(l => this.keptSharedLayers.has(l.id)) : earlier;
        const all = new Map([...kept.map(l => [l.id, l] as const), ...this.sharedLayers]);
        return [...all.values()].sort((first, second) => compareText(first.id, second.id));
    }

    private writeIndexes({ complete }: { complete: boolean }): LocalManifest {
        const earlier = this.earlierLocations();
        const kept = complete
            ? Object.fromEntries(
                  Object.entries(earlier).filter(([id]) => this.keptLocations.has(id)),
              )
            : earlier;
        /* by id, not by the order builder threads finished in, so a rerun writes the same file */
        const locations = Object.entries({ ...kept, ...this.locations }).sort(([first], [second]) =>
            compareText(first, second),
        );
        const shared = this.sharedLayersToWrite(complete);
        const manifest = LocalManifestSchema.parse({
            schemaVersion: 1,
            locations: Object.fromEntries(locations),
            ...(shared.length ? { sharedLayers: shared } : {}),
        });
        this.store.writeAtomic(MANIFEST, `${JSON.stringify(manifest)}\n`);
        /* an earlier index in the other format names files this run's index cannot reach */
        const keepsEarlier =
            !complete &&
            (this.imageFormat === null || this.imageFormat === this.earlierImageFormat);
        const format = this.imageFormat ?? this.keptImageFormat ?? this.earlierImageFormat;
        /* a kept or written part whose files are in the other format (its redo failed, or was cut
         * short, or came before the picture that set the format) is not listed */
        const reachable = (list: IndexList, id: string) => {
            const had = this.listedFormat.get(`${list}/${id}`);
            return had === undefined || format === null || had === format;
        };
        const lists = Object.fromEntries(
            ALL_LISTS.map(key => [
                key,
                [
                    ...new Set([
                        ...(keepsEarlier ? namesIn(this.before, key) : []),
                        ...[...this.lists[key]].filter(id => reachable(key, id)),
                    ]),
                ].sort(),
            ]),
        );
        /* with no images anywhere, no extension: the web app's default stands */
        const assets = { ...lists, ...(format ? { imageExt: format } : {}) };
        this.store.writeAtomic(ASSETS_MANIFEST, `${JSON.stringify(assets)}\n`);
        /* only after both writes: a throw above leaves the lists due, for the next flush */
        this.gate.wrote();
        return manifest;
    }

    /* what goes into manifest.json: a location, or shared floors (their floorplans are built) */
    private manifestWrite(
        o: Extract<AssetOutputWire, { kind: 'location' | 'sharedLayers' }>,
        all: readonly AssetOutputWire[],
    ): () => string[] {
        this.checkLayersBuilt(o, all);
        return () => {
            if (o.kind === 'location') this.locations[o.id] = o.location;
            else for (const layer of o.layers) this.sharedLayers.set(layer.id, layer);
            return [MANIFEST];
        };
    }

    /* each layer's floorplan is built by this asset, or written or kept this run (MAP-21) */
    private checkLayersBuilt(
        location: Extract<AssetOutputWire, { kind: 'location' | 'sharedLayers' }>,
        all: readonly AssetOutputWire[],
    ): void {
        const missing = this.missingFloorplans([
            location,
            ...all.filter(x => x.kind === 'floorplan'),
        ]);
        guard(
            !missing.length,
            `${location.id}: its layers draw ${missing.join(', ')}, which isn't built`,
        );
    }

    /* Every image of a game in one format: the web app reads a single extension per game. */
    private encode(o: ImageOutput, pixels: Uint8Array): Uint8Array {
        const img = { width: o.width, height: o.height, pixels };
        const enc = o.encoding;
        if (!enc || enc.format === 'png') return this.encoders.png(img);
        guard(this.encoders.webp, `${o.id}: no WebP encoder loaded`);
        return this.encoders.webp.encode(img, 'lossless' in enc ? 'lossless' : enc.quality);
    }

    /* a floorplan's SVG and, when it has heights, their file beside it (MAP-76); the plugin's
     * bytes are refused with the reason, nothing of this asset written (MAP-73) */
    private floorplanWrite(
        o: Extract<AssetOutputWire, { kind: 'floorplan' }>,
        binaries: readonly Uint8Array[],
    ): () => string[] {
        const svg = floorplanToSvg(o.drawing);
        const heights = o.drawing.heights ? binaryAt(binaries, o.drawing.heights.data) : null;
        const problem = heights && heightsProblem(heights);
        guard(!problem, `${o.id}: heights are ${problem}`);
        return () => {
            this.store.write(floorplanFile(o.id), svg);
            this.floorplans.add(floorplanFile(o.id));
            if (!heights) return [floorplanFile(o.id)];
            this.store.write(heightsFile(o.id), heights);
            return [floorplanFile(o.id), heightsFile(o.id)];
        };
    }

    /* the write for one output (returning the files it wrote), after checking it; throws
     * instead if it's not acceptable */
    private fileFor(
        o: AssetOutputWire,
        all: readonly AssetOutputWire[],
        binaries: readonly Uint8Array[],
        format: ImageFormat,
    ): () => string[] {
        const at = (...parts: string[]) => parts.join('/');
        switch (o.kind) {
            case 'floorplan':
                return this.floorplanWrite(o, binaries);
            case 'location':
            case 'sharedLayers':
                return this.manifestWrite(o, all);
            case 'nav': {
                const json = JSON.stringify(o.graph);
                return () => {
                    this.store.write(at('navs', `${o.id}.json`), json);
                    this.lists.navs.add(o.id);
                    return [`navs/${o.id}.json`, ASSETS_MANIFEST];
                };
            }
            case 'mesh': {
                const data = binaryAt(binaries, o.data);
                const problem = meshProblem(data);
                guard(!problem, `${o.id}: mesh is ${problem}`);
                const { format: ext, inAsset } = atlasOf(o, all, format);
                const atlas = at(atlasFile(o.atlas, ext));
                guard(
                    inAsset || this.atlases.has(atlasFile(o.atlas, ext)),
                    `${o.id}: its atlas ${o.atlas} isn't built`,
                );
                return () => {
                    this.store.write(at('meshes', `${o.id}.bin`), data);
                    this.store.link(atlas, at('meshes', `${o.id}.${ext}`));
                    this.lists.meshes.add(o.id);
                    this.listedFormat.set(`meshes/${o.id}`, ext);
                    return [`meshes/${o.id}.bin`, `meshes/${o.id}.${ext}`, ASSETS_MANIFEST];
                };
            }
            case 'notes': {
                /* as the plugin wrote it: the schema checked it is one JSON object */
                return () => {
                    this.store.write(at('notes', `${o.id}.json`), o.json);
                    this.notes.add(o.id);
                    return [`notes/${o.id}.json`];
                };
            }
            case 'labels':
                return () => {
                    this.store.write(at('labels', `${o.id}.json`), labelsFileText(o.missions));
                    this.labels.add(o.id);
                    return [`labels/${o.id}.json`];
                };
            case 'image': {
                const pixels = binaryAt(binaries, o.pixels);
                guard(
                    pixels.length === o.width * o.height * 4,
                    `${o.id}: ${o.width}×${o.height} image with ${pixels.length} bytes`,
                );
                const bytes = this.encode(o, pixels);
                const list = LISTED[o.purpose ?? 'atlas'];
                return () => {
                    this.store.write(at(imageFile(o)), bytes);
                    if ((o.purpose ?? 'atlas') === 'atlas') this.atlases.add(imageFile(o));
                    if (!list) return [imageFile(o)];
                    this.lists[list].add(o.id);
                    this.listedFormat.set(`${list}/${o.id}`, formatOf(o));
                    /* listed: its stamp needs the index too, so a lost index rebuilds it */
                    return [imageFile(o), ASSETS_MANIFEST];
                };
            }
        }
    }
}
