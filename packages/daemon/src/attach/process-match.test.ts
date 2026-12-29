import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guard, type BuildPin } from '@gameslate/sdk';
import type * as sources from '@gameslate/sources';
import { PLATFORMS, readElfBuildId, type GamePlugin, type Platform } from '@gameslate/sources';
import {
    createN64Platform,
    createPsxPlatform,
    PSX_EXE_HEADER_BYTES,
    PSX_ISO_SECTOR_BYTES,
    psxBuildId,
    readPsxDisc,
    type DiscFs,
} from '@gameslate/sources/consoles';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
import type { GameCode } from './game-code.js';
import { isUnreadableProgram } from './unreadable-programs.js';
import type * as neverRead from './never-read.js';
import {
    knownUnsupported,
    UNSUPPORTED_EXECUTABLE_SENTENCE,
    matchConsole,
    matchElfProgram,
    matchPeImages,
    matchPluginForPid,
    programMatch,
    type ProgramContext,
} from './process-match.js';

/* The process scan runs on the daemon's event loop for every process of the player's: it reads
 * build ids alone, never a symbol table (node's takes about 0.35 s). A parse here is a failure. */
vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof sources>();
    return {
        ...actual,
        /* these tests drive the Linux code paths: the barrel's currentOs is pinned to Linux */
        currentOs: () => actual.osFor('linux'),
        parseElfFile: () => {
            throw new Error('the process scan parsed a whole ELF file');
        },
    };
});

/* these tests start node itself as a stand-in emulator or game: GameSlate's own Node (refused by
 * identity, SETTINGS-104) is not this one here; never-read-self.test.ts holds that refusal */
vi.mock('./never-read.js', async importOriginal => ({
    ...(await importOriginal<typeof neverRead>()),
    ownNodePath: () => '',
}));

/* hashes kept in memory only; a test that saves them names its own file */
const memoryHashes = () => new ImageHashes({ file: null, log: () => {} });

type ReadBytes = (path: string, offset: number, length: number) => Uint8Array | null;

/* matchConsole with one platform, reading its files from the test's fakes */
const matchN64Rom = (
    commandLine: readonly string[],
    plugins: readonly PinnedSource[],
    readHead: (path: string) => Uint8Array | null,
    readBytes?: ReadBytes,
) =>
    matchConsole(
        { args: commandLine },
        plugins,
        [createN64Platform({ readHead, ...(readBytes ? { readBytes } : {}) })],
        memoryHashes(),
    );
const matchPsxDisc = (
    commandLine: readonly string[],
    plugins: readonly PinnedSource[],
    discFs: DiscFs,
    readBytes?: ReadBytes,
) =>
    matchConsole(
        { args: commandLine },
        plugins,
        [createPsxPlatform({ discFs, ...(readBytes ? { readBytes } : {}) })],
        memoryHashes(),
    );

/* a source for game `g` verifying `buildIds`, each listed in its manifest as `pin` (a contract-4
 * build, whose kind is unsaid, unless the test says) */
const plugin = (
    unsupportedExecutables?: GamePlugin['unsupportedExecutables'],
    buildIds: string[] = [],
    pin: BuildPin = { kind: 'unsaid' },
): PinnedSource => ({
    gameId: 'g',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map(buildIds.map(b => [b, { region: b }])),
    executableHints: [],
    ...(unsupportedExecutables ? { unsupportedExecutables } : {}),
    createSession: () => null,
    pins: new Map(buildIds.map(b => [b, pin])),
});

const NOT_UNITY: GameCode = { kind: 'none' };
const notUnity = (platforms: readonly Platform[]): ProgramContext => ({
    platforms,
    gameCode: () => NOT_UNITY,
});

describe('knownUnsupported', () => {
    it("gives the plugin's reason for an executable it names, ignoring case", () => {
        const plugins = [plugin(), plugin([{ executable: 'doom.exe', reason: 'Closed source.' }])];
        expect(knownUnsupported(plugins, 'DOOM.EXE')).toBe('Closed source.');
        expect(knownUnsupported(plugins, 'dsda-doom')).toBeUndefined();
    });

    it('SHELL-43: a hostile reason is cleaned and capped, and an empty one becomes the core sentence', () => {
        const reasoned = (reason: string) => [plugin([{ executable: 'doom.exe', reason }])];
        const said = knownUnsupported(reasoned('Closed‮ source.\n​steam:\u0007name'), 'doom.exe');
        expect(said).toBe('Closed source. steam:name');
        const long = knownUnsupported(reasoned('a'.repeat(5000)), 'doom.exe');
        expect(Array.from(long ?? '').length).toBe(300);
        expect(knownUnsupported(reasoned('​ ‮'), 'doom.exe')).toBe(UNSUPPORTED_EXECUTABLE_SENTENCE);
    });

    it("SHELL-43: a plugin's reason is only the developer's line, never a problem record's code or a version notice", () => {
        const plugins = [plugin([{ executable: 'doom.exe', reason: 'secret-from-memory' }])];
        const match = matchPeImages([{ exePath: '/g/doom.exe', pe: { buildId: null } }], plugins, {
            platforms: [],
            gameCode: () => NOT_UNITY,
        });
        expect(match).toEqual({ unsupportedDetail: 'secret-from-memory' });
        expect(match.unsupportedReason).toBeUndefined();
        expect(match.unsupportedVersion).toBeUndefined();
    });
});

/* A ROM image's start: z64 magic, then the game code "NTST" and version 2 in the header. */
function romHead(): Uint8Array {
    const head = new Uint8Array(0x1040);
    new DataView(head.buffer).setUint32(0, 0x80371240);
    head.set([0x4e, 0x54, 0x53, 0x54, 2], 0x3b);
    return head;
}

