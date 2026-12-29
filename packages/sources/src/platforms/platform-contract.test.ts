import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ProcessMemory } from './common/console-memory.js';
import { LiveCopyPicker, SAMPLE_GAP_MS } from './common/live-copy.js';
import { RAM_NOT_FOUND_MS } from './common/ram-locator.js';
import { MemorySearches } from './common/ram-search.js';
import { RDRAM_BYTES, ROM_HEAD_BYTES } from './n64/n64.js';
import type { N64RamAnchor } from '@gameslate/sdk/plugin';
import { createN64Platform, type N64Files } from './n64/n64-platform.js';
import { fakeEmulator, fakeRom } from './n64/testing/n64-fakes.js';
import { PLATFORMS, type Platform } from './platform.js';
import { PSX_EXE_HEADER_BYTES, PSX_RAM_BYTES, psxBuildId, readPsxDisc } from './psx/psx-disc.js';
import { createPsxPlatform, type PsxFiles } from './psx/psx-platform.js';
import { createDreamcastPlatform } from './dreamcast/dreamcast-platform.js';
import {
    FakeFlycast,
    fakeGdi,
    fakeIpBin,
    fakeRawTrack,
} from './dreamcast/testing/dreamcast-fakes.js';
import { createGameCubePlatform } from './gamecube/gamecube-platform.js';
import { FakeDolphin, fakeGameCubeDisc } from './gamecube/testing/gamecube-fakes.js';
import { createPs3Platform } from './ps3/ps3-platform.js';
import { FakeRpcs3, fakePs3GameSfo } from './ps3/testing/ps3-fakes.js';
import {
    FAKE_BUILD_ID,
    fakePeHead,
    FakeXenia,
    fakeXbox360Iso,
} from './xbox360/testing/xbox360-fakes.js';
import { createXbox360Platform } from './xbox360/xbox360-platform.js';
import { createSnesPlatform } from './snes/snes-platform.js';
import {
    FAKE_SNES9X_BYTES,
    FAKE_WRAM_MARK,
    fakeSnes9x,
    fakeSnesRom,
} from './snes/testing/snes-fakes.js';
import { fakePsxEmulator, fakePsxImage, sliceReaderOf } from './psx/testing/psx-fakes.js';

/*
 * What every console behind the Platform interface does, checked against a fake emulator: a
 * new platform adds a fixture here and gets these checks (docs/platforms.md).
 */

type Files = ReadonlyMap<string, Uint8Array>;

interface PlatformFixture {
    id: string;
    /** the program its emulator's command line starts with, when the platform reads only that
     * program's (an Xbox 360 disc is read only from Xenia's own command line, not its launchers') */
    program?: string;
    /** the platform, reading files from `files` instead of the disk */
    create(files: Files): Platform;
    /** where its game image sits, named as its emulators take it */
    imageFile: string;
    image: Uint8Array;
    /** the files beside the image a game needs (a PS3 game's PARAM.SFO, a Dreamcast `.gdi`'s
     * tracks) */
    companions: Files;
    /** the file the image is read from and named by, when it isn't the one on the command line
     * (a Dreamcast `.gdi` names the track IP.BIN is in) */
    imagePath?: string;
    /** the bytes its sha1 is of, when they aren't the image file's (a `.gdi`'s data tracks) */
    pinned?: Uint8Array;
    buildId: string;
    /** an emulator process with the console's RAM after the game booted, once at each of
     * `copies` (placed that many bytes into a mapping), or with no game's RAM for none */
    emulator(copies: readonly number[]): { mem: ProcessMemory; memPath: string };
    /** what a plugin reads at a console address once attached */
    probe: { address: bigint; bytes: Uint8Array };
    /** a RAM anchor whose bytes are in the image, and the bytes, or 'refused' for a console
     * whose RAM is found without one */
    anchor: { romOffset: number; ramAddress: number; code: Uint8Array } | 'refused';
    /** the anchor bytes the platform's image read from its file */
    anchoredCode(files: Files, anchor: N64RamAnchor): Uint8Array | undefined;
}

/* `fixture`'s files under `root`: its image and what goes beside it */
function filesOf(fixture: PlatformFixture, root = ''): Map<string, Uint8Array> {
    return new Map(
        [[fixture.imageFile, fixture.image] as const, ...fixture.companions].map(
            ([name, bytes]) => [path.join(root, name), bytes],
        ),
    );
}

