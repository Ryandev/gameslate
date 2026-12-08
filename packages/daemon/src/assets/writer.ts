import fs from 'node:fs';
import path from 'node:path';
import {
    LocalManifestSchema,
    floorplanToSvg,
    isOlderLocalManifest,
    type AssetOutputWire,
    type ImagePurpose,
    type LocalManifest,
    type MissionLabelsFile,
} from '@gameslate/sdk';
import { z } from 'zod';
import { encodePng } from '@gameslate/sources';
import type { WebpEncoder } from './webp.js';

/*
 * Stores what an extraction builds, in the layout the web app reads
 * (`local-assets/<gameId>/`, packages/web/src/session/registryData.ts). The core picks every file
 * name from validated ids, checks binary data before writing it, and keeps the two index files
 * (manifest.json for locations, assets-manifest.json for meshes and route graphs), merging into
 * what an earlier run left.
 */

const GS3D_MAGIC = 'GS3D';
const GS3D_HEADER_BYTES = 32;
const GS3D_VERTEX_BYTES = 36;
const ASSETS_MANIFEST = 'assets-manifest.json';
export const MANIFEST = 'manifest.json';

/** Why bytes aren't a GS3D mesh (magic, version 1, length matching its opaque and translucent
 * vertex counts), or null. */
export function meshProblem(data: Uint8Array): string | null {
    if (data.length < GS3D_HEADER_BYTES) return 'shorter than a GS3D header';
    const magic = String.fromCharCode(...data.subarray(0, 4));
    if (magic !== GS3D_MAGIC) return 'not GS3D';
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (view.getUint32(4, true) !== 1) return 'not GS3D version 1';
    /* opaque vertices, then translucent ones (packages/web/src/mesh-gl.ts reads both) */
    const vertices = view.getUint32(8, true) + view.getUint32(12, true);
    if (data.length !== GS3D_HEADER_BYTES + vertices * GS3D_VERTEX_BYTES) {
        return `length doesn't match its ${vertices} vertices`;
    }
    return null;
}

type ImageOutput = Extract<AssetOutputWire, { kind: 'image' }>;
type ImageFormat = 'png' | 'webp';

const IMAGE_FOLDERS: Record<ImagePurpose, string> = {
    atlas: 'atlases',
    map: 'maps',
    icon: 'icons',
    actor: 'actors',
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
    if ((image.purpose ?? 'atlas') !== 'atlas') {
        throw new Error(`${mesh.id}: its atlas ${mesh.atlas} is an ${image.purpose} image`);
    }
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
        if (format !== null && formatOf(o) !== format) {
            throw new Error(
                `${o.id}: a ${formatOf(o)} image, but this game's images are ${format}`,
            );
        }
        format = formatOf(o);
    }
    return format;
}