describe('matchN64Rom', () => {
    const readHead = (path: string) => (path === '/roms/game.z64' ? romHead() : null);

    it('matches the plugin that verified the ROM on the command line', () => {
        const n64 = plugin(undefined, ['NTST.2']);
        const match = matchN64Rom(['gopher64', '/roms/game.z64'], [plugin(), n64], readHead);
        expect(match?.plugin).toBe(n64);
        expect(match?.console?.rom.gameCode).toBe('NTST');
        expect(match?.console?.platform.id).toBe('n64');
    });

    it('stays quiet about ROMs no plugin knows, and processes without one', () => {
        expect(
            matchN64Rom(['gopher64', '/roms/game.z64'], [plugin(undefined, ['NTST.1'])], readHead),
        ).toBeNull();
        expect(matchN64Rom(['firefox'], [plugin(undefined, ['NTST.2'])], readHead)).toBeNull();
    });
});

describe('matchN64Rom with a RAM anchor', () => {
    const readHead = (path: string) => (path === '/roms/game.z64' ? romHead() : null);
    const anchored: PinnedSource = {
        ...plugin(undefined, ['NTST.2']),
        supportedBuildIds: new Map([
            ['NTST.2', { region: 'us', ramAnchor: { romOffset: 0x1300, ramAddress: 0x80042f50 } }],
        ]),
    };

    it("reads the anchor's bytes from the ROM for the search", () => {
        const code = new Uint8Array(64).fill(9);
        /* a first ROM-named file that isn't a ROM: the anchor comes from the one that matched */
        const read = (p: string, offset: number, length: number) =>
            p === '/roms/game.z64' && offset === 0x1300 && length === 64 ? code : null;
        const match = matchN64Rom(
            ['retroarch', '/roms/notes.z64', '/roms/game.z64'],
            [anchored],
            readHead,
            read,
        );
        expect(match?.console?.rom.ramAnchor?.code).toBe(code);
    });

    /* not swallowed with the /proc errors: the player is told why the game won't attach */
    it("says so when the ROM can't give them", () => {
        const match = matchN64Rom(
            ['retroarch', '/roms/game.z64'],
            [anchored],
            readHead,
            () => null,
        );
        expect(match).toEqual({
            platformId: 'n64',
            unsupportedReason: 'memory-not-found',
            unsupportedDetail: expect.stringMatching(
                /^g: \/roms\/game.z64 has no 64 bytes at 0x1300/,
            ),
        });
    });
});

