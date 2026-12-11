import fs from 'node:fs';
import path from 'node:path';
import type { N64RamAnchor } from '@gameslate/sdk/plugin';
import { LiveCopyPicker } from './n64-live-copy.js';
import { RAM_NOT_FOUND_MS } from './n64-process.js';
import { MemorySearches, searchJob } from './n64-search.js';
import { SIGNATURE_BYTES, type ConsoleMemory, type ProcessMemory } from './n64.js';
import {
    PSX_RAM_BYTES,
    psxBuildId,
    readPsxBootExe,
    readPsxDisc,
    type PsxDisc,
    type ReadDiscSlice,
} from './psx-disc.js';
import { livePsxRamBases, psxBootAnchors, PsxMemory, psxSearchableRegions } from './psx.js';

/*
 * Attaching to an emulator running a PlayStation (PSX) game: which game comes from the disc image
 * (`.cue`, `.m3u`, `.bin`, `.img`, `.iso`) on its command line, and its 2 MB RAM from the boot
 * PS-X EXE's code (`psx.ts`).
 *
 * An `.m3u` playlist is identified by its first entry only: a multi-disc game (Chrono Cross)
 * keeps disc 1's build id after the player swaps discs, as nothing on the command line changes.
 */

const DISC_ARG = /\.(cue|m3u|bin|img|iso)$/i;
const CUE_EXT = /\.cue$/i;
const M3U_EXT = /\.m3u$/i;
const MAX_TEXT_DESCRIPTOR_BYTES = 65536;
const MAX_CACHED_READS = 16;

/** Extracts the first `FILE "..."` track path from a `.cue` sheet, resolved beside `cuePath`. */
export function parseCueTrackPath(cueText: string, cueDir: string): string | null {
    const quoted = /(?:^|\r|\n)\s*FILE\s+"([^"]+)"/i.exec(cueText);
    if (quoted?.[1]) return path.resolve(cueDir, quoted[1]);
    const unquoted = /(?:^|\r|\n)\s*FILE\s+(\S+)/i.exec(cueText);
    return unquoted?.[1] ? path.resolve(cueDir, unquoted[1]) : null;
}

/** Extracts the first non-comment entry from an `.m3u` playlist, resolved beside `m3uPath`. */
export function parseM3uFirstEntry(m3uText: string, m3uDir: string): string | null {
    for (const raw of m3uText.split(/\r?\n/)) {
        const line = raw.trim();
        if (line !== '' && !line.startsWith('#')) return path.resolve(m3uDir, line);
    }
    return null;
}

/** What identifying a disc reads from the file system; a file that isn't there is null. */
export interface DiscFs {
    readText(filePath: string): string | null;
    /** when the file last changed and its size: a disc is read again only once these change */
    stamp(filePath: string): { size: number; mtimeMs: number } | null;
    openSliceReader<T>(filePath: string, run: (readSlice: ReadDiscSlice) => T): T | null;
}

/* A path the command line names that isn't a file (gone, or a directory) is expected: it simply
 * isn't a disc. Any other failure (EACCES, EIO) is thrown. */
function fileStat(filePath: string): fs.Stats | null {
    try {
        const stat = fs.statSync(filePath);
        return stat.isFile() ? stat : null;
    } catch (e) {
        if (e instanceof Error && 'code' in e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) {
            return null;
        }
        throw e;
    }
}

export const nodeDiscFs: DiscFs = {
    readText(filePath: string): string | null {
        const stat = fileStat(filePath);
        if (!stat || stat.size > MAX_TEXT_DESCRIPTOR_BYTES) return null;
        return fs.readFileSync(filePath, 'utf8');
    },
    stamp(filePath: string) {
        const stat = fileStat(filePath);
        return stat ? { size: stat.size, mtimeMs: stat.mtimeMs } : null;
    },
    openSliceReader<T>(filePath: string, run: (readSlice: ReadDiscSlice) => T): T | null {
        const stat = fileStat(filePath);
        if (!stat) return null;
        const fd = fs.openSync(filePath, 'r');
        try {
            return run((offset, length) => {
                if (offset < 0 || length <= 0 || offset + length > stat.size) return null;
                const buf = new Uint8Array(length);
                return fs.readSync(fd, buf, 0, length, offset) === length ? buf : null;
            });
        } finally {
            fs.closeSync(fd);
        }
    },
};

/* Results of reading a disc file, by its path, size and change time: an emulator's command line
 * is matched on every scan, and identifying a disc reads and checksums its whole boot EXE. */
class StampedReads<T> {
    private readonly entries = new Map<string, { value: T }>();

    get(discFs: DiscFs, filePath: string, what: string, read: () => T): T | null {
        const stamp = discFs.stamp(filePath);
        if (!stamp) return null;
        const key = `${filePath}\0${stamp.size}\0${stamp.mtimeMs}\0${what}`;
        const known = this.entries.get(key);
        if (known) return known.value;
        const value = read();
        this.entries.set(key, { value });
        const oldest = this.entries.keys().next().value;
        if (this.entries.size > MAX_CACHED_READS && oldest !== undefined) {
            this.entries.delete(oldest);
        }
        return value;
    }
}

/* one cache per file system, so a test's fake files never answer for another's */
const discReads = new WeakMap<DiscFs, StampedReads<PsxDisc | null>>();
const exeReads = new WeakMap<DiscFs, StampedReads<Uint8Array | null>>();

