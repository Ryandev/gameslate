import fs from 'node:fs';
import path from 'node:path';
import type { GameMemory, N64RamAnchor } from '@gameslate/sdk/plugin';
import { LiveCopyPicker } from './n64-live-copy.js';
import { RAM_NOT_FOUND_MS } from './n64-process.js';
import { MemorySearches, searchJob } from './n64-search.js';
import { SIGNATURE_BYTES, type ProcessMemory } from './n64.js';
import {
    livePsxRamBases,
    PSX_RAM_BYTES,
    psxBootAnchors,
    psxBuildId,
    PsxMemory,
    psxSearchableRegions,
    readPsxBootExe,
    readPsxDisc,
    type PsxDisc,
    type ReadDiscSlice,
} from './psx.js';

/*
 * Attaching to an emulator running a PlayStation (PSX) game: which game comes from the disc image
 * (`.cue`, `.m3u`, `.bin`, `.img`, `.iso`) on its command line, and its 2 MB RAM from the boot
 * PS-X EXE's code (`psx.ts`).
 */

const DISC_ARG = /\.(cue|m3u|bin|img|iso)$/i;
const CUE_EXT = /\.cue$/i;
const M3U_EXT = /\.m3u$/i;
const MAX_TEXT_DESCRIPTOR_BYTES = 65536;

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

export interface DiscFs {
    readText(filePath: string): string | null;
    openSliceReader<T>(filePath: string, run: (readSlice: ReadDiscSlice) => T): T | null;
}

const nodeDiscFs: DiscFs = {
    readText(filePath: string): string | null {
        try {
            const stat = fs.statSync(filePath);
            if (!stat.isFile() || stat.size > MAX_TEXT_DESCRIPTOR_BYTES) return null;
            return fs.readFileSync(filePath, 'utf8');
        } catch {
            return null;
        }
    },
    openSliceReader<T>(filePath: string, run: (readSlice: ReadDiscSlice) => T): T | null {
        let fd: number | null = null;
        try {
            const stat = fs.statSync(filePath);
            if (!stat.isFile()) return null;
            fd = fs.openSync(filePath, 'r');
            const activeFd = fd;
            const fileSize = stat.size;
            return run((offset, length) => {
                if (offset < 0 || length <= 0 || offset + length > fileSize) return null;
                const buf = new Uint8Array(length);
                return fs.readSync(activeFd, buf, 0, length, offset) === length ? buf : null;
            });
        } catch {
            return null;
        } finally {
            if (fd !== null) fs.closeSync(fd);
        }
    },
};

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
        const disc = discFs.openSliceReader(trackPath, readPsxDisc);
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
    return discFs.openSliceReader(trackPath, readSlice => {
        const boot = readPsxBootExe(readSlice);
        if (!boot || offset < 0 || offset + length > boot.exe.length) return null;
        return boot.exe.slice(offset, offset + length);
    });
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
): GameMemory | null {
    const { memPath, searches = backgroundSearches, picker = backgroundPicker } = search;
    const anchors = psxBootAnchors(disc);
    const id = psxBuildId(disc);
    const keys = anchors.map((_, i) => `${memPath}:psx:${id}:${i}`);
    for (const [i, anchor] of anchors.entries()) {
        const key = keys[i] ?? '';
        const hits = searches.hits(key, () =>
            searchJob(memPath, psxSearchableRegions(mem), anchor.needle),
        );
        if (hits === 'pending') return null;
        const bases = livePsxRamBases(mem, hits, anchor);
        if (bases.length === 0) continue;
        const ramBase = bases.length === 1 ? bases[0] : picker.pick(key, mem, bases, PSX_RAM_BYTES);
        if (ramBase === 'pending') return null;
        if (ramBase === undefined) continue;
        for (const k of keys) searches.forget(k);
        return new PsxMemory(mem, ramBase, disc, commandLine);
    }
    const emptyMs = searches.emptyFor(keys[0] ?? '');
    if (emptyMs >= RAM_NOT_FOUND_MS) {
        throw new Error(
            `${id} is running, but its code wasn't found in the emulator's memory after ${Math.round(emptyMs / 1000)} s: the game may overwrite its boot code (its build then needs a ramAnchor)`,
        );
    }
    return null;
}