/* SETTINGS-49: an image is read only when its header id and its sha1 both match a listed build */
describe('matchConsole with an image pinned by its sha1', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pinned-'));
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
    const rom = romHead();
    const z64Sha1 = createHash('sha1').update(rom).digest('hex');
    const write = (name: string, bytes: Uint8Array) => {
        const at = path.join(dir, name);
        fs.writeFileSync(at, bytes);
        return at;
    };
    /* the platform reading real files: its header from the file, its sha1 streamed from it */
    const n64 = [createN64Platform()];
    const pinned = (sha1: string) =>
        plugin(undefined, ['NTST.2'], { kind: 'image', sha1s: [sha1] });
    const checking = (name: string) => ({
        platformId: 'n64',
        unsupportedReason: 'checking',
        unsupportedDetail: `g: checking that ${name} is the image its plugin reads…`,
    });
    /* asks until the hash is done, as each scan does (a loaded machine's room, not a budget) */
    const settled = (args: string[], plugins: PinnedSource[], hashes: ImageHashes) =>
        vi.waitFor(
            () => {
                const match = matchConsole({ args: args }, plugins, n64, hashes);
                if (match?.unsupportedDetail?.includes('checking that')) throw new Error('hashing');
                return match;
            },
            { timeout: 10_000 },
        );

    it('SETTINGS-49: says it is checking the image while it is hashed, then reads the image it pins', async () => {
        const file = write('game.z64', rom);
        const source = pinned(z64Sha1);
        const hashes = memoryHashes();
        expect(matchConsole({ args: ['emu', file] }, [source], n64, hashes)).toEqual(
            checking('game.z64'),
        );
        const match = await settled(['emu', file], [source], hashes);
        expect(match?.plugin).toBe(source);
        expect(match?.console?.path).toBe(file);
    });

    it('SETTINGS-49: reads a .v64 dump of the pinned ROM, its sha1 taken in big-endian order', async () => {
        const file = write(
            'game.v64',
            rom.map((_, i) => rom[i ^ 1] ?? 0),
        );
        const source = pinned(z64Sha1);
        expect((await settled(['emu', file], [source], memoryHashes()))?.plugin).toBe(source);
    });

    it('SETTINGS-49: refuses a ROM with the pinned header but another sha1, saying so', async () => {
        const patched = rom.slice();
        patched[0x1030] = 0xff;
        const file = write('patched.z64', patched);
        const other = createHash('sha1').update(patched).digest('hex');
        expect(await settled(['emu', file], [pinned(z64Sha1)], memoryHashes())).toEqual({
            platformId: 'n64',
            unsupportedReason: 'image-refused',
            unsupportedDetail: `g: patched.z64 has NTST.2's header but isn't the image its plugin reads (sha1 ${other}, the plugin pins ${z64Sha1})`,
        });
    });

    it("SETTINGS-49: refuses an image that can't be hashed, never reading it by its header", async () => {
        /* a header, then a ragged last word: identified, but not a whole ROM */
        const file = write('ragged.z64', new Uint8Array([...rom, 0]));
        expect(await settled(['emu', file], [pinned(z64Sha1)], memoryHashes())).toEqual({
            platformId: 'n64',
            unsupportedReason: 'image-refused',
            unsupportedDetail: expect.stringMatching(
                /^g: ragged\.z64 couldn't be hashed: ragged\.z64 couldn't be hashed: it isn't a whole number of 4-byte words, so it isn't read by its header alone$/,
            ),
        });
    });

    /* review (correctness, 2026-12-13): two plugins may read one header id, each pinning its own
     * image; the first one's refusal hid the second */
    it('SETTINGS-49: reads the image with whichever plugin pins it, and says why when none does', async () => {
        const file = write('shared.z64', rom);
        const other = { ...pinned('0'.repeat(40)), gameId: 'other' };
        const mine = pinned(z64Sha1);
        expect((await settled(['emu', file], [other, mine], memoryHashes()))?.plugin).toBe(mine);
        const third = { ...pinned('1'.repeat(40)), gameId: 'third' };
        expect(await settled(['emu', file], [other, third], memoryHashes())).toEqual({
            platformId: 'n64',
            unsupportedReason: 'image-refused',
            unsupportedDetail: expect.stringMatching(
                /^other: shared\.z64 has NTST\.2's header but .*; third: shared\.z64 has NTST\.2's header but /,
            ),
        });
    });

    describe('a build listing several sha1s (#1059)', () => {
        const several = (...sha1s: string[]) =>
            plugin(undefined, ['NTST.2'], { kind: 'image', sha1s });

        it('SETTINGS-828: reads the image when any one of the listed sha1s is its own, whichever place it has', async () => {
            const file = write('several.z64', rom);
            for (const list of [
                [z64Sha1, '1'.repeat(40), '2'.repeat(40)],
                ['1'.repeat(40), z64Sha1, '2'.repeat(40)],
                ['1'.repeat(40), '2'.repeat(40), z64Sha1],
            ]) {
                const source = several(...list);
                expect((await settled(['emu', file], [source], memoryHashes()))?.plugin).toBe(
                    source,
                );
            }
        });

        it("SETTINGS-828: refuses an image none lists, naming its own sha1 and the plugin's first and how many more, on one line", async () => {
            const patched = rom.slice();
            patched[0x1030] = 0xff;
            const file = write('none-listed.z64', patched);
            const other = createHash('sha1').update(patched).digest('hex');
            const list = Array.from({ length: 20 }, (_, i) => `${i}`.padStart(40, 'a'));
            const refused = await settled(['emu', file], [several(...list)], memoryHashes());
            expect(refused).toEqual({
                platformId: 'n64',
                unsupportedReason: 'image-refused',
                unsupportedDetail: `g: none-listed.z64 has NTST.2's header but isn't the image its plugin reads (sha1 ${other}, the plugin pins ${list[0]} and 19 more)`,
            });
            expect(refused?.plugin).toBeUndefined();
            expect(refused?.unsupportedDetail).not.toContain(list[1]);
        });

        it('SETTINGS-828: a list of one is worded as a single sha1 always was', async () => {
            const patched = rom.slice();
            patched[0x1030] = 0xfe;
            const file = write('one-listed.z64', patched);
            const other = createHash('sha1').update(patched).digest('hex');
            expect(
                (await settled(['emu', file], [several('3'.repeat(40))], memoryHashes()))
                    ?.unsupportedDetail,
            ).toBe(
                `g: one-listed.z64 has NTST.2's header but isn't the image its plugin reads (sha1 ${other}, the plugin pins ${'3'.repeat(40)})`,
            );
        });

        it("SETTINGS-831: the saved hash is the file's own, whatever lists the plugins pin", async () => {
            const file = write('cached.z64', rom);
            const cache = path.join(dir, 'hashes.json');
            const hashes = new ImageHashes({ file: cache, log: () => {} });
            const [one, two] = [several('4'.repeat(40), '5'.repeat(40)), several(z64Sha1)];
            await settled(['emu', file], [{ ...one, gameId: 'one' }], hashes);
            await settled(['emu', file], [two], hashes);
            const saved: unknown = JSON.parse(fs.readFileSync(cache, 'utf8'));
            expect(saved).toMatchObject({ images: [{ path: file, sha1: z64Sha1 }] });
            expect(JSON.stringify(saved)).not.toContain('4'.repeat(40));
        });
    });

    it("SETTINGS-47: refuses a header its plugin's code verifies but its manifest doesn't list", () => {
        const file = write('unlisted.z64', rom);
        expect(
            matchConsole(
                { args: ['emu', file] },
                [{ ...pinned(z64Sha1), pins: new Map() }],
                n64,
                memoryHashes(),
            ),
        ).toEqual({
            platformId: 'n64',
            unsupportedReason: 'image-refused',
            unsupportedDetail: "g: NTST.2 isn't a build its plugin's manifest lists",
        });
    });

    it("SETTINGS-50: reads a contract-4 build by header only when its platform owns the id's form", () => {
        const file = write('owned.z64', rom);
        const base = createN64Platform();
        /* an N64 platform that doesn't own its ids' form, its images saying so */
        const disowning: Platform = {
            ...base,
            ownsBuildId: () => false,
            identify: args => {
                const found = base.identify(args);
                return found && { ...found, platform: disowning };
            },
        };
        const unowned = [disowning];
        const source = plugin(undefined, ['NTST.2'], { kind: 'unsaid' });
        expect(matchConsole({ args: ['emu', file] }, [source], unowned, memoryHashes())).toEqual({
            platformId: 'n64',
            unsupportedReason: 'image-refused',
            unsupportedDetail: "g: NTST.2 doesn't say it is a game image an emulator runs",
        });
    });

    it('SETTINGS-48: refuses an emulated game its manifest lists as a program', () => {
        const file = write('program.z64', rom);
        const source = plugin(undefined, ['NTST.2'], { kind: 'program' });
        expect(matchConsole({ args: ['emu', file] }, [source], n64, memoryHashes())).toEqual({
            platformId: 'n64',
            unsupportedReason: 'image-refused',
            unsupportedDetail:
                'g: NTST.2 is listed as a program, not a game image an emulator runs',
        });
    });

    it('SETTINGS-50: reads a contract-4 build by its header alone, hashing nothing', () => {
        const file = write('old.z64', rom);
        const source = plugin(undefined, ['NTST.2'], { kind: 'unsaid' });
        expect(matchConsole({ args: ['emu', file] }, [source], n64, memoryHashes())?.plugin).toBe(
            source,
        );
    });
});