const n64Files = (files: Files): N64Files => ({
    readHead: p => files.get(p)?.subarray(0, ROM_HEAD_BYTES) ?? null,
    readBytes: (p, offset, length) => files.get(p)?.slice(offset, offset + length) ?? null,
});
const psxFiles = (files: Files): PsxFiles => ({
    discFs: {
        readText: () => null,
        stamp: p => {
            const bytes = files.get(p);
            return bytes ? { size: bytes.length, mtimeMs: 1 } : null;
        },
        openSliceReader: (p, run) => {
            const bytes = files.get(p);
            return bytes ? run(sliceReaderOf(bytes)) : null;
        },
    },
});

const rom = fakeRom();
const psx = fakePsxImage();
const gameCubeDisc = fakeGameCubeDisc('TEST01', 2);
const dreamcastTrack = fakeRawTrack(fakeIpBin());
const xbox360Iso = fakeXbox360Iso();

const FIXTURES: PlatformFixture[] = [
    {
        id: 'n64',
        create: files => createN64Platform(n64Files(files)),
        imageFile: '/roms/game.z64',
        image: rom,
        companions: new Map(),
        buildId: 'NTST.2',
        emulator: copies => searchedEmulator(fakeEmulator(rom, 0n, 0).ram, RDRAM_BYTES, copies),
        probe: { address: 0x80000400n, bytes: rom.slice(0x1000, 0x1004) },
        anchor: { romOffset: 0x1040, ramAddress: 0x80000440, code: rom.slice(0x1040, 0x1080) },
        anchoredCode: (files, anchor) =>
            createN64Platform(n64Files(files))
                .identify(['emulator', '/roms/game.z64'])
                ?.withRamAnchor(anchor).rom.ramAnchor?.code,
    },
    {
        id: 'psx',
        create: files => createPsxPlatform(psxFiles(files)),
        imageFile: '/roms/game.bin',
        image: psx.image,
        companions: new Map(),
        buildId: psxBuildId(readPsxDisc(sliceReaderOf(psx.image))!),
        emulator: copies =>
            searchedEmulator(fakePsxEmulator(psx.exe, 0n, 0).ram, PSX_RAM_BYTES, copies),
        probe: {
            address: 0x80010000n,
            bytes: psx.exe.slice(PSX_EXE_HEADER_BYTES, PSX_EXE_HEADER_BYTES + 4),
        },
        anchor: { romOffset: 0x900, ramAddress: 0x80010100, code: psx.exe.slice(0x900, 0x940) },
        anchoredCode: (files, anchor) =>
            createPsxPlatform(psxFiles(files))
                .identify(['emulator', '/roms/game.bin'])
                ?.withRamAnchor(anchor).disc.ramAnchor?.code,
    },
    {
        id: 'ps3',
        create: files =>
            createPs3Platform({
                readSfo: p => files.get(p) ?? null,
                readHead: (p, n) => files.get(p)?.slice(0, n) ?? null,
                hdd0: () => '/home/user/.config/rpcs3/dev_hdd0',
            }),
        imageFile: '/games/game/PS3_GAME/USRDIR/EBOOT.BIN',
        /* an executable as a disc has it (signed and encrypted: SCE, not ELF) */
        image: Uint8Array.of(0x53, 0x43, 0x45, 0x00, 0x00, 0x00, 0x00, 0x02),
        companions: new Map([['/games/game/PS3_GAME/PARAM.SFO', fakePs3GameSfo()]]),
        buildId: 'TEST00001.01.02',
        emulator: copies => ({
            memPath: '/proc/1234/mem',
            mem:
                copies.length === 0
                    ? { regions: () => [], read: () => null }
                    : new FakeRpcs3({
                          bases: copies.map((_, i) => 0x3_0000_0000n + BigInt(i) * 0x6_0000_0000n),
                          lead: copies[0],
                      }),
        }),
        /* the ELF header's type and machine fields */
        probe: { address: 0x10010n, bytes: Uint8Array.of(0x00, 0x02, 0x00, 0x15) },
        anchor: 'refused',
        anchoredCode: () => undefined,
    },
    {
        id: 'gamecube',
        create: files =>
            createGameCubePlatform({ readHead: (p, n) => files.get(p)?.slice(0, n) ?? null }),
        imageFile: '/roms/game.iso',
        image: gameCubeDisc,
        companions: new Map(),
        buildId: 'TEST01.02',
        emulator: copies => ({
            memPath: '/proc/4242/mem',
            /* one Dolphin memory object per copy; none holds no game's RAM */
            mem: new FakeDolphin(
                copies.length === 0
                    ? { path: '/dev/shm/other' }
                    : {
                          mem1Head: gameCubeDisc.subarray(0, 0x20),
                          bases: copies.map(
                              (offset, i) =>
                                  0x7f00_0000_0000n + BigInt(offset) + BigInt(i) * 0x1_0000_0000n,
                          ),
                      },
            ),
        }),
        /* MEM1 starts with the disc's header */
        probe: { address: 0x80000000n, bytes: gameCubeDisc.slice(0, 4) },
        anchor: 'refused',
        anchoredCode: () => undefined,
    },
    {
        id: 'dreamcast',
        create: files =>
            createDreamcastPlatform({ readHead: (p, n) => files.get(p)?.slice(0, n) ?? null }),
        imageFile: '/roms/game.gdi',
        image: fakeGdi(),
        companions: new Map([['/roms/track03.bin', dreamcastTrack]]),
        imagePath: '/roms/track03.bin',
        pinned: dreamcastTrack,
        buildId: 'T-00001.V1.002',
        emulator: copies => ({
            memPath: '/proc/4242/mem',
            /* one Flycast memory object per copy; none holds no game's RAM */
            mem: new FakeFlycast(
                copies.length === 0
                    ? { path: '/dev/shm/other' }
                    : {
                          ipBin: fakeIpBin(),
                          bases: copies.map(
                              (offset, i) =>
                                  0x7f00_0000_0000n + BigInt(offset) + BigInt(i) * 0x1_0000_0000n,
                          ),
                      },
            ),
        }),
        /* the boot ROM loads IP.BIN to 0x8c008000 */
        probe: { address: 0x8c008000n, bytes: fakeIpBin().slice(0, 4) },
        anchor: 'refused',
        anchoredCode: () => undefined,
    },
    {
        id: 'xbox360',
        program: 'Z:\\home\\user\\Emulation\\roms\\xbox360\\xenia_canary.exe',
        create: files =>
            createXbox360Platform({
                readAt: (p, offset, n) => files.get(p)?.slice(offset, offset + n) ?? null,
            }),
        imageFile: '/roms/game.iso',
        image: xbox360Iso,
        companions: new Map(),
        buildId: FAKE_BUILD_ID,
        emulator: copies => ({
            memPath: '/proc/4242/mem',
            /* one Xenia guest per copy, each at a power of two as Xenia places it; none: Xenia
             * before it has loaded the game */
            mem: new FakeXenia(
                copies.length === 0
                    ? { peHead: null }
                    : { bases: copies.map((_, i) => 0x2_0000_0000n << BigInt(i)) },
            ),
        }),
        /* the PE image Xenia loaded at the executable's base */
        probe: { address: 0x82000000n, bytes: fakePeHead().slice(0, 4) },
        anchor: 'refused',
        anchoredCode: () => undefined,
    },
    {
        id: 'snes',
        create: files =>
            createSnesPlatform({ readHead: (p, n) => files.get(p)?.slice(0, n) ?? null }),
        imageFile: '/roms/game.sfc',
        image: fakeSnesRom(),
        companions: new Map(),
        buildId: 'SNES-TEST-CARTRIDGE.1234.v1',
        /* a Snes9x per copy, each with its own cartridge, table and RAM; its pointers are real
         * addresses, so each is made for where it goes */
        emulator: copies => {
            const starts = copies.map((offset, i) => offset + i * FAKE_SNES9X_BYTES);
            const bytes = new Uint8Array(Math.max(0, ...starts) + FAKE_SNES9X_BYTES);
            for (const start of starts) bytes.set(fakeSnes9x(REGION_START + BigInt(start)), start);
            return emulatorWith(bytes);
        },
        probe: { address: 0x7e0100n, bytes: FAKE_WRAM_MARK },
        anchor: 'refused',
        anchoredCode: () => undefined,
    },
];

