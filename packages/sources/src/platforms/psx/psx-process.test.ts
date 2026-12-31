import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GamePlugin } from '@mabelguide/sdk/plugin';
import { openPluginSession, type MemoryReader } from '../../memory.js';
import { osFor } from '../../os/current.js';
import type { MemoryRegion } from '../common/console-memory.js';
import { LiveCopyPicker, SAMPLE_GAP_MS } from '../common/live-copy.js';
import { MemorySearches, searchJob } from '../common/ram-search.js';
import {
    PSX_EXE_HEADER_BYTES,
    PSX_RAM_BYTES,
    PSX_RAW_SECTOR_BYTES,
    psxBuildId,
    readPsxDisc,
} from './psx-disc.js';
import { psxBootAnchors } from './psx.js';
import { createPsxPlatform } from './psx-platform.js';
import {
    discFileFromCommandLine,
    nodeDiscFs,
    parseCueTrackPath,
    parseM3uFirstEntry,
    psxMemoryOf,
    readPsxExeBytes,
    withPsxRamAnchor,
    type DiscFs,
} from './psx-process.js';
import {
    fakePsxEmulator,
    fakePsxImage,
    PSX_KERNEL_VECTOR,
    sliceReaderOf,
} from './testing/psx-fakes.js';

/* A search runs in a worker; under the full suite's load it can take longer than waitFor's 1 s
 * default (as in n64-process.test.ts). */
const SEARCH_WAIT = { timeout: 5000 };