describe('programMatch', () => {
    it('SETTINGS-48: matches a program or a contract-4 build, never a build listed as an image', () => {
        const program = plugin(undefined, ['abc'], { kind: 'program' });
        expect(programMatch(program, 'abc', NOT_UNITY)).toEqual({
            plugin: program,
            buildId: 'abc',
        });
        const old = plugin(undefined, ['abc']);
        expect(programMatch(old, 'abc', NOT_UNITY)).toEqual({ plugin: old, buildId: 'abc' });
        expect(
            programMatch(
                plugin(undefined, ['abc'], { kind: 'image', sha1s: ['d'.repeat(40)] }),
                'abc',
                NOT_UNITY,
            ),
        ).toEqual({
            unsupportedDetail: 'g: abc is listed as a game image, not a program',
        });
        expect(programMatch({ ...program, pins: new Map() }, 'abc', NOT_UNITY)).toEqual({
            unsupportedDetail: "g: abc isn't a build its plugin's manifest lists",
        });
    });
});

function psxIsoImage(): Uint8Array {
    const img = new Uint8Array(32 * PSX_ISO_SECTOR_BYTES);
    const ascii = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));
    const pvdOff = 16 * PSX_ISO_SECTOR_BYTES;
    img[pvdOff] = 1;
    img.set(ascii('CD001'), pvdOff + 1);
    const pvdView = new DataView(img.buffer, pvdOff, PSX_ISO_SECTOR_BYTES);
    img[pvdOff + 156] = 34;
    pvdView.setUint32(156 + 2, 18, true);
    pvdView.setUint32(156 + 10, PSX_ISO_SECTOR_BYTES, true);

    const sys = ascii('BOOT = cdrom:\\SLUS_010.41;1\r\n');
    img.set(sys, 20 * PSX_ISO_SECTOR_BYTES);

    const exe = new Uint8Array(PSX_EXE_HEADER_BYTES + 128);
    exe.set(ascii('PS-X EXE'), 0);
    const exeView = new DataView(exe.buffer);
    exeView.setUint32(0x18, 0x80010000, true);
    exeView.setUint32(0x1c, 128, true);
    img.set(exe, 22 * PSX_ISO_SECTOR_BYTES);

    const rootOff = 18 * PSX_ISO_SECTOR_BYTES;
    const rootView = new DataView(img.buffer, rootOff, PSX_ISO_SECTOR_BYTES);
    let cur = 0;
    const put = (name: string, lba: number, size: number) => {
        const nb = ascii(name);
        const len = 33 + nb.length + ((33 + nb.length) % 2);
        img[rootOff + cur] = len;
        rootView.setUint32(cur + 2, lba, true);
        rootView.setUint32(cur + 10, size, true);
        img[rootOff + cur + 32] = nb.length;
        img.set(nb, rootOff + cur + 33);
        cur += len;
    };
    put('SYSTEM.CNF;1', 20, sys.length);
    put('SLUS_010.41;1', 22, exe.length);
    return img;
}

describe('matchPsxDisc', () => {
    const image = psxIsoImage();
    const slice = (o: number, l: number) =>
        o >= 0 && o + l <= image.length ? image.subarray(o, o + l) : null;
    const disc = readPsxDisc(slice)!;
    const buildId = psxBuildId(disc);
    const discFs: DiscFs = {
        readText: p => (p === '/roms/cc.cue' ? 'FILE "cc.bin" BINARY\n' : null),
        stamp: p => (p === '/roms/cc.bin' ? { size: image.length, mtimeMs: 1 } : null),
        openSliceReader: (p, run) => (p === '/roms/cc.bin' ? run(slice) : null),
    };

    it('matches the plugin that verified the PSX disc on the command line', () => {
        const psx = plugin(undefined, [buildId]);
        const match = matchPsxDisc(['retroarch', '/roms/cc.cue'], [plugin(), psx], discFs);
        expect(match?.plugin).toBe(psx);
        expect(match?.console?.disc.serial).toBe('SLUS-01041');
        expect(match?.console?.platform.id).toBe('psx');
    });

    it('reports an unverified executable CRC for a known serial, and stays quiet for unknown games', () => {
        const otherRev = plugin(undefined, ['SLUS-01041.00000000']);
        expect(matchPsxDisc(['retroarch', '/roms/cc.cue'], [otherRev], discFs)).toEqual({
            platformId: 'psx',
            unsupportedReason: 'unverified-build',
            unsupportedDetail: `SLUS-01041 (buildId ${buildId} not in verified offset table)`,
            unsupportedVersion: { gameId: 'g', buildId },
        });
        const otherGame = plugin(undefined, ['SCUS-94163.12345678']);
        expect(matchPsxDisc(['retroarch', '/roms/cc.cue'], [otherGame], discFs)).toBeNull();
    });

    it("says a disc can't be read rather than hiding it as no game", () => {
        const denied: DiscFs = {
            ...discFs,
            stamp: () => {
                throw Object.assign(new Error("EACCES: permission denied, stat '/roms/cc.bin'"), {
                    code: 'EACCES',
                });
            },
        };
        expect(matchPsxDisc(['retroarch', '/roms/cc.cue'], [plugin()], denied)).toEqual({
            platformId: 'psx',
            unsupportedReason: 'unreadable-file',
            unsupportedDetail:
                "a PlayStation disc on the command line couldn't be read: EACCES: permission denied, stat '/roms/cc.bin'",
        });
    });

    describe('with a RAM anchor', () => {
        const anchored: PinnedSource = {
            ...plugin(undefined, [buildId]),
            supportedBuildIds: new Map([
                [
                    buildId,
                    { region: 'us', ramAnchor: { romOffset: 0x840, ramAddress: 0x80010040 } },
                ],
            ]),
        };

        it("reads the anchor's bytes from the boot EXE of the disc that matched", () => {
            const code = new Uint8Array(64).fill(7);
            const read = (p: string, offset: number, length: number) =>
                p === '/roms/cc.bin' && offset === 0x840 && length === 64 ? code : null;
            const match = matchPsxDisc(['retroarch', '/roms/cc.cue'], [anchored], discFs, read);
            expect(match?.console?.disc.ramAnchor).toEqual({
                romOffset: 0x840,
                ramAddress: 0x80010040,
                code,
            });
        });

        it("names the game when the disc can't give them", () => {
            const match = matchPsxDisc(
                ['retroarch', '/roms/cc.cue'],
                [anchored],
                discFs,
                () => null,
            );
            expect(match).toEqual({
                platformId: 'psx',
                unsupportedReason: 'memory-not-found',
                unsupportedDetail: expect.stringMatching(
                    /^g: \/roms\/cc.bin has no 64 bytes at 0x840/,
                ),
            });
        });
    });
});

