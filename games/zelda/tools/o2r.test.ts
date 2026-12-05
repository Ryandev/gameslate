import fs from 'node:fs';
import path from 'node:path';
import type { InputFile } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { O2rArchive, readChunked } from './o2r.js';

/* Archives written by Python's zipfile (the library this replaces); synthetic, no game data. */

function inputFrom(file: string): InputFile {
    const bytes = fs.readFileSync(file);
    return {
        name: path.basename(file),
        size: bytes.length,
        read: (o, l) => {
            if (o < 0 || o + l > bytes.length) throw new Error('a read past the end');
            return bytes.subarray(o, o + l);
        },
    };
}
const fixture = (name: string) => inputFrom(path.join(__dirname, '../fixtures', name));

describe('O2rArchive', () => {
    it('lists and reads stored and deflated resources, past an archive comment', () => {
        const archive = O2rArchive.open(fixture('o2r-small.zip'));
        expect([...archive.paths()].sort()).toEqual([
            'alt/textures/stored',
            'textures/deflated',
            'textures/stored',
        ]);
        expect(new TextDecoder().decode(archive.read('textures/stored'))).toBe(
            'plain bytes '.repeat(3),
        );
        expect(new TextDecoder().decode(archive.read('textures/deflated'))).toBe(
            'GameSlate synthetic resource '.repeat(40),
        );
        expect(archive.read('missing')).toBeUndefined();
        expect(archive.has('alt/textures/stored')).toBe(true);
    });

    it('reads an entry whose sizes are in a ZIP64 extra field', () => {
        const archive = O2rArchive.open(fixture('o2r-zip64-entry.zip'));
        expect(new TextDecoder().decode(archive.read('big/entry'))).toBe(
            'forced zip64 entry '.repeat(10),
        );
    });

    /* Review fix: Python's zipfile caught damage with CRC-32; so must this. */
    it('refuses a damaged resource instead of returning wrong bytes', () => {
        const bytes = Buffer.from(
            fs.readFileSync(path.join(__dirname, '../fixtures/o2r-small.zip')),
        );
        const at = bytes.indexOf('plain bytes');
        bytes[at] = 0x50; // 'p' -> 'P'
        const damaged: InputFile = {
            name: 'bad.o2r',
            size: bytes.length,
            read: (o, l) => bytes.subarray(o, o + l),
        };
        const archive = O2rArchive.open(damaged);
        expect(() => archive.read('textures/stored')).toThrow(/damaged/);
        /* a flipped bit inside a deflated entry */
        const deflated = Buffer.from(
            fs.readFileSync(path.join(__dirname, '../fixtures/o2r-small.zip')),
        );
        const local = deflated.indexOf('textures/deflated') + 'textures/deflated'.length;
        deflated[local + 4] = (deflated[local + 4] ?? 0) ^ 0x01;
        const archive2 = O2rArchive.open({
            name: 'bad2.o2r',
            size: deflated.length,
            read: (o, l) => deflated.subarray(o, o + l),
        });
        expect(() => archive2.read('textures/deflated')).toThrow();
    });

    it('refuses a file that is not a zip', () => {
        const bytes = new Uint8Array(100);
        const notZip: InputFile = {
            name: 'x.o2r',
            size: 100,
            read: (o, l) => bytes.subarray(o, o + l),
        };
        expect(() => O2rArchive.open(notZip)).toThrow(/not a zip archive/);
    });

    /* > 65535 entries needs the ZIP64 end of directory; that archive is too big to commit. */
    it.skipIf(!process.env.O2R_MANY_ZIP)('reads an archive with more than 65535 entries', () => {
        const archive = O2rArchive.open(inputFrom(process.env.O2R_MANY_ZIP ?? ''));
        expect([...archive.paths()].length).toBe(70000);
        expect(new TextDecoder().decode(archive.read('r/69999'))).toBe('69999');
    });
});

/* MM Reloaded's 4K pack holds 64 MiB textures, over the sandbox's single-read cap (2026-11-30) */
describe('readChunked', () => {
    const bytes = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);
    const capped = (cap: number): InputFile => ({
        name: 'pack.o2r',
        size: bytes.length,
        read: (o, l) => {
            if (l > cap) throw new Error(`an input read of ${l} bytes is over the limit`);
            return bytes.slice(o, o + l);
        },
    });

    it('reads a range bigger than one read may be, in pieces, byte for byte', () => {
        expect(readChunked(capped(64), 10, 900, 64)).toEqual(bytes.slice(10, 910));
    });

    it('reads a small range in one go', () => {
        expect(readChunked(capped(64), 0, 64, 64)).toEqual(bytes.slice(0, 64));
    });
});