describe('PSX command-line disc resolution and background RAM attach', () => {
    it('resolves .bin, .cue and .m3u command-line arguments to the underlying disc', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-psx-'));
        try {
            const { image } = fakePsxImage();
            const binPath = path.join(dir, 'Chrono.Cross.CD1.bin');
            const cuePath = path.join(dir, 'Chrono.Cross.CD1.cue');
            const m3uPath = path.join(dir, 'Chrono Cross.m3u');
            fs.writeFileSync(binPath, image);
            fs.writeFileSync(
                cuePath,
                'FILE "Chrono.Cross.CD1.bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n',
            );
            fs.writeFileSync(m3uPath, '# multi-disc\nChrono.Cross.CD1.cue\n');

            const fromCue = discFileFromCommandLine(['retroarch', '-L', 'beetle.so', cuePath]);
            const fromM3u = discFileFromCommandLine(['retroarch', m3uPath]);
            expect(fromCue?.path).toBe(binPath);
            expect(fromCue?.disc.serial).toBe('SLUS-01041');
            expect(fromM3u?.path).toBe(binPath);
            expect(psxBuildId(fromM3u!.disc)).toBe(psxBuildId(fromCue!.disc));

            const anchored = withPsxRamAnchor(fromCue!.disc, binPath, {
                romOffset: 0x1c00,
                ramAddress: 0x80011400,
            });
            expect(anchored.ramAnchor?.code.length).toBe(64);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('parses quoted and unquoted .cue FILE lines and .m3u playlists', () => {
        expect(parseCueTrackPath('FILE "disc 1.bin" BINARY', '/roms')).toBe('/roms/disc 1.bin');
        expect(parseCueTrackPath('FILE disc1.bin BINARY', '/roms')).toBe('/roms/disc1.bin');
        expect(parseM3uFirstEntry('\n# comment\ndisc1.cue\ndisc2.cue', '/roms')).toBe(
            '/roms/disc1.cue',
        );
    });

    it('searches 2 MB PSX RAM in a worker and picks the changing copy when shadowed', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-psx-mem-'));
        try {
            const { image, exe } = fakePsxImage();
            const binPath = path.join(dir, 'game.bin');
            fs.writeFileSync(binPath, image);
            const { disc } = discFileFromCommandLine(['emu', binPath])!;

            const shadow = fakePsxEmulator(exe, 0n, 0);
            const live = fakePsxEmulator(exe, BigInt(PSX_RAM_BYTES), 0);
            const memFile = path.join(dir, 'proc.mem');
            const combined = new Uint8Array(PSX_RAM_BYTES * 2);
            combined.set(shadow.ram, 0);
            combined.set(live.ram, PSX_RAM_BYTES);
            fs.writeFileSync(memFile, combined);

            let clock = 1000;
            const searches = new MemorySearches(() => clock);
            const picker = new LiveCopyPicker(() => clock);
            const procMem = {
                regions: () => [
                    { start: 0n, end: BigInt(PSX_RAM_BYTES) },
                    { start: BigInt(PSX_RAM_BYTES), end: BigInt(PSX_RAM_BYTES * 2) },
                ],
                read: (a: bigint, n: number) => shadow.read(a, n) ?? live.read(a, n),
            };
            const poll = () =>
                psxMemoryOf(procMem, disc, ['emu', binPath], {
                    memPath: memFile,
                    searches,
                    picker,
                });
            const key = `${memFile}:psx:${psxBuildId(disc)}:0`;

            await vi.waitFor(() => {
                expect(poll()).toBeNull();
                expect(searches.hits(key, () => searchJob(memFile, [], new Uint8Array(1)))).toEqual(
                    [
                        expect.objectContaining({ at: 0x10000n }),
                        expect.objectContaining({ at: BigInt(PSX_RAM_BYTES + 0x10000) }),
                    ],
                );
            }, SEARCH_WAIT);
            /* the search is done and the picker has its first sample: two copies, so still none */
            expect(poll()).toBeNull();

            /* the game runs: the live copy's words change, the shadow's don't */
            const liveView = new DataView(live.ram.buffer);
            for (let i = 0; i < 120; i++) liveView.setUint32(0x50000 + i * 4, i + 1, true);
            clock += SAMPLE_GAP_MS + 10;
            const attached = poll();
            expect(attached?.read(0x80050000n, 4)?.readUInt32LE(0)).toBe(1);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    /* Vagrant Story under mednafen_psx_hw, 2026-12-12: 1.5 s after launch, before the BIOS had
     * loaded the game, its boot code sat in a raw CD sector buffer in the heap without the header
     * sector before it. It was taken for RAM, and the game read as loading for good while its RAM
     * appeared seconds later. Each layout is caught by one check alone: raw sectors by their sync
     * (a kernel vector is planted where the buffer's console RAM would start), a cooked cache from
     * EXE+0x800 by the missing kernel. The buffer holds the EXE's sectors 1 to 4, so both the boot
     * anchor (+0x800) and the later one (+0x1800) match in it. */
    it.each(['raw', 'cooked'] as const)(
        'passes over the boot code in a %s CD sector buffer and attaches once RAM holds it',
        async layout => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-psx-sectors-'));
            try {
                const { image, exe } = fakePsxImage();
                const binPath = path.join(dir, 'game.bin');
                fs.writeFileSync(binPath, image);
                const { disc } = discFileFromCommandLine(['emu', binPath])!;
                const anchors = psxBootAnchors(disc);
                expect(anchors).toHaveLength(2);

                /* the heap: the sector buffer, then RAM's region, empty until the BIOS loads the game */
                const exeLba = 22;
                const bufferAt = 0x40000;
                const ramAt = PSX_RAM_BYTES * 2;
                const process = new Uint8Array(ramAt + PSX_RAM_BYTES);
                const buffer =
                    layout === 'raw'
                        ? image.subarray(
                              (exeLba + 1) * PSX_RAW_SECTOR_BYTES,
                              (exeLba + 5) * PSX_RAW_SECTOR_BYTES,
                          )
                        : exe.subarray(PSX_EXE_HEADER_BYTES);
                process.set(buffer, bufferAt);
                const dataAt = layout === 'raw' ? bufferAt + 24 : bufferAt;
                if (layout === 'raw') {
                    /* where each anchor's hit puts the console's RAM start */
                    for (const anchor of anchors) {
                        const sectors = Math.floor(anchor.romOffset / 2048) - 1;
                        const hit =
                            dataAt + sectors * PSX_RAW_SECTOR_BYTES + (anchor.romOffset % 2048);
                        process.set(PSX_KERNEL_VECTOR, hit - anchor.ramOffset + 0x80);
                    }
                }
                const memFile = path.join(dir, 'proc.mem');
                fs.writeFileSync(memFile, process);
                const procMem = {
                    regions: () => [
                        { start: 0n, end: BigInt(ramAt) },
                        { start: BigInt(ramAt), end: BigInt(process.length) },
                    ],
                    read: (a: bigint, n: number) => {
                        const at = Number(a);
                        return at >= 0 && at + n <= process.length
                            ? process.subarray(at, at + n)
                            : null;
                    },
                };
                let clock = 1000;
                const searches = new MemorySearches(() => clock);
                const search = { memPath: memFile, searches, picker: new LiveCopyPicker() };
                const keys = anchors.map((_, i) => `${memFile}:psx:${psxBuildId(disc)}:${i}`);
                const settled = (key: string) =>
                    searches.hits(key, () => searchJob(memFile, [], new Uint8Array(1)));
                /* both anchors searched and judged: each matched in the buffer, neither taken */
                await vi.waitFor(() => {
                    expect(psxMemoryOf(procMem, disc, [], search)).toBeNull();
                    for (const key of keys) expect(settled(key)).toHaveLength(1);
                }, SEARCH_WAIT);
                expect(psxMemoryOf(procMem, disc, [], search)).toBeNull();

                /* the BIOS loads the game into RAM; the next search finds it there */
                process.set(fakePsxEmulator(exe, 0n, 0).ram, ramAt);
                fs.writeFileSync(memFile, process);
                clock += 10_000;
                const memory = await vi.waitFor(() => {
                    const m = psxMemoryOf(procMem, disc, [], search);
                    if (!m) throw new Error('still searching');
                    return m;
                }, SEARCH_WAIT);
                new DataView(process.buffer).setUint32(ramAt + 0x71234, 0xdeadbeef, true);
                expect(memory.read(0x80071234n, 4)?.readUInt32LE(0)).toBe(0xdeadbeef);
            } finally {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        },
    );

    /* Beetle PSX and PCSX-ReARMed map RAM's four hardware mirrors from one memfd at offset 0: the
     * background search must carry that identity to the hits, or the mirrors look like four copies */
    it("attaches to mirrors of one shared mapping as one RAM, found by the worker's search", async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-psx-mirror-'));
        try {
            const { image, exe } = fakePsxImage();
            const disc = readPsxDisc(sliceReaderOf(image))!;
            const ram = fakePsxEmulator(exe, 0n, 0).ram;
            new DataView(ram.buffer).setUint32(0x71234, 0xdeadbeef, true);
            const mirrors = [0, 1, 2, 3].map(k => BigInt(k * PSX_RAM_BYTES));
            const memFile = path.join(dir, 'proc.mem');
            const file = new Uint8Array(PSX_RAM_BYTES * 4);
            for (const start of mirrors) file.set(ram, Number(start));
            fs.writeFileSync(memFile, file);

            const procMem = {
                regions: () =>
                    mirrors.map(start => ({
                        start,
                        end: start + BigInt(PSX_RAM_BYTES),
                        shared: { id: '00:01:1025', fileOffset: 0n },
                    })),
                read: (a: bigint, n: number) => {
                    const at = Number(a);
                    return at >= 0 && at + n <= file.length ? file.subarray(at, at + n) : null;
                },
            };
            const searches = new MemorySearches();
            const picker = new LiveCopyPicker();
            const pick = vi.spyOn(picker, 'pick');
            const memory = await vi.waitFor(() => {
                const m = psxMemoryOf(procMem, disc, [], { memPath: memFile, searches, picker });
                expect(m).not.toBeNull();
                return m;
            }, SEARCH_WAIT);
            expect(pick).not.toHaveBeenCalled();
            expect(memory?.read(0x80071234n, 4)?.readUInt32LE(0)).toBe(0xdeadbeef);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('a PlayStation game in a process with no memory file (Windows)', () => {
    /* WINMEM-04: the same search, through the process reader's own reads on this thread: the
     * memory file named doesn't exist, so a worker reading it would fail */
    it("WINMEM-04: finds RAM by the disc's code through the reader's reads", async () => {
        const { image, exe } = fakePsxImage();
        const disc = readPsxDisc(sliceReaderOf(image))!;
        const ram = fakePsxEmulator(exe, 0n, 0).ram;
        new DataView(ram.buffer).setUint32(0x71234, 0xdeadbeef, true);
        const ramAt = 0x7ff6_0000_0000n;
        const procMem = {
            regions: () => [
                { start: 0x10000n, end: 0x10000n + BigInt(PSX_RAM_BYTES) },
                { start: ramAt, end: ramAt + BigInt(PSX_RAM_BYTES) },
            ],
            read: (a: bigint, n: number) => {
                const at = Number(a - ramAt);
                if (a >= 0x10000n && a + BigInt(n) <= 0x10000n + BigInt(PSX_RAM_BYTES)) {
                    return new Uint8Array(n);
                }
                return at >= 0 && at + n <= ram.length ? ram.slice(at, at + n) : null;
            },
        };
        const search = {
            memPath: 'win32:4242',
            readThroughMemory: true,
            searches: new MemorySearches(),
            picker: new LiveCopyPicker(),
        };
        const memory = await vi.waitFor(() => {
            const m = psxMemoryOf(procMem, disc, [], search);
            if (!m) throw new Error('still searching');
            return m;
        }, SEARCH_WAIT);
        expect(memory.read(0x80071234n, 4)?.readUInt32LE(0)).toBe(0xdeadbeef);
    });
});

describe('openPluginSession for a PlayStation game', () => {
    it("searches the reader's regions with their shared-mapping identity", () => {
        const disc = readPsxDisc(sliceReaderOf(fakePsxImage().image))!;
        const sharedReadableRegions = vi.fn((): MemoryRegion[] => []);
        const close = vi.fn();
        const reader: MemoryReader = {
            pid: process.pid,
            exePath: '/usr/bin/retroarch',
            buildId: null,
            isPie: true,
            moduleBase: 0n,
            symbols: new Map(),
            refreshMappings: () => {},
            isValidRange: () => false,
            resolveSymbol: () => null,
            read: () => null,
            findModule: () => null,
            imageRegions: () => [],
            readableRegions: () => {
                throw new Error('a PSX search must keep the shared-mapping identity');
            },
            sharedReadableRegions,
            running: () => true,
            close,
        };
        const plugin: GamePlugin = {
            gameId: 'g',
            stateSchemaVersion: 1,
            capabilities: [],
            supportedBuildIds: new Map([[psxBuildId(disc), { region: 'us' }]]),
            executableHints: [],
            createSession: () => null,
        };
        const image = sliceReaderOf(fakePsxImage().image);
        const platform = createPsxPlatform({
            discFs: {
                readText: () => null,
                stamp: () => ({ size: fakePsxImage().image.length, mtimeMs: 1 }),
                openSliceReader: (_p, run) => run(image),
            },
        });
        const identified = platform.identify(['retroarch', '/roms/game.bin']);
        if (!identified) throw new Error('not identified');
        /* the search has only started: no session yet, and the reader is closed */
        expect(openPluginSession(plugin, reader, identified, osFor('linux'))).toBeNull();
        expect(sharedReadableRegions).toHaveBeenCalled();
        expect(close).toHaveBeenCalled();
    });
});

describe('reading disc files', () => {
    let dir = '';
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-psx-fs-'));
    });
    afterEach(() => {
        vi.restoreAllMocks();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('is no disc when the named path is missing, under a file, or a folder', () => {
        const file = path.join(dir, 'notes.txt');
        fs.writeFileSync(file, 'x');
        fs.mkdirSync(path.join(dir, 'folder.bin'));
        const run = () => 'read';
        expect(nodeDiscFs.openSliceReader(path.join(dir, 'gone.bin'), run)).toBeNull();
        expect(nodeDiscFs.openSliceReader(path.join(file, 'x.bin'), run)).toBeNull();
        expect(nodeDiscFs.openSliceReader(path.join(dir, 'folder.bin'), run)).toBeNull();
        expect(nodeDiscFs.readText(path.join(dir, 'gone.cue'))).toBeNull();
    });

    /* a disc that can't be read, or a parser bug, is not "not a PSX disc" */
    it('throws what reading the disc throws', () => {
        const bin = path.join(dir, 'game.bin');
        fs.writeFileSync(bin, fakePsxImage().image);
        expect(() =>
            nodeDiscFs.openSliceReader(bin, () => {
                throw new Error('a parser bug');
            }),
        ).toThrow('a parser bug');
        vi.spyOn(fs, 'statSync').mockImplementation(() => {
            throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        });
        expect(() => discFileFromCommandLine(['emu', bin])).toThrow(/EACCES/);
    });

    it("DISC-24: the image gives the disc's own serial, the one its SYSTEM.CNF names", () => {
        const { image } = fakePsxImage();
        const platform = createPsxPlatform({
            discFs: {
                readText: () => null,
                stamp: () => ({ size: image.length, mtimeMs: 1 }),
                openSliceReader: (_p, run) => run(sliceReaderOf(image)),
            },
        });
        const identified = platform.identify(['retroarch', '/roms/game.bin']);
        if (!identified) throw new Error('not identified');
        expect(identified.discSerial).toBeDefined();
        expect(identified.buildId.startsWith(`${identified.discSerial}.`)).toBe(true);
    });

    it('identifies a disc once until its file changes', () => {
        const { image } = fakePsxImage();
        const files = { size: image.length, mtimeMs: 1 };
        const reads: string[] = [];
        const discFs: DiscFs = {
            readText: () => null,
            stamp: () => ({ ...files }),
            openSliceReader: (p, run) => {
                reads.push(p);
                return run(sliceReaderOf(image));
            },
        };
        const first = discFileFromCommandLine(['emu', '/roms/cc.bin'], discFs);
        expect(discFileFromCommandLine(['emu', '/roms/cc.bin'], discFs)).toEqual(first);
        expect(reads).toEqual(['/roms/cc.bin']);
        expect(readPsxExeBytes('/roms/cc.bin', 0x900, 64, discFs)).toEqual(
            readPsxExeBytes('/roms/cc.bin', 0x900, 64, discFs),
        );
        expect(reads).toHaveLength(2);

        files.mtimeMs = 2;
        expect(discFileFromCommandLine(['emu', '/roms/cc.bin'], discFs)).toEqual(first);
        expect(reads).toHaveLength(3);
    });
});