describe('matchConsole', () => {
    const image = psxIsoImage();
    const slice = (o: number, l: number) =>
        o >= 0 && o + l <= image.length ? image.subarray(o, o + l) : null;
    const buildId = psxBuildId(readPsxDisc(slice)!);
    const platforms: readonly Platform[] = [
        createN64Platform({ readHead: p => (p === '/roms/game.z64' ? romHead() : null) }),
        createPsxPlatform({
            discFs: {
                readText: () => null,
                stamp: p => (p === '/roms/cc.bin' ? { size: image.length, mtimeMs: 1 } : null),
                openSliceReader: (p, run) => (p === '/roms/cc.bin' ? run(slice) : null),
            },
        }),
    ];

    it('tries each platform in turn, past a game no plugin knows', () => {
        const psx = plugin(undefined, [buildId]);
        const match = matchConsole(
            { args: ['emu', '/roms/game.z64', '/roms/cc.bin'] },
            [psx],
            platforms,
            memoryHashes(),
        );
        expect(match?.plugin).toBe(psx);
        expect(match?.console?.platform).toBe(platforms[1]);
        expect(match?.console?.buildId).toBe(buildId);
    });

    it('takes the first platform whose game a plugin verified', () => {
        const both = plugin(undefined, ['NTST.2', buildId]);
        const match = matchConsole(
            { args: ['emu', '/roms/cc.bin', '/roms/game.z64'] },
            [both],
            platforms,
            memoryHashes(),
        );
        expect(match?.console?.platform).toBe(platforms[0]);
    });

    it("hands each platform the emulator's process: its settings may say what runs", () => {
        const asked: Array<number | undefined> = [];
        const watching: Platform = {
            id: 'w',
            label: 'W',
            ownsBuildId: () => false,
            identify: (_, pid) => {
                asked.push(pid);
                return null;
            },
        };
        matchConsole(
            { args: ['emu', '/roms/cc.bin'], pid: 31 },
            [plugin()],
            [watching],
            memoryHashes(),
        );
        matchConsole({ args: ['emu', '/roms/cc.bin'] }, [plugin()], [watching], memoryHashes());
        expect(asked).toEqual([31, undefined]);
    });

    /* a platform that can't read its file mustn't hide another's verified game */
    it("goes on past a platform that couldn't read its file, and says so only if nothing matched", () => {
        const unreadable: Platform = {
            id: 'broken',
            label: 'Broken',
            ownsBuildId: () => false,
            identify: () => {
                throw new Error("a disc couldn't be read: EIO");
            },
        };
        const psx = plugin(undefined, [buildId]);
        const args = ['emu', '/roms/cc.bin'];
        expect(
            matchConsole({ args: args }, [psx], [unreadable, ...platforms], memoryHashes())?.plugin,
        ).toBe(psx);
        expect(
            matchConsole({ args: args }, [plugin()], [unreadable, ...platforms], memoryHashes()),
        ).toEqual({
            platformId: 'broken',
            unsupportedReason: 'unreadable-file',
            unsupportedDetail: "a disc couldn't be read: EIO",
        });
    });

    it('is null without a console game, and with no platforms', () => {
        expect(
            matchConsole(
                { args: ['firefox'] },
                [plugin(undefined, ['NTST.2'])],
                platforms,
                memoryHashes(),
            ),
        ).toBeNull();
        expect(
            matchConsole(
                { args: ['emu', '/roms/game.z64'] },
                [plugin(undefined, ['NTST.2'])],
                [],
                memoryHashes(),
            ),
        ).toBeNull();
    });
});

/* Review fix: a relative ROM path was opened against the daemon's working directory, so an
 * emulator started from the ROM's folder was never matched. */
/* the stand-in emulator is node itself, started for each test: a loaded full check can take
 * seconds over it. Room, not a budget (testing.md, "Time under load"). */
/* what matchPluginForPid found of a process these tests can read (a refusal is not one) */
const matchOfPid = (...args: Parameters<typeof matchPluginForPid>) => {
    const matched = matchPluginForPid(...args);
    guard(matched.kind === 'matched', 'a process of this test run was refused');
    return matched.match;
};

