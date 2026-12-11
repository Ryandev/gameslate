import { describe, expect, it } from 'vitest';
import { findZipEntry, readBk2 } from './bk2.js';
import { movieSyncSettings } from './bk2-settings.js';
import { isNeutral } from './tas-run.js';
import {
    MAX_ATTRACT_FRAMES,
    PRESS_FRAMES,
    attractLength,
    attractMovie,
    attractPak,
    attractPresses,
    everyFrames,
    idleMovie,
} from './attract.js';
import { runDrive } from '../drive.js';
import { SAVERAM_BYTES } from './n64-saveram.js';
import { STICK_PUSH } from './boot-steps.js';

/* a made-up big-endian ROM: the .z64 magic, then a header name */
function fakeRom(name: string): Buffer {
    const rom = Buffer.alloc(0x1000);
    rom.writeUInt32BE(0x80371240, 0);
    rom.write(name.padEnd(20, ' '), 0x20, 'latin1');
    return rom;
}

const SHA1 = 'ab'.repeat(20);

describe('drive attract', () => {
    it('makes a movie of that many neutral frames, for the ROM, that the tas reader takes', () => {
        const movie = readBk2(
            idleMovie({
                frames: 5,
                rom: fakeRom('ATTRACT TEST'),
                romSha1: SHA1,
                bizhawkVersion: '2.9.1',
            }),
        );
        expect(movie.frames).toHaveLength(5);
        expect(movie.frames.every(isNeutral)).toBe(true);
        expect(movie.otherPlayerFrames).toBe(0);
        expect(movie.powerFrames).toBe(0);
        expect(movie.header.get('SHA1')).toBe(SHA1.toUpperCase());
        expect(movie.header.get('emuVersion')).toBe('Version 2.9.1');
        expect(movie.header.get('Core')).toBe('Mupen64Plus');
        expect(movie.header.get('GameName')).toBe('ATTRACT TEST');
    });

    it('asks for the interpreter and GLideN64, player 1 alone and the Expansion Pak in', () => {
        const file = idleMovie({
            frames: 1,
            rom: fakeRom('X'),
            romSha1: SHA1,
            bizhawkVersion: '2.9.1',
        });
        expect(movieSyncSettings(file)).toEqual({ Core: 1, VideoPlugin: 4 });
        const settings: unknown = JSON.parse(
            findZipEntry(file, 'SyncSettings.json')?.toString() ?? '',
        );
        expect(settings).toMatchObject({
            o: {
                DisableExpansionSlot: false,
                Controllers: [
                    { IsConnected: true },
                    { IsConnected: false },
                    { IsConnected: false },
                    { IsConnected: false },
                ],
            },
        });
    });

    it.each([
        [undefined, 1],
        ['none', 1],
        ['memory', 2],
        ['rumble', 3],
    ])("gives player 1 alone the pak --pak %s asks for (BizHawk's PakType %i)", (flag, type) => {
        const file = idleMovie({
            frames: 1,
            rom: fakeRom('X'),
            romSha1: SHA1,
            bizhawkVersion: '2.9.1',
            pak: attractPak(flag),
        });
        const settings: unknown = JSON.parse(
            findZipEntry(file, 'SyncSettings.json')?.toString() ?? '',
        );
        expect(settings).toMatchObject({
            o: {
                Controllers: [{ PakType: type }, { PakType: 1 }, { PakType: 1 }, { PakType: 1 }],
            },
        });
    });

    it.each(['transfer', 'Memory', ''])('refuses --pak %j', flag => {
        expect(() => attractPak(flag)).toThrow(/none, memory or rumble/);
    });

    it('holds each --press button from its frame for PRESS_FRAMES frames, and nothing else', () => {
        const presses = attractPresses('3:A,10:Start', 20);
        const movie = readBk2(
            idleMovie({
                frames: 20,
                rom: fakeRom('X'),
                romSha1: SHA1,
                bizhawkVersion: '2.9.1',
                presses,
            }),
        );
        const pressed = movie.frames.flatMap((f, i) => [...f.pad.buttons].map(b => `${i}:${b}`));
        const held = (from: number, button: string) =>
            Array.from({ length: PRESS_FRAMES }, (_, k) => `${from + k}:${button}`);
        expect(pressed).toEqual([...held(3, 'A'), ...held(10, 'Start')]);
        expect(movie.frames.every(f => f.pad.x === 0 && f.pad.y === 0)).toBe(true);
    });

    it.each(['900', 'A', '0:A', '900:X', '900:a', '18:A', '17:A', '3:A,', '3:A,X'])(
        'refuses --press %j of 20 frames',
        flag => {
            expect(() => attractPresses(flag, 20)).toThrow(/--press/);
        },
    );

    it.each([
        ['16:A', [16]],
        ['3:A,8:A', [3, 8]],
        ['3:A,5:B', [3, 5]],
    ])('takes --press %j of 20 frames', (flag, frames) => {
        expect(attractPresses(flag, 20).map(p => p.frame)).toEqual(frames);
    });

    it('holds a --press for the frames given after its button', () => {
        const presses = attractPresses('3:A:10', 20);
        expect(presses).toEqual([{ frame: 3, button: 'A', hold: 10 }]);
        const movie = readBk2(
            idleMovie({
                frames: 20,
                rom: fakeRom('X'),
                romSha1: SHA1,
                bizhawkVersion: '2.9.1',
                presses,
            }),
        );
        expect(movie.frames.flatMap((f, i) => (f.pad.buttons.has('A') ? [i] : []))).toEqual([
            3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
        ]);
    });

    it.each([
        ['3:A:10,13:A', /presses need 11 frames between/],
        ['3:A:0', /isn't <frame>:<button>\[:<frames held>\]/],
        ['15:A:6', /runs past the movie's 20 frames/],
        ['3:A:2:1', /isn't/],
    ])('refuses --press %j with a hold', (flag, message) => {
        expect(() => attractPresses(flag, 20)).toThrow(message);
    });

    it('takes a press right after a held one ends', () => {
        expect(attractPresses('3:A:10,14:A', 20).map(p => p.frame)).toEqual([3, 14]);
    });

    it.each(['3:A,7:A', '3:A,4:A', '9:A,3:A,6:A'])(
        "refuses --press %j: one button's presses would run together",
        flag => {
            expect(() => attractPresses(flag, 20)).toThrow(/presses need 5 frames between/);
        },
    );

    it('takes a ROM with a blank header name: homebrew has none, and BizHawk takes an empty GameName', () => {
        const movie = readBk2(
            idleMovie({ frames: 1, rom: fakeRom(''), romSha1: SHA1, bizhawkVersion: '2.9.1' }),
        );
        expect(movie.header.get('GameName')).toBe('');
    });

    it('is the same bytes for the same ROM and length, so a rerun files beside the first', () => {
        const make = () =>
            idleMovie({ frames: 30, rom: fakeRom('X'), romSha1: SHA1, bizhawkVersion: '2.9.1' });
        expect(make().equals(make())).toBe(true);
    });

    it.each([
        ['byte-swapped (.v64)', Buffer.from([0x37, 0x80, 0x40, 0x12, ...Buffer.alloc(60)])],
        ['word-swapped (.n64)', Buffer.from([0x40, 0x12, 0x37, 0x80, ...Buffer.alloc(60)])],
        ['too short', Buffer.from([0x80, 0x37, 0x12, 0x40])],
    ])('refuses a ROM that is %s', (_, rom) => {
        expect(() => idleMovie({ frames: 1, rom, romSha1: SHA1, bizhawkVersion: '2.9.1' })).toThrow(
            /isn't a big-endian \.z64/,
        );
    });

    it.each([
        [100, '30', 0, [30, 60, 90]],
        [90, '30', 0, [30, 60, 90]],
        [100, '30', 60, [90]],
        [100, undefined, 0, []],
    ])('snapshots %i frames --every %s after %i at %j', (length, every, after, frames) => {
        expect(everyFrames(length, every, after)).toEqual(frames);
    });

    it.each(['0', '-30', '1.5', 'x', ''])('refuses --every %j', every => {
        expect(() => everyFrames(100, every)).toThrow(/isn't a number of frames/);
    });

    it.each(['0', '-1', '2e4', 'abc'])('refuses a length of %j', arg => {
        expect(() => attractLength(arg)).toThrow(/isn't a number of frames/);
    });

    it('takes up to MAX_ATTRACT_FRAMES frames and refuses one more', () => {
        expect(attractLength(String(MAX_ATTRACT_FRAMES))).toBe(MAX_ATTRACT_FRAMES);
        expect(() => attractLength(String(MAX_ATTRACT_FRAMES + 1))).toThrow(/past the 216000/);
    });

    const run = (
        flags: Array<[string, string]>,
        after?: number,
        files: Record<string, Buffer> = {},
    ) =>
        attractMovie({
            length: '20000',
            rom: fakeRom('X'),
            romSha1: SHA1,
            flags: new Map(flags),
            after,
            read: file => {
                const bytes = files[file];
                if (!bytes) throw new Error(`ENOENT: ${file}`);
                return bytes;
            },
        });

    it.each<[string, Array<[string, string]>, number | undefined]>([
        ['no flags', [], undefined],
        ['--every past the length', [['every', '30000']], undefined],
        ['--resume past the last --every frame', [['every', '10000']], 20000],
        ["--watch ''", [['watch', '']], undefined],
        ['--watch ,', [['watch', ',']], undefined],
    ])('refuses a run that would snapshot nothing: %s', (_, flags, after) => {
        expect(() => run(flags, after)).toThrow(/would snapshot nothing/);
    });

    it('takes a run with a watch, or an --every frame inside it', () => {
        expect(run([['watch', '0x800be9f0:4']]).targets).toEqual([]);
        expect(run([['every', '10000']]).targets).toEqual([10000, 20000]);
        expect(run([['every', '10000']], 10000).targets).toEqual([20000]);
    });

    /* the run adds each poke's snapshots (poke.ts), so a poke alone is enough */
    it.each(['poke', 'poke-file'])('takes a run whose only snapshots are --%s', name => {
        expect(run([[name, '1000:u8@0x801cab84=1']]).targets).toEqual([]);
    });

    it.each(['presss', 'emulator', 'after'])('refuses --%s, naming it', name => {
        expect(() =>
            run([
                ['every', '100'],
                [name, '10:A'],
            ]),
        ).toThrow(new RegExp(`doesn't take --${name} `));
    });

    it('puts --pak, --press and --bizhawk into the movie', () => {
        const { movieFile } = run([
            ['every', '100'],
            ['pak', 'memory'],
            ['press', '10:A'],
            ['bizhawk', '2.10'],
        ]);
        const settings: unknown = JSON.parse(
            findZipEntry(movieFile, 'SyncSettings.json')?.toString() ?? '',
        );
        expect(settings).toMatchObject({
            o: { Controllers: [{ PakType: 2 }, { PakType: 1 }, { PakType: 1 }, { PakType: 1 }] },
        });
        const movie = readBk2(movieFile);
        const pressed = movie.frames.flatMap((f, i) => (f.pad.buttons.has('A') ? [i] : []));
        expect(pressed).toEqual([10, 11, 12, 13]);
        expect(movie.header.get('emuVersion')).toBe('Version 2.10');
    });

    it('makes a movie for BizHawk 2.9.1 with no pak and no presses when given none', () => {
        const { movieFile } = run([['every', '100']]);
        const settings: unknown = JSON.parse(
            findZipEntry(movieFile, 'SyncSettings.json')?.toString() ?? '',
        );
        expect(settings).toMatchObject({
            o: { Controllers: [{ PakType: 1 }, { PakType: 1 }, { PakType: 1 }, { PakType: 1 }] },
        });
        const movie = readBk2(movieFile);
        expect(movie.frames.every(isNeutral)).toBe(true);
        expect(movie.header.get('emuVersion')).toBe('Version 2.9.1');
    });

    it.each(['2', '2.9.1-rc', '../2.9', 'latest'])('refuses --bizhawk %j', version => {
        expect(() =>
            run([
                ['every', '100'],
                ['bizhawk', version],
            ]),
        ).toThrow(/isn't a BizHawk version/);
    });

    /* player 1's PakType in the movie's sync settings */
    const pakOf = (movieFile: Buffer): number => {
        const settings = JSON.parse(
            findZipEntry(movieFile, 'SyncSettings.json')?.toString() ?? '',
        ) as { o: { Controllers: Array<{ PakType: number }> } };
        return settings.o.Controllers[0]?.PakType ?? 0;
    };

    it('presses a --steps recipe from frame 0, each wait counted from the end of the last hold', () => {
        const { movieFile, presses } = run([
            ['every', '100'],
            ['steps', 'wait 10s, Start, wait 1s, C Down, wait 2f, A'],
        ]);
        expect(presses).toEqual([
            { frame: 600, button: 'Start' },
            { frame: 600 + PRESS_FRAMES + 60, button: 'C Down' },
            { frame: 600 + PRESS_FRAMES + 60 + PRESS_FRAMES + 2, button: 'A' },
        ]);
        const movie = readBk2(movieFile);
        const pressed = movie.frames.flatMap((f, i) => (f.pad.buttons.has('C Down') ? [i] : []));
        expect(pressed).toEqual([664, 665, 666, 667]);
    });

    it('holds a stick push in the movie as the stick pushed that way, with no button', () => {
        const { movieFile } = run([
            ['every', '100'],
            ['steps', 'wait 10f, Stick Down'],
        ]);
        const pushed = readBk2(movieFile).frames.flatMap((f, i) =>
            f.pad.y !== 0 || f.pad.x !== 0 ? [[i, f.pad.x, f.pad.y, f.pad.buttons.size]] : [],
        );
        expect(pushed).toEqual([10, 11, 12, 13].map(i => [i, 0, -STICK_PUSH, 0]));
    });

    it('reads a --steps-file recipe through the reader it was given', () => {
        const { presses } = run(
            [
                ['every', '100'],
                ['steps-file', 'verify/game-load-save.steps'],
            ],
            undefined,
            { 'verify/game-load-save.steps': Buffer.from('# boot\nwait 600f\nA\n') },
        );
        expect(presses).toEqual([{ frame: 600, button: 'A' }]);
    });

    it.each<[string, Array<[string, string]>, RegExp]>([
        [
            '--press beside --steps',
            [
                ['press', '10:A'],
                ['steps', 'A'],
            ],
            /--press or a recipe/,
        ],
        [
            '--press beside --steps-file',
            [
                ['press', '10:A'],
                ['steps-file', 'x.steps'],
            ],
            /--press or a recipe/,
        ],
        [
            '--steps beside --steps-file',
            [
                ['steps', 'A'],
                ['steps-file', 'x.steps'],
            ],
            /--steps or --steps-file, not both/,
        ],
        [
            'a recipe past the movie',
            [['steps', 'wait 400s, A']],
            /runs to frame 24004, past the movie's 20000/,
        ],
        ['a recipe ending one frame past it', [['steps', 'wait 19997f, A']], /runs to frame 20001/],
        [
            'a press of one button straight after another',
            [['steps', 'A, A']],
            /presses need 5 frames/,
        ],
        ['an unknown word', [['steps', 'wait 1s, Jump']], /"Jump" isn't a step/],
    ])('refuses %s', (_, flags, error) => {
        expect(() => run([['every', '100'], ...flags])).toThrow(error);
    });

    it("takes a recipe that ends on the movie's last frame", () => {
        expect(
            run([
                ['every', '100'],
                ['steps', 'wait 19996f, A'],
            ]).presses,
        ).toEqual([{ frame: 19996, button: 'A' }]);
    });

    const eep = Buffer.alloc(512, 0x5a);

    it("starts the movie from a --save: StartsFromSaveRam and the core's save RAM in MovieSaveRam.bin", () => {
        const { movieFile } = run(
            [
                ['every', '100'],
                ['save', 'game.eep'],
            ],
            undefined,
            { 'game.eep': eep },
        );
        expect(readBk2(movieFile).header.get('StartsFromSaveRam')).toBe('True');
        const saveRam = findZipEntry(movieFile, 'MovieSaveRam.bin');
        expect(saveRam?.length).toBe(SAVERAM_BYTES);
        expect(saveRam?.subarray(0, 512).equals(eep)).toBe(true);
        expect(pakOf(movieFile)).toBe(1);
    });

    it('makes a movie without save RAM when there is no --save', () => {
        const { movieFile } = run([['every', '100']]);
        expect(readBk2(movieFile).header.has('StartsFromSaveRam')).toBe(false);
        expect(findZipEntry(movieFile, 'MovieSaveRam.bin')).toBeUndefined();
    });

    it.each<[string, string | undefined, number, number?]>([
        ['a pak save, no --pak', undefined, 2],
        ['a pak save, --pak memory', 'memory', 2],
        ['a four-pak save, no --pak', undefined, 2, 0x20000],
    ])('gives %s a memory pak', (_, pak, type, bytes = 0x8000) => {
        const flags: Array<[string, string]> = [
            ['every', '100'],
            ['save', 'game.mpk'],
        ];
        if (pak) flags.push(['pak', pak]);
        const { movieFile } = run(flags, undefined, { 'game.mpk': Buffer.alloc(bytes) });
        expect(pakOf(movieFile)).toBe(type);
    });

    it.each<[string, Buffer, string, RegExp]>([
        ['game.mpk', Buffer.alloc(0x8000), 'rumble', /the save is a Controller Pak/],
        ['game.mpk', Buffer.alloc(0x8000), 'none', /the save is a Controller Pak/],
        ['game.eep', eep, 'memory', /fills no Controller Pak/],
        ['game.sra', Buffer.alloc(0x8000), 'memory', /fills no Controller Pak/],
        ['game.fla', Buffer.alloc(0x20000), 'memory', /fills no Controller Pak/],
    ])('refuses --save %s beside --pak %s', (name, bytes, pak, error) => {
        expect(() =>
            run(
                [
                    ['every', '100'],
                    ['save', name],
                    ...(/\.(sra|fla)$/.test(name)
                        ? [['save-order', 'swapped'] as [string, string]]
                        : []),
                    ['pak', pak],
                ],
                undefined,
                { [name]: bytes },
            ),
        ).toThrow(error);
    });

    it('takes --pak rumble beside an EEPROM save, and any --pak beside a whole .SaveRAM', () => {
        const rumble = run(
            [
                ['every', '100'],
                ['save', 'game.eep'],
                ['pak', 'rumble'],
            ],
            undefined,
            { 'game.eep': eep },
        );
        expect(pakOf(rumble.movieFile)).toBe(3);
        const whole = run(
            [
                ['every', '100'],
                ['save', 'Game.attract.SaveRAM'],
                ['pak', 'memory'],
            ],
            undefined,
            { 'Game.attract.SaveRAM': Buffer.alloc(SAVERAM_BYTES) },
        );
        expect(pakOf(whole.movieFile)).toBe(2);
    });

    it("refuses a whole .SaveRAM without --pak: the file can't say which pak its run had", () => {
        expect(() =>
            run(
                [
                    ['every', '100'],
                    ['save', 'Game.attract.SaveRAM'],
                ],
                undefined,
                { 'Game.attract.SaveRAM': Buffer.alloc(SAVERAM_BYTES) },
            ),
        ).toThrow(/needs --pak/);
    });

    it('refuses --save-order without a --save, and a .sra without one', () => {
        expect(() =>
            run([
                ['every', '100'],
                ['save-order', 'cart'],
            ]),
        ).toThrow(/--save-order needs a --save/);
        expect(() =>
            run(
                [
                    ['every', '100'],
                    ['save', 'game.sra'],
                ],
                undefined,
                { 'game.sra': Buffer.alloc(0x8000) },
            ),
        ).toThrow(/--save-order cart .* or swapped/);
    });

    const RA: Array<[string, string]> = [
        ['retroarch', '/home/user/RetroArch.AppImage'],
        ['core', '/home/user/cores/mupen64plus_next_libretro.so'],
        ['every', '100'],
    ];

    it('runs in BizHawk unless --retroarch, and in RetroArch with its core when given', () => {
        expect(run([['every', '100']]).emulator).toEqual({ emulator: 'bizhawk' });
        expect(run(RA).emulator).toEqual({
            emulator: 'retroarch',
            retroarch: '/home/user/RetroArch.AppImage',
            core: '/home/user/cores/mupen64plus_next_libretro.so',
        });
    });

    /* the same movie either way, so `drive tas --retroarch` with it files beside the attract run */
    it('makes the movie a BizHawk run would, presses and all, for a RetroArch run', () => {
        const press: Array<[string, string]> = [['press', '10:A']];
        const bizhawk = run([['every', '100'], ...press]).movieFile;
        expect(run([...RA, ...press]).movieFile.equals(bizhawk)).toBe(true);
        expect(run([...RA, ['steps', 'wait 1s, Start']]).presses).toEqual([
            { frame: 60, button: 'Start' },
        ]);
    });

    it.each([
        'watch',
        'bizhawk',
        'resume',
        'collect',
        'video',
        'cpu',
        'save',
        'save-order',
        'poke',
        'poke-file',
    ])('refuses --%s on a RetroArch run, saying why', name => {
        expect(() => run([...RA, [name, '1']])).toThrow(
            new RegExp(`--${name} isn't for a --retroarch run: .+`),
        );
    });

    it.each(['core', 'options', 'port'])('refuses --%s without --retroarch', name => {
        expect(() =>
            run([
                ['every', '100'],
                [name, '1'],
            ]),
        ).toThrow(new RegExp(`--${name} needs --retroarch`));
    });

    it('refuses --retroarch without --core', () => {
        expect(() =>
            run([
                ['every', '100'],
                ['retroarch', '/home/user/RetroArch.AppImage'],
            ]),
        ).toThrow(/needs --core/);
    });

    it('reaches attract from the command line: it reads the ROM it was given', async () => {
        await expect(
            runDrive(['attract', '/home/user/no-such-rom.z64', '100', '--every', '10']),
        ).rejects.toThrow(/ENOENT/);
    });
});

describe('opposite stick pushes', () => {
    it.each([
        '3:Stick Up,5:Stick Down',
        '3:Stick Left:10,12:Stick Right',
        '5:Stick Down,3:Stick Up',
    ])('refuses %j: they would push the stick both ways at once', flag => {
        expect(() => attractPresses(flag, 40)).toThrow(/push the stick both ways at once/);
    });

    it('takes them one after the other, and pushes on two axes at once', () => {
        expect(attractPresses('3:Stick Up,7:Stick Down', 40)).toHaveLength(2);
        expect(attractPresses('3:Stick Up,3:Stick Left', 40)).toHaveLength(2);
    });
});
