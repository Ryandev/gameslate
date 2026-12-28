import { describe, expect, it } from 'vitest';
import { coveredBy } from './pattern-cover.js';

describe('GAMEDIR-51: what a recorded pattern covers', () => {
    it('GAMEDIR-51: the file name is compared in any case', () => {
        expect(coveredBy('a.bin', ['A.BIN'])).toBe(true);
        expect(coveredBy('A.BIN', ['*.bin'])).toBe(true);
    });

    it('GAMEDIR-51: the folder part is compared exactly', () => {
        expect(coveredBy('mods/a.bin', ['mods/a.bin'])).toBe(true);
        expect(coveredBy('Mods/a.bin', ['mods/a.bin'])).toBe(false);
        expect(coveredBy('mods/A.BIN', ['mods/a.bin'])).toBe(true);
    });

    it('GAMEDIR-51: a star never reaches into a subfolder', () => {
        expect(coveredBy('mods/a.bin', ['*.bin'])).toBe(false);
    });
});