describe('matchPluginForPid', { timeout: 30_000 }, () => {
    /* 2026-12-19: each scan parsed every process's symbol tables on the event loop, for seconds
     * at a time, and a static file stalled mid-response (the security audit's 20 s at 393,216
     * bytes). */
    it('identifies a native program by its build id without parsing its symbol tables', async () => {
        const buildId = readElfBuildId(process.execPath);
        expect(buildId).not.toBeNull();
        const native = plugin(undefined, [buildId ?? ''], { kind: 'program' });
        const program = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)']);
        try {
            await new Promise(resolve => program.once('spawn', resolve));
            const reads = vi.spyOn(fs, 'readSync');
            try {
                expect(matchOfPid(program.pid ?? 0, [native], memoryHashes()).plugin).toBe(native);
                /* node's symbol tables are megabytes; its header, sections and notes kilobytes */
                const bytesRead = reads.mock.results.reduce(
                    (sum, r) =>
                        sum + (r.type === 'return' && typeof r.value === 'number' ? r.value : 0),
                    0,
                );
                expect(reads).toHaveBeenCalled();
                expect(bytesRead).toBeLessThan(64 * 1024);
            } finally {
                reads.mockRestore();
            }
        } finally {
            program.kill();
        }
    });

    it("MONO-01, MONO-02: a running Unity player is read only by the plugin that pins its game's code", async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-unity-'));
        const player = path.join(dir, 'Game.x86_64');
        const managed = path.join(dir, 'Game_Data', 'Managed');
        fs.copyFileSync(process.execPath, player, fs.constants.COPYFILE_FICLONE);
        fs.mkdirSync(managed, { recursive: true });
        fs.writeFileSync(path.join(managed, 'Assembly-CSharp.dll'), 'our game');
        const sha1 = createHash('sha1').update('our game').digest('hex');
        const buildId = readElfBuildId(player) ?? '';
        const pinning = (gameCodeSha1?: string[]) =>
            plugin(undefined, [buildId], {
                kind: 'program',
                ...(gameCodeSha1 ? { gameCodeSha1 } : {}),
            });
        const [ours, theirs, unsaid] = [pinning([sha1]), pinning(['0'.repeat(40)]), pinning()];
        const program = spawn(player, ['-e', 'setTimeout(() => {}, 60000)']);
        try {
            await new Promise(resolve => program.once('spawn', resolve));
            const hashes = memoryHashes();
            const match = (p: PinnedSource) => matchOfPid(program.pid ?? 0, [p], hashes);
            await vi.waitFor(() => expect(match(ours).plugin).toBe(ours), { timeout: 20_000 });
            expect(match(theirs)).toMatchObject({ unsupportedReason: 'image-refused' });
            expect(match(unsaid)).toMatchObject({ unsupportedReason: 'image-refused' });
        } finally {
            program.kill();
            fs.rmSync(dir, { recursive: true });
        }
    });

    it("finds a relative ROM path in the emulator's own working directory", async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-roms-'));
        fs.writeFileSync(path.join(dir, 'game.z64'), romHead());
        const n64 = plugin(undefined, ['NTST.2']);
        /* a stand-in emulator: started in the ROM's folder with just its file name */
        const emulator = spawn(
            process.execPath,
            ['-e', 'setTimeout(() => {}, 10000)', 'game.z64'],
            {
                cwd: dir,
            },
        );
        try {
            await new Promise(resolve => emulator.once('spawn', resolve));
            expect(matchOfPid(emulator.pid ?? 0, [n64], memoryHashes()).plugin).toBe(n64);
        } finally {
            emulator.kill();
        }
    });

    it("hands the platforms the emulator's process: its settings may say what runs", async () => {
        const asked: Array<number | undefined> = [];
        const watching: Platform = {
            id: 'w',
            label: 'W',
            ownsBuildId: () => false,
            identify: (_, pid) => {
                asked.push(pid);
                return null;
            },
        };
        const emulator = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)', 'x.iso']);
        try {
            await new Promise(resolve => emulator.once('spawn', resolve));
            matchPluginForPid(emulator.pid ?? 0, [plugin()], memoryHashes(), [watching]);
            expect(asked).toEqual([emulator.pid]);
        } finally {
            emulator.kill();
        }
    });
});

/* #35: a plugin's `program` pin never takes Wine's own programs or an emulator. Each case is a
 * fake process tree (its mapped PE images), so it runs on any system. */
