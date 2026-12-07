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
import { runDrive } from './drive.js';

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

    const run = (flags: Array<[string, string]>, after?: number) =>
        attractMovie({
            length: '20000',
            rom: fakeRom('X'),
            romSha1: SHA1,
            flags: new Map(flags),
            after,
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

    it('reaches attract from the command line: it reads the ROM it was given', async () => {
        await expect(
            runDrive(['attract', '/home/user/no-such-rom.z64', '100', '--every', '10']),
        ).rejects.toThrow(/ENOENT/);
    });
});
