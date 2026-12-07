import { describe, expect, it } from 'vitest';
import { findZipEntry, readBk2 } from './bk2.js';
import { movieSyncSettings } from './bk2-settings.js';
import { isNeutral } from './tas-run.js';
import {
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
        const settings = JSON.parse(findZipEntry(file, 'SyncSettings.json')?.toString() ?? '');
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

    it.each(['900', 'A', '0:A', '900:X', '900:a', '18:A'])('refuses --press %j', flag => {
        expect(() => attractPresses(flag, 20)).toThrow(/--press/);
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

    it('refuses a run that would snapshot nothing', () => {
        const run = (flags: Array<[string, string]>) =>
            attractMovie({
                length: '20000',
                rom: fakeRom('X'),
                romSha1: SHA1,
                flags: new Map(flags),
                after: undefined,
            });
        expect(() => run([])).toThrow(/needs --every <n> or --watch/);
        expect(run([['watch', '0x800be9f0:4']]).targets).toEqual([]);
        expect(run([['every', '10000']]).targets).toEqual([10000, 20000]);
    });

    it('shows its usage for a missing argument, before reading anything', async () => {
        await expect(runDrive(['attract', 'rom.z64'])).resolves.toBe(1);
    });
});