describe('programs a plugin never reads', () => {
    const WINE_PE = '/home/user/.steam/compatdata/1/pfx/drive_c/windows/system32/winedevice.exe';
    const GAME_PE = '/home/user/.steam/compatdata/1/pfx/drive_c/Program Files/Game/game.exe';
    const pinned = (buildId: string) => plugin(undefined, [buildId], { kind: 'program' });
    const image = (exePath: string, buildId: string) => ({ exePath, pe: { buildId } });

    it.each([
        ['a Wine system program', WINE_PE],
        ['explorer.exe', '/home/user/pfx/drive_c/windows/explorer.exe'],
        ["a Wine build's own program", '/usr/lib/wine/x86_64-windows/winedevice.exe'],
        ['Xenia', '/home/user/emu/xenia_canary.exe'],
        ['Xenia (no suffix)', '/home/user/emu/xenia.exe'],
        ['RPCS3 under Wine', '/home/user/emu/rpcs3.exe'],
    ])('SETTINGS-70: a plugin pinning %s as its program does not match it', (_, exePath) => {
        const p = pinned('PE-BUILD');
        expect(matchPeImages([image(exePath, 'PE-BUILD')], [p], notUnity(PLATFORMS))).toEqual({});
    });

    it('SETTINGS-70: still matches the game, in the same prefix as a Wine program mapped before it', () => {
        const p = pinned('GAME-BUILD');
        const match = matchPeImages(
            [image(WINE_PE, 'GAME-BUILD'), image(GAME_PE, 'GAME-BUILD')],
            [p],
            notUnity(PLATFORMS),
        );
        expect(match.plugin).toBe(p);
        expect(match.peExePath).toBe(GAME_PE);
    });

    it('SETTINGS-70: a Wine program the plugin names unsupported is skipped too, never reported', () => {
        const p = plugin([{ executable: 'winedevice.exe', reason: 'no' }], ['X']);
        expect(matchPeImages([image(WINE_PE, 'X')], [p], notUnity(PLATFORMS))).toEqual({});
    });

    it.each([
        ['wineserver', true],
        ['wine64-preloader', true],
        ['wine-preloader', true],
        ['wine', true],
        ['retroarch', true],
        ['RetroArch.exe', true],
        ['rpcs3', true],
        ['xenia_canary.exe', true],
        ['dolphin-emu', true],
        ['flycast', true],
        ['gopher64', true],
        ['doom64ex', false],
        ['winetricks-game', false],
        ['game.exe', false],
    ])('SETTINGS-70: %s is a program a plugin never reads: %s', (name, never) => {
        expect(isUnreadableProgram(`/opt/x/${name}`, PLATFORMS)).toBe(never);
    });

    it.each([
        ['n64', 'gopher64'],
        ['psx', 'retroarch'],
        ['ps3', 'rpcs3'],
        ['gamecube', 'Dolphin.exe'],
        ['dreamcast', 'flycast'],
        ['xbox360', 'xenia_canary.exe'],
        ['snes', 'snes9x-x64.exe'],
    ])('SETTINGS-70: the %s platform names its emulator %s', (id, name) => {
        const platform = PLATFORMS.find(p => p.id === id);
        expect(platform?.emulatorPrograms?.some(re => re.test(name))).toBe(true);
        expect(isUnreadableProgram(`/opt/x/${name}`, [platform as Platform])).toBe(true);
    });

    it('SETTINGS-70: every platform names an emulator', () => {
        expect(PLATFORMS.map(p => p.id).sort()).toEqual(
            ['dreamcast', 'gamecube', 'n64', 'ps3', 'psx', 'snes', 'xbox360'].sort(),
        );
        for (const platform of PLATFORMS)
            expect(platform.emulatorPrograms?.length, platform.id).toBeGreaterThan(0);
    });

    it.each([
        '/home/user/.steam/compatdata/1/pfx/drive_c/Program Files/Game/game.exe',
        '/home/user/.steam/compatdata/1/pfx/drive_c/games/windows-edition/game.exe',
        '/home/user/Games/windows/game.exe',
    ])("SETTINGS-70: a game at %s is not Wine's own", exePath => {
        expect(isUnreadableProgram(exePath, PLATFORMS)).toBe(false);
    });

    /* a native emulator (the ChimeraOS case): its own ELF, pinned as a program by a plugin */
    describe('a native program', () => {
        const p = pinned('ELF-BUILD');
        const match = (name: string, platforms: readonly Platform[]) =>
            matchElfProgram(name, () => 'ELF-BUILD', [p], notUnity(platforms));
        const emulator: Platform = {
            id: 'e',
            label: 'E',
            ownsBuildId: () => false,
            identify: () => null,
            emulatorPrograms: [/^myemu$/],
        };

        it("SETTINGS-70: a plugin pinning a platform emulator's own ELF does not match it", () => {
            expect(match('myemu', [emulator])).toBeNull();
        });

        it('SETTINGS-70: the same program matches when no platform names it', () => {
            expect(match('myemu', [])?.plugin).toBe(p);
        });

        it.each(['wineserver', 'wine64-preloader'])(
            "SETTINGS-70: Wine's own %s is never matched",
            name => {
                expect(match(name, [])).toBeNull();
            },
        );
    });
});