/* A search runs in a worker, and a full check loads the machine: room to finish, not a budget. */
const SEARCH_WAIT = { timeout: 20_000, interval: 5 };
/* vitest's own 5 s per-test default would cut that wait short (5081 ms on 2026-12-12, loaded). */
const SEARCH_TEST_TIMEOUT_MS = SEARCH_WAIT.timeout + 10_000;
const REGION_START = 0x100000n;
const COPY_GAP_BYTES = 0x1000;

const dirs: string[] = [];
afterAll(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

/* An emulator process: one region at REGION_START holding `bytes`, and its memory file laid out
 * by address, as /proc/<pid>/mem is. */
function emulatorWith(bytes: Uint8Array): { mem: ProcessMemory; memPath: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-platform-'));
    dirs.push(dir);
    const memPath = path.join(dir, 'mem');
    const fd = fs.openSync(memPath, 'w');
    fs.writeSync(fd, bytes, 0, bytes.length, Number(REGION_START));
    fs.closeSync(fd);
    return {
        memPath,
        mem: {
            regions: () => [{ start: REGION_START, end: REGION_START + BigInt(bytes.length) }],
            read: (address, length) => {
                const at = Number(address - REGION_START);
                return at >= 0 && at + length <= bytes.length
                    ? bytes.subarray(at, at + length)
                    : null;
            },
        },
    };
}

/* A console whose RAM is found by a search: one region holding a copy of its RAM for each of
 * `offsets`, the nth placed that far past the end of the one before (and a gap), or a region
 * of zeros with none. */
function searchedEmulator(
    booted: Uint8Array,
    ramBytes: number,
    offsets: readonly number[],
): { mem: ProcessMemory; memPath: string } {
    if (offsets.length === 0) return emulatorWith(new Uint8Array(ramBytes * 2));
    const ram = booted.subarray(0, ramBytes);
    const starts = offsets.map((offset, i) => offset + i * (ramBytes + COPY_GAP_BYTES));
    const region = new Uint8Array(Math.max(...starts) + ramBytes);
    for (const start of starts) region.set(ram, start);
    return emulatorWith(region);
}

/* Remembers whether the last search asked about was still running. */
class WatchedSearches extends MemorySearches {
    lastPending = false;
    override hits(...args: Parameters<MemorySearches['hits']>): ReturnType<MemorySearches['hits']> {
        const hits = super.hits(...args);
        this.lastPending = hits === 'pending';
        return hits;
    }
}

/* files that are there but can't be read (EIO) */
class UnreadableFiles extends Map<string, Uint8Array> {
    override get(): Uint8Array | undefined {
        throw new Error('EIO: i/o error');
    }
}

function errorOf(run: () => unknown): string {
    try {
        run();
    } catch (e) {
        return e instanceof Error ? e.message : String(e);
    }
    return 'no error';
}

it('lists every platform once, by its own id', () => {
    const ids = PLATFORMS.map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(FIXTURES.map(f => f.id).sort());
});

describe.each(FIXTURES)('the $id platform', fixture => {
    const program = fixture.program ?? 'emulator';
    const platform = fixture.create(filesOf(fixture));
    const listed = PLATFORMS.find(p => p.id === fixture.id);

    it('is listed, and named for notices', () => {
        expect(listed).toBeDefined();
        expect(platform.label).not.toBe('');
        if (platform.launcherHint !== undefined) expect(platform.launcherHint).not.toBe('');
    });

    /* a refusal names the file alone: it's said in every notice, and its folders say nothing
     * about the game; a failed read names the whole path it read */
    it('reads a RAM anchor from its image (or refuses one), and names the file when it has no such bytes', () => {
        const image = platform.identify([program, fixture.imageFile]);
        const { anchor } = fixture;
        const ramAddress = anchor === 'refused' ? 0x10000 : anchor.ramAddress;
        if (anchor !== 'refused') {
            const { romOffset, code } = anchor;
            expect(fixture.anchoredCode(filesOf(fixture), { romOffset, ramAddress })).toEqual(code);
        }
        const file = fixture.imagePath ?? fixture.imageFile;
        const error = errorOf(() =>
            image?.withRamAnchor({ romOffset: fixture.image.length + 0x1000, ramAddress }),
        );
        if (anchor === 'refused') {
            const name = `${path.basename(file)}: `;
            expect(error.slice(0, name.length)).toBe(name);
            /* no part of a folder anywhere in it */
            expect(error).not.toMatch(/[\\/]/);
        } else {
            expect(error).toContain(file);
        }
    });

    it("says its file couldn't be read, rather than take it for no game", () => {
        const unreadable = new UnreadableFiles();
        expect(() => fixture.create(unreadable).identify([program, fixture.imageFile])).toThrow(
            /couldn't be read: EIO: i\/o error/,
        );
    });

    it('identifies its own image from the command line', () => {
        const image = platform.identify([program, '--fullscreen', fixture.imageFile]);
        expect(image?.platform).toBe(platform);
        expect(image?.buildId).toBe(fixture.buildId);
        expect(image?.path).toBe(fixture.imagePath ?? fixture.imageFile);
        expect(platform.identify([program, '--fullscreen'])).toBeNull();
    });

    it.each(FIXTURES.filter(other => other.id !== fixture.id))(
        "doesn't take the $id platform's image for its own, even named as its own",
        other => {
            /* with what goes beside its own image, so only the image itself can refuse it */
            const files = new Map([
                ...filesOf(other),
                ...fixture.companions,
                [fixture.imageFile, other.image],
            ]);
            const fooled = fixture.create(files);
            expect(fooled.identify([program, other.imageFile])).toBeNull();
            expect(fooled.identify([program, fixture.imageFile])).toBeNull();
        },
    );

    it('SETTINGS-49: hashes the image it identified, streamed from its file, as plugins pin it', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-platform-sha1-'));
        dirs.push(dir);
        const files = filesOf(fixture, dir);
        for (const [name, bytes] of files) {
            fs.mkdirSync(path.dirname(name), { recursive: true });
            fs.writeFileSync(name, bytes);
        }
        const file = path.join(dir, fixture.imageFile);
        /* the platform's own hashing (the files' sha1 left to it), on the file it read */
        const image = fixture.create(files).identify([program, file]);
        expect(await image?.sha1()).toBe(
            createHash('sha1')
                .update(fixture.pinned ?? fixture.image)
                .digest('hex'),
        );
    });

    it("SETTINGS-50: owns its own build ids' form, and no other platform's", () => {
        expect(platform.ownsBuildId(fixture.buildId)).toBe(true);
        for (const other of FIXTURES.filter(o => o.id !== fixture.id))
            expect(platform.ownsBuildId(other.buildId)).toBe(false);
        /* programs: an ELF build id, a PE one */
        expect(platform.ownsBuildId('0cd3fd52dd8834afa2fee593e555cb3ea893fab2')).toBe(false);
        expect(platform.ownsBuildId('8a9aa6d976cb69489e87c4330cf86369')).toBe(false);
    });

    it.each([0, 0x2c40, 0x13a000])(
        'attaches to its RAM placed %i bytes into a mapping',
        async offset => {
            const image = platform.identify([program, fixture.imageFile]);
            if (!image) throw new Error('not identified');
            const { mem, memPath } = fixture.emulator([offset]);
            const searches = new MemorySearches();
            const memory = await vi.waitFor(() => {
                const m = image.attach(mem, [program, fixture.imageFile], { memPath, searches });
                if (!m) throw new Error('still searching');
                return m;
            }, SEARCH_WAIT);
            expect(memory.buildId).toBe(fixture.buildId);
            expect(memory.commandLine).toEqual([program, fixture.imageFile]);
            expect(memory.read(fixture.probe.address, 4)?.data).toEqual(fixture.probe.bytes);
        },
    );

    it(
        'refuses to choose between two copies of its RAM that look the same',
        async () => {
            const image = platform.identify([program, fixture.imageFile]);
            if (!image) throw new Error('not identified');
            const { mem, memPath } = fixture.emulator([0, 0]);
            const searches = new MemorySearches();
            let now = 0;
            const picker = new LiveCopyPicker(() => now);
            await vi.waitFor(() => {
                const error = errorOf(() => image.attach(mem, [], { memPath, searches, picker }));
                now += SAMPLE_GAP_MS;
                expect(error).toMatch(/the game's RAM is in 2 places/);
            }, SEARCH_WAIT);
        },
        SEARCH_TEST_TIMEOUT_MS,
    );

    it(
        'says its RAM was not found, rather than wait forever',
        async () => {
            const image = platform.identify([program, fixture.imageFile]);
            if (!image) throw new Error('not identified');
            const { mem, memPath } = fixture.emulator([]);
            let now = 0;
            const searches = new WatchedSearches(() => now);
            await vi.waitFor(() => {
                const error = errorOf(() => image.attach(mem, [], { memPath, searches }));
                /* time passes between finished searches, short of their reuse window (5 s) */
                if (!searches.lastPending) now += 4_000;
                expect(error).toMatch(
                    new RegExp(`^${fixture.buildId} is running, but its code wasn't found`),
                );
            }, SEARCH_WAIT);
            expect(now).toBeGreaterThanOrEqual(RAM_NOT_FOUND_MS);
        },
        SEARCH_TEST_TIMEOUT_MS,
    );
});
