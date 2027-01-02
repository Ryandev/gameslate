import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { LocalManifestSchema, guard, usesRetiredPinFields } from '@mabelguide/sdk';
import { inputName, type WasmFile } from '@mabelguide/sdk/host';
import { z } from 'zod';
import { replaceFile } from '../config/replace-file.js';
import { filesFormat } from './job-format.js';
import { AssetIndexSchema, type AssetIndex } from './writer.js';

/*
 * What an earlier extraction already built, so a rerun skips it (docs/plugin-architecture.md §
 * Asset extraction). An asset's key covers everything its outputs can depend on: the plugin's
 * asset code, the game, how the inputs were picked, every input file's name and content, and the
 * core's output layout. The core can't see which inputs one asset reads, so all of them count:
 * change any file and every asset rebuilds. Kept next to the outputs, so deleting the folder
 * forgets them too.
 */

const STAMPS_FILE = '.extract-stamps.json';
/** Bump when what the writer writes changes (its layout, or the SVG it draws), so old outputs are
 * rebuilt: the core's version (coreVersion) is not bumped when the writer changes. stamps.test.ts
 * pins the SVG to this number. 2: maps lost their backdrop (MAP-08, 2026-12-10), and Super
 * Mario 64's maps built before it stayed black, "up to date". */
export const OUTPUT_LAYOUT_VERSION = 2;
const HASH_CHUNK_BYTES = 1 << 20;

/* v3 records each asset's files and index entries; an older file (an earlier build) just means
 * everything rebuilds */
const StampSchema = z.object({
    key: z.string(),
    files: z.array(z.string()),
    index: AssetIndexSchema,
});
const StampsSchema = z.object({
    schemaVersion: z.literal(3),
    assets: z.record(z.string(), StampSchema),
});
const OlderStampsSchema = z.object({ schemaVersion: z.union([z.literal(1), z.literal(2)]) });

type Stamp = z.infer<typeof StampSchema>;

const byKey = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0);

/* the key of an asset whose last build failed: never up to date, but its earlier entries stand */
const FAILED_KEY = '';

/* Past this size an input is known by its size and modification time, not its contents: a
 * texture pack can be tens of gigabytes (MM Reloaded 4K: 24 GB), and every run would read it all. */
export const FULL_HASH_MAX_BYTES = 256 * 1024 * 1024;

/** What identifies an input's contents for the run key. */
export function fileIdentity(file: string, fullHashMaxBytes = FULL_HASH_MAX_BYTES): string {
    const stat = fs.statSync(file);
    /* inode and change time too: a copy that keeps size and mtime (`cp -p`, rsync -a, unzip)
     * still gets a new inode or ctime, which nobody can set back */
    return stat.size > fullHashMaxBytes
        ? `size ${stat.size}, modified ${stat.mtimeMs}, inode ${stat.ino}, changed ${stat.ctimeMs}`
        : sha256File(file);
}

function sha256File(file: string): string {
    const hash = crypto.createHash('sha256');
    const fd = fs.openSync(file, 'r');
    try {
        const chunk = Buffer.alloc(HASH_CHUNK_BYTES);
        for (;;) {
            const n = fs.readSync(fd, chunk, 0, chunk.length, null);
            if (n === 0) break;
            hash.update(chunk.subarray(0, n));
        }
    } finally {
        fs.closeSync(fd);
    }
    return hash.digest('hex');
}

export interface StampInputs {
    /** the writer's encoders (SVG, PNG) are core code: a new core rebuilds */
    coreVersion: string;
    code: string;
    wasm?: readonly WasmFile[];
    gameId: string;
    pick: string;
    inputs: readonly string[];
    inputRoot?: string;
    namedInputs?: ReadonlyArray<{ path: string; name: string }>;
}

/** The part of every asset's key shared by one run: code, game, pick and input contents. */
export function runKey(run: StampInputs): string {
    const hash = crypto.createHash('sha256');
    hash.update(JSON.stringify([OUTPUT_LAYOUT_VERSION, run.coreVersion, run.gameId, run.pick]));
    hash.update(crypto.createHash('sha256').update(run.code).digest('hex'));
    for (const { file, bytes } of run.wasm ?? [])
        hash.update(`${file}:${crypto.createHash('sha256').update(bytes).digest('hex')}`);
    const files = run.inputs
        .map(p => [inputName(p, run.inputRoot), fileIdentity(p)] as const)
        .concat((run.namedInputs ?? []).map(n => [n.name, fileIdentity(n.path)] as const))
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    hash.update(JSON.stringify(files));
    return hash.digest('hex');
}

/* Location ids are kept only in manifest.json, not in their own files: a run that rewrote it
 * without them leaves every map file in place, so the files alone can't say they're listed. */