/* SETTINGS-104, 105: the list in the matcher. A plugin pinning the build is not enough. */
describe('never-readable programs in the matcher', () => {
    const image = (exePath: string, buildId: string) => ({ exePath, pe: { buildId } });
    const pinned = (buildId: string, hints: string[] = []) => ({
        ...plugin(undefined, [buildId], { kind: 'program' }),
        executableHints: hints,
    });

    it.each(['firefox', 'Chrome', 'discord', 'gpg-agent', 'steamwebhelper', 'gameslate'])(
        'SETTINGS-104: a native %s is not matched whatever build the plugin pins or hints',
        name => {
            expect(matchElfProgram(name, () => 'B', [pinned('B')], notUnity([]))).toEqual({
                refused: true,
            });
            expect(
                matchElfProgram(name, () => 'B', [pinned('B', [name])], notUnity([]))?.plugin,
            ).toBe(undefined);
        },
    );

    it('SETTINGS-104: the build id of a refused program is never read', () => {
        let read = 0;
        matchElfProgram('firefox', () => (read++, 'B'), [pinned('B')], notUnity([]));
        expect(read).toBe(0);
    });

    it('SETTINGS-104: a Wine PE named steam.exe, Discord.EXE or Slack.exe is not matched, wherever it sits', () => {
        for (const exe of [
            '/home/user/pfx/drive_c/windows/system32/steam.exe',
            '/home/user/Games/steam.exe',
            '/home/user/pfx/drive_c/Program Files/Discord/Discord.EXE',
            '/home/user/pfx/drive_c/Slack/slack.exe',
        ])
            expect(matchPeImages([image(exe, 'PE')], [pinned('PE')], notUnity([])), exe).toEqual({
                refused: true,
            });
    });

    it('SETTINGS-104: a refused PE mapped beside the game refuses the whole process, as openMemory reads all of it', () => {
        const match = matchPeImages(
            [image('/x/Games/steam.exe', 'PE'), image('/x/Game/game.exe', 'PE')],
            [pinned('PE')],
            notUnity([]),
        );
        expect(match).toEqual({ refused: true });
        const after = matchPeImages(
            [image('/x/Game/game.exe', 'PE'), image('/x/Games/steam.exe', 'PE')],
            [pinned('PE')],
            notUnity([]),
        );
        expect(after).toEqual({ refused: true });
    });

    it('SETTINGS-104: a native program whose file was replaced while it ran is refused, whatever the plugin pins', () => {
        let read = 0;
        const match = matchElfProgram(
            'firefox (deleted)',
            () => (read++, 'B'),
            [pinned('B')],
            notUnity([]),
        );
        expect(match).toEqual({ refused: true });
        expect(read).toBe(0);
        expect(
            matchElfProgram(
                'firefox (deleted)',
                () => 'B',
                [pinned('B', ['firefox'])],
                notUnity([]),
            ),
        ).toEqual({ refused: true, refusedProgram: 'firefox' });
    });

    it('SETTINGS-105: the name rides along only when a plugin lists the program', () => {
        expect(
            matchElfProgram('firefox', () => 'B', [pinned('B', ['Firefox'])], notUnity([])),
        ).toEqual({
            refused: true,
            refusedProgram: 'firefox',
        });
        const stub = '/pfx/drive_c/windows/system32/steam.exe';
        expect(
            matchPeImages([image(stub, 'PE')], [pinned('PE', ['steam.exe'])], notUnity([])),
        ).toEqual({
            refused: true,
            refusedProgram: 'steam.exe',
        });
    });

    it('SETTINGS-104: a game that is not on the list is matched as before', () => {
        expect(
            matchElfProgram('dsda-doom', () => 'B', [pinned('B')], notUnity([]))?.plugin,
        ).toBeDefined();
    });
});

/* #317, SHELL-37: every way a game is read says which game's plugin knew it and the build read,
 * beside the developer's line, so the page can say it in plain words. */
describe('a known game in a version no plugin checked', () => {
    const hinted = (hints: string[], buildIds: string[] = ['VERIFIED']) => ({
        ...plugin(undefined, buildIds, { kind: 'program' }),
        executableHints: hints,
    });

    it("SHELL-37, SHELL-72: a native program names its plugin's game and the build id read", () => {
        const match = matchElfProgram(
            'soh.elf',
            () => 'abc123',
            [hinted(['soh.elf'])],
            notUnity([]),
        );
        expect(match?.unsupportedVersion).toEqual({
            gameId: 'g',
            buildId: 'abc123',
            system: 'Linux',
        });
        expect(match?.plugin).toBeUndefined();
    });

    it('SHELL-37: so does one whose file was replaced while it ran, in any case of letters', () => {
        const match = matchElfProgram(
            '/games/SoH.elf (deleted)',
            () => 'abc123',
            [hinted(['soh.elf'])],
            notUnity([]),
        );
        expect(match?.unsupportedVersion).toMatchObject({ gameId: 'g', buildId: 'abc123' });
    });

    it('SHELL-37, SHELL-72: a Windows game under Proton names its game and the PE build id', () => {
        const exe = '/home/user/.steam/compatdata/1/pfx/drive_c/Game/soh.exe';
        const match = matchPeImages(
            [{ exePath: exe, pe: { buildId: 'PE-NEW' } }],
            [hinted(['soh.exe'])],
            notUnity([]),
        );
        expect(match.unsupportedVersion).toEqual({
            gameId: 'g',
            buildId: 'PE-NEW',
            system: 'Windows',
        });
    });

    it('SHELL-37: a PE with no build id says so with no id, never an invented one', () => {
        const match = matchPeImages(
            [{ exePath: '/p/soh.exe', pe: { buildId: null } }],
            [hinted(['soh.exe'])],
            notUnity([]),
        );
        expect(match.unsupportedVersion).toEqual({ gameId: 'g', buildId: null, system: 'Windows' });
    });

    it("SHELL-37: a game in an emulator names its plugin's game and the image's build id", () => {
        const image = psxIsoImage();
        const slice = (o: number, l: number) =>
            o >= 0 && o + l <= image.length ? image.subarray(o, o + l) : null;
        const disc = readPsxDisc(slice)!;
        const discFs: DiscFs = {
            readText: p => (p === '/roms/cc.cue' ? 'FILE "cc.bin" BINARY\n' : null),
            stamp: p => (p === '/roms/cc.bin' ? { size: image.length, mtimeMs: 1 } : null),
            openSliceReader: (p, run) => (p === '/roms/cc.bin' ? run(slice) : null),
        };
        const match = matchPsxDisc(
            ['retroarch', '/roms/cc.cue'],
            [plugin(undefined, ['SLUS-01041.00000000'])],
            discFs,
        );
        expect(match?.unsupportedVersion).toEqual({ gameId: 'g', buildId: psxBuildId(disc) });
    });

    it('SHELL-37: a plugin that lists no such game, and a verified build, say nothing of a version', () => {
        expect(
            matchElfProgram('other', () => 'abc', [hinted(['soh.elf'])], notUnity([])),
        ).toBeNull();
        const ok = matchElfProgram(
            'soh.elf',
            () => 'VERIFIED',
            [hinted(['soh.elf'])],
            notUnity([]),
        );
        expect(ok?.plugin).toBeDefined();
        expect(ok?.unsupportedVersion).toBeUndefined();
    });
});
