import { describe, expect, it } from 'vitest';
import { zipEntries } from '../../../sdk/build/zip.mjs';
import { insideFolder, readZip, topFolder, unsafeEntryName } from './zip.js';

/* Zips made by the sdk's release writer (what `gameslate-plugin build --release` uploads), then
 * bent one way each: the reader is the boundary for zips from any URL. */
const text = (s: string) => Buffer.from(s, 'utf8');
const SYMLINK_MODE = 0o120777;
const FIFO_MODE = 0o010644;

/* offset of the first central directory entry */
const centralAt = (zip: Buffer) => zip.readUInt32LE(zip.length - 22 + 16);

describe('readZip', () => {
    it("reads what the sdk's release writer makes", () => {
        const zip = zipEntries([
            { name: 'p/manifest.json', data: text('{}') },
            { name: 'p/registry/games/g/manifest.json', data: text('[1]') },
        ]);
        expect(readZip(zip).map(f => [f.name, f.data.toString()])).toEqual([
            ['p/manifest.json', '{}'],
            ['p/registry/games/g/manifest.json', '[1]'],
        ]);
    });

    it.each([
        ['../evil.js', /"\.\."/],
        ['p/../../evil.js', /"\.\."/],
        ['/etc/passwd', /absolute/],
        ['C:/evil.js', /absolute/],
        ['p\\..\\evil.js', /backslash/],
        ['p//x', /empty/],
        ['p/./x', /"\."/],
    ])('refuses the entry name %s', (name, problem) => {
        expect(() => readZip(zipEntries([{ name, data: text('x') }]))).toThrow(problem);
    });

    it('refuses a symlink and other special files', () => {
        const link = zipEntries([
            { name: 'p/link', data: text('/etc/passwd'), mode: SYMLINK_MODE },
        ]);
        expect(() => readZip(link)).toThrow(/symlink/);
        const fifo = zipEntries([{ name: 'p/fifo', data: text(''), mode: FIFO_MODE }]);
        expect(() => readZip(fifo)).toThrow(/special file/);
    });

    it('refuses more entries or bytes than the limits', () => {
        const zip = zipEntries([
            { name: 'p/a', data: Buffer.alloc(600) },
            { name: 'p/b', data: Buffer.alloc(600) },
        ]);
        const limits = { maxEntries: 10, maxEntryBytes: 1000, maxTotalBytes: 1000 };
        expect(() => readZip(zip, limits)).toThrow(/more than 1000 bytes/);
        expect(() => readZip(zip, { ...limits, maxEntryBytes: 500 })).toThrow(/larger than 500/);
        expect(() => readZip(zip, { ...limits, maxEntries: 1 })).toThrow(/more than 1 entries/);
    });

    it('stops a zip bomb at its declared size', () => {
        const zip = zipEntries([{ name: 'p/bomb', data: Buffer.alloc(1_000_000) }]);
        /* the central directory claims 10 bytes; the data inflates to a megabyte */
        zip.writeUInt32LE(10, centralAt(zip) + 24);
        expect(() => readZip(zip)).toThrow(/doesn't inflate to its size/);
    });

    it('refuses a CRC mismatch, encryption and a duplicate name', () => {
        const crc = zipEntries([{ name: 'p/a', data: text('abc') }]);
        crc.writeUInt32LE(0, centralAt(crc) + 16);
        expect(() => readZip(crc)).toThrow(/CRC/);
        const encrypted = zipEntries([{ name: 'p/a', data: text('abc') }]);
        encrypted.writeUInt16LE(1, centralAt(encrypted) + 8);
        expect(() => readZip(encrypted)).toThrow(/encrypted/);
        const twice = zipEntries([
            { name: 'p/a', data: text('1') },
            { name: 'p/a', data: text('2') },
        ]);
        expect(() => readZip(twice)).toThrow(/twice/);
    });

    it('refuses what is not a zip', () => {
        expect(() => readZip(text('<html>not found</html>'))).toThrow(/not a zip/);
    });
});

describe('topFolder', () => {
    it('is the one folder every file is under', () => {
        expect(topFolder([{ name: 'p/a', data: text('') }])).toBe('p');
    });
    it('refuses two folders or a loose file', () => {
        const two = [
            { name: 'p/a', data: text('') },
            { name: 'q/a', data: text('') },
        ];
        expect(() => topFolder(two)).toThrow(/exactly one folder/);
        expect(() => topFolder([{ name: 'a', data: text('') }])).toThrow(/exactly one folder/);
    });
});

describe('unsafeEntryName and insideFolder', () => {
    it('accepts plain relative names and folders', () => {
        expect(unsafeEntryName('p/registry/games/g/maps/a.svg')).toBeNull();
        expect(unsafeEntryName('p/registry/')).toBeNull();
    });
    it('keeps a name inside the folder', () => {
        expect(insideFolder('/x/stage', 'p/a')).toBe('/x/stage/p/a');
        expect(() => insideFolder('/x/stage', '../a')).toThrow(/outside/);
    });
});
