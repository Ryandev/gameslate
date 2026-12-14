import { Bytes } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { ConsoleImage, Platform } from '@gameslate/sources';
import { consoleImageOf, peekValue } from './console-attach.js';

describe('peekValue', () => {
    const bytes = new Bytes(Uint8Array.from([0xfe, 0x01, 0x02, 0x80]));
    it.each([
        [1, 'big', -2],
        [1, 'little', -2],
        [2, 'big', -511],
        [2, 'little', 0x01fe],
        [4, 'big', -0x1fefd80],
        [4, 'little', -0x7ffdfe02],
    ] as const)('reads %i bytes %s-endian', (size, byteOrder, value) => {
        expect(peekValue(bytes, size, byteOrder)).toBe(value);
    });
});

describe('consoleImageOf', () => {
    /* a platform whose image is any argument ending in `ext` */
    const platform = (id: string, ext: string): Platform => {
        const self: Platform = {
            id,
            label: id.toUpperCase(),
            ownsBuildId: () => false,
            identify: args => {
                const file = args.find(a => a.endsWith(ext));
                return file ? ({ platform: self, path: file, buildId: id } as ConsoleImage) : null;
            },
        };
        return self;
    };
    const platforms = [platform('a', '.rom'), platform('b', '.cue')];

    it('takes the first platform that finds its game', () => {
        expect(consoleImageOf(1, ['emu', '/g/x.cue'], platforms).buildId).toBe('b');
        expect(consoleImageOf(1, ['emu', '/g/x.cue', '/g/y.rom'], platforms).buildId).toBe('a');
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
        consoleImageOf(31, ['emu', '/g/x.cue'], [watching, ...platforms]);
        expect(asked).toEqual([31]);
    });

    it('names the consoles it tried when none finds a game', () => {
        expect(() => consoleImageOf(7, ['emu', '--help'], platforms)).toThrow(
            'process 7 has no game for any console on its command line (A, B)',
        );
    });

    it("throws a platform's own error for a file it can't read", () => {
        const broken: Platform = {
            id: 'c',
            label: 'C',
            ownsBuildId: () => false,
            identify: () => {
                throw new Error("a C disc on the command line couldn't be read: EACCES");
            },
        };
        expect(() => consoleImageOf(1, ['emu', 'x'], [broken, ...platforms])).toThrow(/EACCES/);
    });
});