function listedLocations(outDir: string): ReadonlySet<string> {
    const file = path.join(outDir, 'manifest.json');
    /* none yet (first run) lists nothing; any asset with locations then rebuilds */
    if (!fs.existsSync(file)) return new Set();
    const json: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    /* one whose pins carry retired fields lists nothing current: its locations rebuild */
    if (usesRetiredPinFields(json)) return new Set();
    return new Set(Object.keys(LocalManifestSchema.parse(json).locations));
}

/* The shared floors manifest.json lists, as for locations. */
function listedSharedLayers(outDir: string): ReadonlySet<string> {
    const file = path.join(outDir, 'manifest.json');
    if (!fs.existsSync(file)) return new Set();
    const json: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (usesRetiredPinFields(json)) return new Set();
    return new Set((LocalManifestSchema.parse(json).sharedLayers ?? []).map(l => l.id));
}

function readStamps(file: string): Record<string, Stamp> {
    /* No stamps yet (first run, or the folder was cleared) is the normal start: build all. */
    if (!fs.existsSync(file)) return {};
    const json: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (OlderStampsSchema.safeParse(json).success) return {};
    return StampsSchema.parse(json).assets;
}

export class AssetStamps {
    private readonly assets: Record<string, Stamp>;
    private readonly file: string;
    private readonly locations: ReadonlySet<string>;
    private readonly sharedLayers: ReadonlySet<string>;
    /** whether the stamps record every asset's index entries (none yet, or an older file: no) */
    readonly knowIndex: boolean;

    constructor(
        private readonly outDir: string,
        private readonly key: string,
    ) {
        this.file = path.join(outDir, STAMPS_FILE);
        this.assets = readStamps(this.file);
        this.locations = listedLocations(outDir);
        this.sharedLayers = listedSharedLayers(outDir);
        this.knowIndex = Object.keys(this.assets).length > 0;
    }

    /** true when an earlier run built this asset with the same key, its files are all there and
     * manifest.json still lists its locations */
    isUpToDate(assetId: string): boolean {
        const stamp = this.assets[assetId];
        return (
            stamp?.key === this.key &&
            stamp.files.every(f => fs.existsSync(path.join(this.outDir, f))) &&
            stamp.index.locations.every(id => this.locations.has(id)) &&
            stamp.index.sharedLayers.every(id => this.sharedLayers.has(id))
        );
    }

    /** Whether every stamped part, listed this run or not, carries this run's key: its code (and
     * wasm), game, pick and every input file. A key made of the inputs alone is no match: the key
     * is one hash of all of them, so a part kept from another code never equals it. A part whose
     * build failed has no key, and no stamps at all match nothing. */
    allMatchKey(): boolean {
        const stamps = Object.values(this.assets);
        return stamps.length > 0 && stamps.every(stamp => stamp.key === this.key);
    }

    /** Whether every one of these locations (the maps a manifest lists) is one a stamp carrying
     * this run's key lists: a map built before stamps existed, or one whose stamp is gone, is not
     * covered, whatever the stamps that are there say. */
    coversLocations(ids: Iterable<string>): boolean {
        const covered = new Set(
            Object.values(this.assets)
                .filter(stamp => stamp.key === this.key)
                .flatMap(stamp => stamp.index.locations),
        );
        return [...ids].every(id => covered.has(id));
    }

    /** Whether each of these parts has a stamp carrying this run's key: built or kept by this code. */
    coversParts(ids: Iterable<string>): boolean {
        return [...ids].every(id => this.assets[id]?.key === this.key);
    }

    /** The index entries an earlier run recorded for this asset (none if it never built). */
    indexOf(assetId: string): AssetIndex {
        return (
            this.assets[assetId]?.index ?? {
                entries: [],
                locations: [],
                notes: [],
                labels: [],
                sharedLayers: [],
            }
        );
    }

    /** The files an earlier run recorded for an asset it built (one that's up to date). */
    getFiles(assetId: string): readonly string[] {
        const stamp = this.assets[assetId];
        guard(stamp, `${assetId} has no stamp`);
        return stamp.files;
    }

    /** The format an earlier run's files for an asset are in (none if it built no picture). */
    formatOf(assetId: string): 'png' | 'webp' | null {
        return filesFormat(this.assets[assetId]?.files ?? []);
    }

    built(assetId: string, written: { files: string[]; index: AssetIndex }): void {
        this.assets[assetId] = { key: this.key, ...written };
    }

    /** Rebuild it next time, but keep what it last built listed: one bad build hides nothing. */
    failed(assetId: string): void {
        const stamp = this.assets[assetId];
        if (stamp) stamp.key = FAILED_KEY;
    }

    save(): void {
        /* by id, not by the order builder threads finished in, so a rerun writes the same file */
        const assets = Object.fromEntries(Object.entries(this.assets).sort(byKey));
        const stamps = { schemaVersion: 3, assets };
        /* replaced whole (MAP-323): saved after every part, so a kill mid-write can't leave half a file */
        const temp = `${this.file}.tmp`;
        fs.writeFileSync(temp, `${JSON.stringify(stamps, null, 2)}\n`);
        replaceFile(temp, this.file);
    }
}