/* What an asset's outputs add to the indexes (floorplans and atlases are reached through others). */
function indexOfOutputs(outputs: readonly AssetOutputWire[]): AssetIndex {
    const index: AssetIndex = { entries: [], locations: [], notes: [], labels: [] };
    for (const o of outputs) {
        if (o.kind === 'location') index.locations.push(o.id);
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

/* the file the daemon reads back (packages/daemon/src/mission-labels.ts) */
function labelsFileText(missions: MissionLabelsFile['missions']): string {
    const file: MissionLabelsFile = { schemaVersion: 1, missions };
    return `${JSON.stringify(file)}\n`;
}

/* Notes and labels are read by folder or by name, not through an index, so a file no current
 * asset builds would show an old run's. */
function removeStale(dir: string, current: ReadonlySet<string>): void {
    for (const file of fs.readdirSync(dir)) {
        if (!current.has(path.basename(file, '.json'))) fs.rmSync(path.join(dir, file));
    }
}

/* The index files are read while a run writes them (the daemon's objectives, a screen loading
 * maps): a reader sees the old file or the new one, never half of one. */
function writeFileAtomic(file: string, text: string): void {
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, text);
    fs.renameSync(temp, file);
}

function readJson(file: string): unknown {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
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

function namesIn(value: unknown, key: IndexList): string[] {
    if (typeof value !== 'object' || value === null || !(key in value)) return [];
    const list: unknown = Reflect.get(value, key);
    return Array.isArray(list) ? list.filter((m): m is string => typeof m === 'string') : [];
}

/* Images first: a mesh links to its atlas, which must already be written. */
const WRITE_ORDER: Record<AssetOutputWire['kind'], number> = {
    image: 0,
    floorplan: 0,
    location: 1,
    nav: 1,
    mesh: 2,
    notes: 0,
    labels: 0,
};

/* every layer of a location must name a floorplan the same asset builds */
function checkLayersBuilt(
    id: string,
    location: Extract<AssetOutputWire, { kind: 'location' }>['location'],
    all: readonly AssetOutputWire[],
): void {
    for (const layer of location.map?.layers ?? []) {
        const ok = all.some(x => x.kind === 'floorplan' && layer.svg === `maps/${x.id}.svg`);
        if (!ok)
            throw new Error(`${id}: layer ${layer.id} names a floorplan this asset didn't build`);
    }
}

export class AssetWriter {
    private readonly locations: LocalManifest['locations'] = {};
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
    /** the asset index an earlier run left (the Python renderer writes one too) */
    private readonly before: unknown;
    /** the game's image format: an earlier run's, until this run writes an image */
    private imageFormat: ImageFormat | null;
    /**
     * Atlas files a mesh may link to: written by this run, or kept with an up-to-date asset. One
     * merely on disk may be stale (its asset is being rebuilt, or failed, or is gone).
     */
    private readonly atlases = new Set<string>();

    constructor(
        private readonly outDir: string,
        gameId: string,
        private readonly webp: WebpEncoder | null = null,
    ) {
        const dirs = ['maps', 'navs', 'meshes', 'notes', 'labels', ...Object.values(IMAGE_FOLDERS)];
        for (const dir of dirs) {
            fs.mkdirSync(path.join(outDir, dir), { recursive: true });
        }
        this.before = readJson(path.join(outDir, ASSETS_MANIFEST));
        this.lists.sources.add(gameId);
        this.imageFormat = this.earlierFormat();
    }

    /* An index without imageExt means WebP (the web app's default) if it lists any images. */
    private earlierFormat(): ImageFormat | null {
        const b = this.before;
        const ext = typeof b === 'object' && b !== null && 'imageExt' in b ? b.imageExt : null;
        if (ext === 'png' || ext === 'webp') return ext;
        return IMAGE_LISTS.some(key => namesIn(b, key).length > 0) ? 'webp' : null;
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
        const writes = ordered.map(o => this.fileFor(o, outputs, binaries, format ?? 'png'));
        this.imageFormat = format;
        const files = [...new Set(writes.flatMap(write => write()))].sort();
        return { files, index: indexOfOutputs(outputs) };
    }

    /**
     * The atlases one asset's meshes link to that this run hasn't written or kept: another asset
     * builds each, and builder threads can finish that one after this one, so the job holds this
     * asset until they're written (job.ts).
     */
    missingAtlases(outputs: readonly AssetOutputWire[]): string[] {
        const format = assetFormat(outputs, this.imageFormat) ?? 'png';
        return outputs.flatMap(o => {
            if (o.kind !== 'mesh') return [];
            const { format: ext, inAsset } = atlasOf(o, outputs, format);
            return inAsset || this.atlases.has(atlasFile(o.atlas, ext)) ? [] : [o.atlas];
        });
    }

    /**
     * An up-to-date asset's files: its atlases stand, so meshes built this run may link them. A
     * kept atlas also gives the game's image format when the asset index that records it is gone.
     */
    keepFiles(files: readonly string[]): void {
        for (const f of files) {
            if (!f.startsWith(`${IMAGE_FOLDERS.atlas}/`)) continue;
            this.atlases.add(f);
            const ext = path.extname(f).slice(1);
            if (this.imageFormat === null && (ext === 'png' || ext === 'webp'))
                this.imageFormat = ext;
        }
    }

    /** Lists an asset this run didn't write (up to date, or failed after an earlier build). */
    keep(index: AssetIndex): void {
        for (const { list, id } of index.entries) this.lists[list].add(id);
        for (const id of index.locations) this.keptLocations.add(id);
        for (const id of index.notes) this.notes.add(id);
        for (const id of index.labels) this.labels.add(id);
    }

    /**
     * Writes the index files. A complete run lists exactly what the plugin's current assets
     * built or kept, so renamed and dropped assets leave the index; a cancelled one adds to what
     * the earlier index had. Returns the locations manifest it wrote.
     */
    finish({ complete }: { complete: boolean }): LocalManifest {
        const manifestFile = path.join(this.outDir, MANIFEST);
        const previous = readJson(manifestFile);
        /* one from before contract 4 keeps nothing: every location in it rebuilds (stamps.ts) */
        const earlier =
            previous === undefined || isOlderLocalManifest(previous)
                ? {}
                : LocalManifestSchema.parse(previous).locations;
        const kept = complete
            ? Object.fromEntries(
                  Object.entries(earlier).filter(([id]) => this.keptLocations.has(id)),
              )
            : earlier;
        /* by id, not by the order builder threads finished in, so a rerun writes the same file */
        const locations = Object.entries({ ...kept, ...this.locations }).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
        );
        const manifest = LocalManifestSchema.parse({
            schemaVersion: 2,
            locations: Object.fromEntries(locations),
        });
        writeFileAtomic(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
        if (complete) {
            removeStale(path.join(this.outDir, 'notes'), this.notes);
            removeStale(path.join(this.outDir, 'labels'), this.labels);
        }
        const lists = Object.fromEntries(
            ALL_LISTS.map(key => [
                key,
                [
                    ...new Set([
                        ...(complete ? [] : namesIn(this.before, key)),
                        ...this.lists[key],
                    ]),
                ].sort(),
            ]),
        );
        /* with no images anywhere, no extension: the web app's default stands */
        const assets = { ...lists, ...(this.imageFormat ? { imageExt: this.imageFormat } : {}) };
        writeFileAtomic(
            path.join(this.outDir, ASSETS_MANIFEST),
            `${JSON.stringify(assets, null, 2)}\n`,
        );
        return manifest;
    }

    /* Every image of a game in one format: the web app reads a single extension per game. */
    private encode(o: ImageOutput, pixels: Uint8Array): Uint8Array {
        const img = { width: o.width, height: o.height, pixels };
        const enc = o.encoding;
        if (!enc || enc.format === 'png') return encodePng(img);
        if (!this.webp) throw new Error(`${o.id}: no WebP encoder loaded`);
        return this.webp.encode(img, 'lossless' in enc ? 'lossless' : enc.quality);
    }

    private binary(binaries: readonly Uint8Array[], index: number): Uint8Array {
        const data = binaries[index];
        if (!data) throw new Error(`output refers to missing data ${index}`);
        return data;
    }

    /* the write for one output (returning the files it wrote), after checking it; throws
     * instead if it's not acceptable */
    private fileFor(
        o: AssetOutputWire,
        all: readonly AssetOutputWire[],
        binaries: readonly Uint8Array[],
        format: ImageFormat,
    ): () => string[] {
        const at = (...parts: string[]) => path.join(this.outDir, ...parts);
        switch (o.kind) {
            case 'floorplan': {
                const svg = floorplanToSvg(o.drawing);
                return () => {
                    fs.writeFileSync(at('maps', `${o.id}.svg`), svg);
                    return [`maps/${o.id}.svg`];
                };
            }
            case 'location': {
                checkLayersBuilt(o.id, o.location, all);
                return () => {
                    this.locations[o.id] = o.location;
                    return [MANIFEST];
                };
            }
            case 'nav': {
                const json = JSON.stringify(o.graph);
                return () => {
                    fs.writeFileSync(at('navs', `${o.id}.json`), json);
                    this.lists.navs.add(o.id);
                    return [`navs/${o.id}.json`, ASSETS_MANIFEST];
                };
            }
            case 'mesh': {
                const data = this.binary(binaries, o.data);
                const problem = meshProblem(data);
                if (problem) throw new Error(`${o.id}: mesh is ${problem}`);
                const { format: ext, inAsset } = atlasOf(o, all, format);
                const atlas = at(atlasFile(o.atlas, ext));
                if (!inAsset && !this.atlases.has(atlasFile(o.atlas, ext)))
                    throw new Error(`${o.id}: its atlas ${o.atlas} isn't built`);
                return () => {
                    fs.writeFileSync(at('meshes', `${o.id}.bin`), data);
                    const link = at('meshes', `${o.id}.${ext}`);
                    fs.rmSync(link, { force: true });
                    fs.linkSync(atlas, link);
                    this.lists.meshes.add(o.id);
                    return [`meshes/${o.id}.bin`, `meshes/${o.id}.${ext}`, ASSETS_MANIFEST];
                };
            }
            case 'notes': {
                /* as the plugin wrote it: the schema checked it is one JSON object */
                return () => {
                    fs.writeFileSync(at('notes', `${o.id}.json`), o.json);
                    this.notes.add(o.id);
                    return [`notes/${o.id}.json`];
                };
            }
            case 'labels':
                return () => {
                    fs.writeFileSync(at('labels', `${o.id}.json`), labelsFileText(o.missions));
                    this.labels.add(o.id);
                    return [`labels/${o.id}.json`];
                };
            case 'image': {
                const pixels = this.binary(binaries, o.pixels);
                if (pixels.length !== o.width * o.height * 4) {
                    throw new Error(
                        `${o.id}: ${o.width}×${o.height} image with ${pixels.length} bytes`,
                    );
                }
                const bytes = this.encode(o, pixels);
                const list = LISTED[o.purpose ?? 'atlas'];
                return () => {
                    fs.writeFileSync(at(imageFile(o)), bytes);
                    if ((o.purpose ?? 'atlas') === 'atlas') this.atlases.add(imageFile(o));
                    if (!list) return [imageFile(o)];
                    this.lists[list].add(o.id);
                    /* listed: its stamp needs the index too, so a lost index rebuilds it */
                    return [imageFile(o), ASSETS_MANIFEST];
                };
            }
        }
    }
}
