import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { LiveCopyPicker, SAMPLE_GAP_MS } from '../common/live-copy.js';
import {
    n64MemoryOf,
    RAM_NOT_FOUND_MS,
    readRomBytes,
    readRomHead,
    romFromCommandLine,
    withRamAnchor,
} from './n64-process.js';
import { RDRAM_BYTES, readN64Rom } from './n64.js';
import type { ProcessMemory } from '../common/console-memory.js';
import { MemorySearches, searchJob } from '../common/ram-search.js';
import { RamNotFoundError } from '../common/ram-locator.js';
import { fakeEmulator, fakeRom, reorder } from './testing/n64-fakes.js';

/* A search runs in a worker; under the full suite's load it can take longer than waitFor's 1 s default
 * (2026-12-04: ENOENT reported after 1371 ms). The answer is the same, just later. */
const SEARCH_WAIT = { timeout: 5000 };

/* Attaching to an emulator: the game from its command line, its RAM once it has booted. */

describe('romFromCommandLine', () => {
    const files: Record<string, Uint8Array> = {
        '/roms/game.v64': reorder(fakeRom(), [1, 0, 3, 2]),
        '/roms/notes.z64': new Uint8Array(0x1040),
    };
    const readHead = (path: string) => files[path]?.subarray(0, 0x1040) ?? null;

    it('takes the first argument that is a ROM file, in any dump order', () => {
        const rom = romFromCommandLine(['gopher64', '--fullscreen', '/roms/game.v64'], readHead);
        expect(rom).toMatchObject({ gameCode: 'NTST', version: 2 });
    });

    it('skips arguments that are not ROMs: other extensions, unreadable or not a ROM inside', () => {
        expect(
            romFromCommandLine(['retroarch', '-L', 'core.so', '/roms/gone.z64'], readHead),
        ).toBeNull();
        expect(romFromCommandLine(['emu', '/roms/notes.z64'], readHead)).toBeNull();
        expect(
            romFromCommandLine(['emu', '/roms/notes.z64', '/roms/game.v64'], readHead)?.gameCode,
        ).toBe('NTST');
    });

    it("finds the ROM in RetroArch's command line, as `gameslate-plugin verify` starts it", () => {
        const rom = '/roms/Legend of Zelda, The - Ocarina of Time (U) (V1.2) [!].V64';
        const retroarch = [
            '/emu/RetroArch-Linux-x86_64.AppImage',
            '-L',
            '/emu/cores/mupen64plus_next_libretro.so',
            rom,
            '-e',
            '1',
            '--appendconfig',
            '/emu/retroarch.cfg',
        ];
        const read = (path: string) =>
            path === rom ? (files['/roms/game.v64']?.subarray(0, 0x1040) ?? null) : null;
        expect(romFromCommandLine(retroarch, read)).toMatchObject({ gameCode: 'NTST', version: 2 });
    });
});

