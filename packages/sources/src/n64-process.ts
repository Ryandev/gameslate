import fs from 'node:fs';
import type { N64RamAnchor } from '@gameslate/sdk/plugin';
import {
    bootAnchors,
    N64Memory,
    n64BuildId,
    liveRdramBases,
    readN64Rom,
    ROM_HEAD_BYTES,
    searchableRegions,
    SIGNATURE_BYTES,
    toBigEndianRom,
    type ConsoleMemory,
    type N64Rom,
    type ProcessMemory,
} from './n64.js';
import { LiveCopyPicker } from './n64-live-copy.js';
import { MemorySearches, searchJob } from './n64-search.js';

/*
 * Attaching to an emulator running an N64 game: which game comes from the ROM file on its
 * command line (any emulator that takes the ROM as an argument: Gopher64, RetroArch, mupen64plus),
 * and its RAM from the game's own boot code (n64.ts).
 */

const ROM_FILE = /\.(z64|n64|v64)$/i;

/** The start of a ROM file, or null when it can't be read. */
export function readRomHead(path: string): Uint8Array | null {
    let fd: number | null = null;
    try {
        fd = fs.openSync(path, 'r');
        const head = new Uint8Array(ROM_HEAD_BYTES);
        /* readN64Rom takes what's there: a file too short for the later anchor still has the
         * header and entry code (and refuses one without them) */
        return head.subarray(0, fs.readSync(fd, head, 0, ROM_HEAD_BYTES, 0));
    } catch {
        /* a ROM-named argument that isn't a readable file is not the game */
        return null;
    } finally {
        if (fd !== null) fs.closeSync(fd);
    }
}

/** The N64 game an emulator was started with, and its file: the first ROM file among its arguments. */
export function romFileFromCommandLine(
    args: readonly string[],
    readHead: (path: string) => Uint8Array | null = readRomHead,
): { rom: N64Rom; path: string } | null {
    for (const arg of args) {
        if (!ROM_FILE.test(arg)) continue;
        const head = readHead(arg);
        const rom = head ? readN64Rom(head) : null;
        if (rom) return { rom, path: arg };
    }
    return null;
}

/** The N64 game an emulator was started with: the first ROM file among its arguments. */
export function romFromCommandLine(
    args: readonly string[],
    readHead: (path: string) => Uint8Array | null = readRomHead,
): N64Rom | null {
    return romFileFromCommandLine(args, readHead)?.rom ?? null;
}

/** `length` bytes of a ROM file from `offset` (word-aligned), big-endian whatever order it was
 * dumped in; null when the file is missing or too short. Other errors (EACCES, EIO) throw, with
 * their own message. */
export function readRomBytes(path: string, offset: number, length: number): Uint8Array | null {
    let fd: number | null = null;
    try {
        fd = fs.openSync(path, 'r');
        /* the first word tells the dump's byte order: put it before the bytes and convert both */
        const image = new Uint8Array(4 + length);
        if (fs.readSync(fd, image, 0, 4, 0) !== 4) return null;
        if (fs.readSync(fd, image, 4, length, offset) !== length) return null;
        return toBigEndianRom(image)?.slice(4) ?? null;
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return null;
        throw e;
    } finally {
        if (fd !== null) fs.closeSync(fd);
    }
}

/**
 * The ROM with the code its plugin names as staying in RAM (BuildSupport.ramAnchor), read from
 * the file the ROM was matched in. Throws when that file hasn't those bytes: the anchor was
 * declared for this build, so a search without it would never find the game.
 */
export function withRamAnchor(
    rom: N64Rom,
    romPath: string,
    anchor: N64RamAnchor,
    readBytes: (path: string, offset: number, length: number) => Uint8Array | null = readRomBytes,
): N64Rom {
    const code = readBytes(romPath, anchor.romOffset, SIGNATURE_BYTES);
    if (code?.length !== SIGNATURE_BYTES)
        throw new Error(
            `${romPath} has no ${SIGNATURE_BYTES} bytes at 0x${anchor.romOffset.toString(16)} for ${rom.gameCode}'s RAM anchor`,
        );
    return { ...rom, ramAnchor: { ...anchor, code } };
}

/** How long the search may find nothing before it says so. */
export const RAM_NOT_FOUND_MS = 60_000;

const backgroundSearches = new MemorySearches();
const backgroundPicker = new LiveCopyPicker();

/**
 * The emulated console's memory, or null while its RAM is still being searched for in the
 * background, or the game hasn't booted yet (its code isn't in RAM): callers retry. `memPath` is
 * the process's memory file (`/proc/<pid>/mem`). Throws when the game's RAM shows up in more than
 * one place and no copy is clearly the live one (LiveCopyPicker).
 */
export function n64MemoryOf(
    mem: ProcessMemory,
    rom: N64Rom,
    commandLine: readonly string[],
    search: { memPath: string; searches?: MemorySearches; picker?: LiveCopyPicker },
): ConsoleMemory | null {
    const { memPath, searches = backgroundSearches, picker = backgroundPicker } = search;
    const anchors = bootAnchors(rom);
    const keys = anchors.map((_, i) => `${memPath}:${n64BuildId(rom)}:${i}`);
    /* the entry code first; the later code only once that search found no live RAM */
    for (const [i, anchor] of anchors.entries()) {
        const key = keys[i] ?? '';
        const hits = searches.hits(key, () =>
            searchJob(memPath, searchableRegions(mem), anchor.needle),
        );
        if (hits === 'pending') return null;
        const bases = liveRdramBases(mem, hits, anchor);
        if (bases.length === 0) continue;
        /* a shadow copy beside the live one: tell them apart by which one changes */
        const rdram = bases.length === 1 ? bases[0] : picker.pick(key, mem, bases);
        if (rdram === 'pending') return null;
        if (rdram === undefined) continue;
        for (const k of keys) searches.forget(k);
        return new N64Memory(mem, rdram, rom, commandLine);
    }
    /* every search finished and none found RAM: a game boots in seconds, so after this long its
     * code isn't coming, and the player is told rather than left with a blank screen (Mario
     * Tennis, 2026-12-05, drew over its boot code and was never found, silently) */
    const emptyMs = searches.emptyFor(keys[0] ?? '');
    if (emptyMs >= RAM_NOT_FOUND_MS)
        throw new Error(
            `${n64BuildId(rom)} is running, but its code wasn't found in the emulator's memory after ${Math.round(emptyMs / 1000)} s: the game may draw over its boot code (its build then needs a ramAnchor)`,
        );
    return null;
}