function readsFor<T>(caches: WeakMap<DiscFs, StampedReads<T>>, discFs: DiscFs): StampedReads<T> {
    const known = caches.get(discFs);
    if (known) return known;
    const created = new StampedReads<T>();
    caches.set(discFs, created);
    return created;
}

function resolveDataTrackPath(argPath: string, discFs: DiscFs): string | null {
    let cur = argPath;
    if (M3U_EXT.test(cur)) {
        const text = discFs.readText(cur);
        if (!text) return null;
        const entry = parseM3uFirstEntry(text, path.dirname(cur));
        if (!entry) return null;
        cur = entry;
    }
    if (CUE_EXT.test(cur)) {
        const text = discFs.readText(cur);
        if (!text) return null;
        return parseCueTrackPath(text, path.dirname(cur));
    }
    return cur;
}

/** The PlayStation disc an emulator was started with, and its resolved data track path. */
export function discFileFromCommandLine(
    args: readonly string[],
    discFs: DiscFs = nodeDiscFs,
): { disc: PsxDisc; path: string } | null {
    for (const arg of args) {
        if (!DISC_ARG.test(arg)) continue;
        const trackPath = resolveDataTrackPath(arg, discFs);
        if (!trackPath) continue;
        const disc = readsFor(discReads, discFs).get(discFs, trackPath, 'disc', () =>
            discFs.openSliceReader(trackPath, readPsxDisc),
        );
        if (disc) return { disc, path: trackPath };
    }
    return null;
}

/** The PlayStation disc an emulator was started with; null when none is on its command line. */
export function discFromCommandLine(
    args: readonly string[],
    discFs: DiscFs = nodeDiscFs,
): PsxDisc | null {
    return discFileFromCommandLine(args, discFs)?.disc ?? null;
}

/** Reads `SIGNATURE_BYTES` at `offset` inside a disc's boot PS-X EXE file. */
export function readPsxExeBytes(
    trackPath: string,
    offset: number,
    length: number,
    discFs: DiscFs = nodeDiscFs,
): Uint8Array | null {
    const what = `exe@${offset}+${length}`;
    return readsFor(exeReads, discFs).get(discFs, trackPath, what, () =>
        discFs.openSliceReader(trackPath, readSlice => {
            const boot = readPsxBootExe(readSlice);
            if (!boot || offset < 0 || offset + length > boot.exe.length) return null;
            return boot.exe.slice(offset, offset + length);
        }),
    );
}

/** Attaches a plugin-declared `ramAnchor` (offset within the boot PS-X EXE) to `disc`. */
export function withPsxRamAnchor(
    disc: PsxDisc,
    trackPath: string,
    anchor: N64RamAnchor,
    readBytes: (path: string, offset: number, length: number) => Uint8Array | null = (p, o, l) =>
        readPsxExeBytes(p, o, l),
): PsxDisc {
    const code = readBytes(trackPath, anchor.romOffset, SIGNATURE_BYTES);
    if (code?.length !== SIGNATURE_BYTES) {
        throw new Error(
            `${trackPath} has no ${SIGNATURE_BYTES} bytes at 0x${anchor.romOffset.toString(16)} for ${disc.serial}'s RAM anchor`,
        );
    }
    return { ...disc, ramAnchor: { ...anchor, code } };
}

const backgroundSearches = new MemorySearches();
const backgroundPicker = new LiveCopyPicker();

/**
 * The emulated PlayStation's 2 MB memory, or null while the background search is pending or the
 * BIOS hasn't loaded the boot executable into RAM yet.
 */
export function psxMemoryOf(
    mem: ProcessMemory,
    disc: PsxDisc,
    commandLine: readonly string[],
    search: { memPath: string; searches?: MemorySearches; picker?: LiveCopyPicker },
): ConsoleMemory | null {
    const { memPath, searches = backgroundSearches, picker = backgroundPicker } = search;
    const anchors = psxBootAnchors(disc);
    const id = psxBuildId(disc);
    const keyOf = (anchorIndex: number) => `${memPath}:psx:${id}:${anchorIndex}`;
    for (const [i, anchor] of anchors.entries()) {
        const key = keyOf(i);
        const hits = searches.hits(key, () =>
            searchJob(memPath, psxSearchableRegions(mem), anchor.needle),
        );
        if (hits === 'pending') return null;
        const bases = livePsxRamBases(mem, hits, anchor);
        if (bases.length === 0) continue;
        const ramBase = bases.length === 1 ? bases[0] : picker.pick(key, mem, bases, PSX_RAM_BYTES);
        if (ramBase === 'pending') return null;
        if (ramBase === undefined) continue;
        for (const j of anchors.keys()) searches.forget(keyOf(j));
        return new PsxMemory(mem, ramBase, disc, commandLine);
    }
    const emptyMs = searches.emptyFor(keyOf(0));
    if (emptyMs >= RAM_NOT_FOUND_MS) {
        throw new Error(
            `${id} is running, but its code wasn't found in the emulator's memory after ${Math.round(emptyMs / 1000)} s: the game may overwrite its boot code (its build then needs a ramAnchor), or, launched from an .m3u, be on a later disc (only the playlist's first disc is identified)`,
        );
    }
    return null;
}