describe('n64MemoryOf', () => {
    /* The emulator's memory as a file laid out by address, like /proc/<pid>/mem. */
    function memoryFile(bytes: Uint8Array, at: number): string {
        const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-n64-')), 'mem');
        const fd = fs.openSync(file, 'w');
        fs.writeSync(fd, bytes, 0, bytes.length, at);
        fs.closeSync(fd);
        return file;
    }

    it("searches in the background, then reads the console's memory", async () => {
        const rom = fakeRom();
        const parsed = romFromCommandLine(['emu', 'x.z64'], () => rom.subarray(0, 0x1040));
        if (!parsed) throw new Error('no rom');
        const emulator = fakeEmulator(rom, 0x100000n, 0x2000);
        const file = memoryFile(emulator.ram, 0x100000);
        const searches = new MemorySearches();
        expect(n64MemoryOf(emulator, parsed, [], { memPath: file, searches })).toBeNull();
        const memory = await vi.waitFor(() => {
            const m = n64MemoryOf(emulator, parsed, ['emu', 'x.z64'], { memPath: file, searches });
            if (!m) throw new Error('still searching');
            return m;
        }, SEARCH_WAIT);
        expect(memory.buildId).toBe('NTST.2');
        expect(memory.read(0x80000318n, 4)?.readUInt32BE(0)).toBe(0x00800000);
    });

    /* ChimeraOS's RetroArch, 2026-12-01: Dr. Mario 64's RAM in a 512 MB mapping and a full shadow
     * copy in the heap, both with code at the entry point and a valid osMemSize. The live one is
     * the one that changes; before, the daemon refused to choose and the game never showed. */
    it('attaches to the copy that changes when the emulator keeps a shadow copy', async () => {
        const rom = fakeRom();
        const parsed = romFromCommandLine(['emu', 'x.z64'], () => rom.subarray(0, 0x1040));
        if (!parsed) throw new Error('no rom');
        const one = fakeEmulator(rom, 0x100000n, 0x2000);
        const copyAt = 0x2000;
        const shadowAt = 0x2000 + RDRAM_BYTES + 0x1000;
        const region = new Uint8Array(shadowAt + RDRAM_BYTES);
        region.set(one.ram.subarray(copyAt, copyAt + RDRAM_BYTES), copyAt);
        region.set(one.ram.subarray(copyAt, copyAt + RDRAM_BYTES), shadowAt);
        const start = 0x100000n;
        const emulator: ProcessMemory = {
            regions: () => [{ start, end: start + BigInt(region.length) }],
            read: (address, length) => {
                const at = Number(address - start);
                return at >= 0 && at + length <= region.length
                    ? region.subarray(at, at + length)
                    : null;
            },
        };
        const file = memoryFile(region, 0x100000);
        const searches = new MemorySearches();
        let now = 0;
        const picker = new LiveCopyPicker(() => now);
        const poll = () => n64MemoryOf(emulator, parsed, [], { memPath: file, searches, picker });
        await vi.waitFor(() => {
            poll();
            expect(
                searches.hits(`${file}:NTST.2:0`, () => searchJob(file, [], new Uint8Array(1))),
            ).not.toBe('pending');
        }, SEARCH_WAIT);
        expect(poll()).toBeNull();
        /* the game runs: its live copy changes, the shadow copy doesn't */
        for (let w = 0; w < 4000; w++) region[copyAt + 0x10000 + w * 4] = 7;
        now += SAMPLE_GAP_MS;
        const memory = poll();
        expect(memory?.read(0x80010000n, 1)).toBeTruthy();
        /* reads come from the live copy (bytes word-swapped in the emulator: byte 0 is guest +3) */
        expect(memory?.read(0x80010000n, 4)?.readUInt32BE(0)).toBe(0x00000007);
    });

    it('stays null for a game that has not booted', async () => {
        const rom = fakeRom();
        const parsed = romFromCommandLine(['emu', 'x.z64'], () => rom.subarray(0, 0x1040));
        if (!parsed) throw new Error('no rom');
        const blank = new Uint8Array(0x900000);
        const file = memoryFile(blank, 0x100000);
        const mem = {
            regions: () => [{ start: 0x100000n, end: 0x100000n + BigInt(blank.length) }],
            read: (_a: bigint, n: number) => new Uint8Array(n),
        };
        const searches = new MemorySearches();
        n64MemoryOf(mem, parsed, [], { memPath: file, searches });
        await vi.waitFor(() => {
            expect(
                searches.hits(`${file}:NTST.2`, () => searchJob(file, [], new Uint8Array(1))),
            ).toEqual([]);
        }, SEARCH_WAIT);
        expect(n64MemoryOf(mem, parsed, [], { memPath: file, searches })).toBeNull();
    });

    /* Regression: Mario Tennis drew over its boot code, and the UI stayed blank with no reason */
    it('says so when the game still is not found after a minute', async () => {
        const rom = fakeRom();
        const parsed = romFromCommandLine(['emu', 'x.z64'], () => rom.subarray(0, 0x1040));
        if (!parsed) throw new Error('no rom');
        const blank = new Uint8Array(0x900000);
        const file = memoryFile(blank, 0x100000);
        const mem = {
            regions: () => [{ start: 0x100000n, end: 0x100000n + BigInt(blank.length) }],
            read: (_a: bigint, n: number) => new Uint8Array(n),
        };
        let now = 0;
        const searches = new MemorySearches(() => now);
        const poll = () => n64MemoryOf(mem, parsed, [], { memPath: file, searches });
        await vi.waitFor(() => {
            poll();
            expect(
                searches.hits(`${file}:NTST.2:0`, () => searchJob(file, [], new Uint8Array(1))),
            ).toEqual([]);
        }, SEARCH_WAIT);
        expect(poll()).toBeNull();
        now += RAM_NOT_FOUND_MS - 1;
        /* the results expire and are searched again: still nothing, still within the minute */
        await vi.waitFor(() => {
            expect(poll()).toBeNull();
            expect(
                searches.hits(`${file}:NTST.2:0`, () => searchJob(file, [], new Uint8Array(1))),
            ).toEqual([]);
        }, SEARCH_WAIT);
        now += 1;
        expect(poll).toThrow(/NTST.2 is running, but its code wasn't found .* after 60 s/);
        /* its own class: Windows' reader keeps quiet about an emulator running another game */
        expect(poll).toThrow(RamNotFoundError);
    });
});

describe('a RAM anchor from the ROM file', () => {
    const rom = readN64Rom(fakeRom())!;

    it('reads the bytes big-endian from any dump order', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-rom-'));
        try {
            const z64 = fakeRom();
            const want = z64.subarray(0x1080, 0x10c0);
            for (const [name, image] of [
                ['a.z64', z64],
                ['a.v64', reorder(z64, [1, 0, 3, 2])],
                ['a.n64', reorder(z64, [3, 2, 1, 0])],
            ] as const) {
                fs.writeFileSync(path.join(dir, name), image);
                expect(readRomBytes(path.join(dir, name), 0x1080, 0x40), name).toEqual(want);
            }
            /* past the end of the file */
            expect(readRomBytes(path.join(dir, 'a.z64'), 0x10e0, 0x40)).toBeNull();
            expect(readRomBytes(path.join(dir, 'missing.z64'), 0, 4)).toBeNull();
            /* not a missing file: its own error, not "no bytes there" */
            expect(() => readRomBytes(dir, 0, 4)).toThrow(/EISDIR/);
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });

    it("takes the anchor's bytes from the matched ROM file, and refuses when it can't", () => {
        const code = new Uint8Array(64).fill(7);
        const anchor = { romOffset: 0x1300, ramAddress: 0x80042f50 };
        const read = (p: string, offset: number, length: number) =>
            p === '/roms/game.z64' && offset === 0x1300 && length === 64 ? code : null;
        expect(withRamAnchor(rom, '/roms/game.z64', anchor, read).ramAnchor).toEqual({
            ...anchor,
            code,
        });
        expect(() => withRamAnchor(rom, '/roms/other.z64', anchor, read)).toThrow(
            /\/roms\/other.z64 has no 64 bytes at 0x1300 for NTST's RAM anchor/,
        );
    });
});

describe('readRomHead', () => {
    it('SETTINGS-445: a FIFO named like a ROM is not a ROM and does not block the read', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-fifo-'));
        try {
            const fifo = path.join(dir, 'game.z64');
            execFileSync('mkfifo', [fifo]);
            expect(readRomHead(fifo)).toBeNull();
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });

    it('SETTINGS-445: a regular file gives its first bytes, and a missing one gives null', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-rom-'));
        try {
            const file = path.join(dir, 'game.z64');
            fs.writeFileSync(file, fakeRom());
            expect(readRomHead(file)?.length).toBe(fakeRom().length);
            expect(readRomHead(path.join(dir, 'gone.z64'))).toBeNull();
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });
});
