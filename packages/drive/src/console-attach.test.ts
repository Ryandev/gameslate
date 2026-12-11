import { Bytes } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { ConsoleImage, ConsoleMemory, Platform } from '@gameslate/sources';
import { consoleImageOf, n64Screen, peekValue } from './console-attach.js';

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

describe('n64Screen', () => {
    const memory = (byteOrder: 'big' | 'little') => ({ byteOrder }) as unknown as ConsoleMemory;
    it("takes an N64's memory and refuses a PlayStation's", () => {
        expect(n64Screen(memory('big')).byteOrder).toBe('big');
        expect(() => n64Screen(memory('little'))).toThrow(/isn't running an N64 game/);
    });
});

describe('consoleImageOf', () => {
    /* a platform whose image is any argument ending in `ext` */
    const platform = (id: string, ext: string): Platform => {
        const self: Platform = {
            id,
            label: id.toUpperCase(),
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

    it('names the consoles it tried when none finds a game', () => {
        expect(() => consoleImageOf(7, ['emu', '--help'], platforms)).toThrow(
            'process 7 has no game for any console on its command line (A, B)',
        );
    });

    it("throws a platform's own error for a file it can't read", () => {
        const broken: Platform = {
            id: 'c',
            label: 'C',
            identify: () => {
                throw new Error("a C disc on the command line couldn't be read: EACCES");
            },
        };
        expect(() => consoleImageOf(1, ['emu', 'x'], [broken, ...platforms])).toThrow(/EACCES/);
    });
});
