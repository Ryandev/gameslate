import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { n64RomSha1 } from './n64-sha1.js';
import { fakeRom, reorder } from './testing/n64-fakes.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-n64-sha1-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function file(name: string, bytes: Uint8Array): string {
    const at = path.join(dir, name);
    fs.writeFileSync(at, bytes);
    return at;
}

const rom = fakeRom();
const z64Sha1 = createHash('sha1').update(rom).digest('hex');

describe('n64RomSha1', () => {
    it.each([
        ['.z64', [0, 1, 2, 3]],
        ['.v64', [1, 0, 3, 2]],
        ['.n64', [3, 2, 1, 0]],
    ])(
        "SETTINGS-49: hashes a %s dump as its big-endian bytes, the .z64's sha1",
        async (ext, order) => {
            const dump = file(`game${ext}`, reorder(rom, order));
            expect(await n64RomSha1(dump)).toBe(z64Sha1);
            /* chunks that split words: a word's bytes carry over to the next chunk */
            expect(await n64RomSha1(dump, 7)).toBe(z64Sha1);
        },
    );

    it('SETTINGS-49: refuses, naming the file, what is not a whole ROM', async () => {
        const notRom = file('notes.z64', new Uint8Array(64));
        await expect(n64RomSha1(notRom)).rejects.toThrow(
            `${notRom} couldn't be hashed: it isn't an N64 ROM`,
        );
        const ragged = file('ragged.v64', reorder(rom, [1, 0, 3, 2]).subarray(0, rom.length - 1));
        await expect(n64RomSha1(ragged)).rejects.toThrow(/isn't a whole number of 4-byte words/);
        const tiny = file('tiny.z64', new Uint8Array(3));
        await expect(n64RomSha1(tiny)).rejects.toThrow(/shorter than a header/);
        await expect(n64RomSha1(path.join(dir, 'gone.z64'))).rejects.toThrow(/ENOENT/);
    });
});
