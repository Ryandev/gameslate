import { describe, expect, it } from 'vitest';
import { loadedBuildId } from './loaded-build.js';
import type { ReadImage } from './pe-memory.js';
import { fakePeImage } from './testing/fake-pe.js';

const ID = '8a9aa6d976cb69489e87c4330cf86369';
const over =
    (bytes: Buffer): ReadImage =>
    (at, length) =>
        at + length > bytes.length ? null : bytes.subarray(at, at + length);
/* the read numbered `bad` fails, once */
const failing = (bytes: Buffer, bad: number) => {
    let reads = 0;
    const read: ReadImage = (at, length) => (reads++ === bad ? null : over(bytes)(at, length));
    return { read, count: () => reads };
};

describe('MONO-26: the build id of a library in a game under Proton', () => {
    it('is the id in its headers as they are loaded', () => {
        expect(loadedBuildId(over(fakePeImage(ID)))).toEqual({ kind: 'id', id: ID });
    });

    it('is unreadable, not none, whichever read fails, and right at the next look', () => {
        const whole = failing(fakePeImage(ID), -1);
        loadedBuildId(whole.read);
        /* the ELF's look, then the DOS, NT and optional headers, the debug directory, the record */
        expect(whole.count()).toBe(6);
        for (let bad = 0; bad < whole.count(); bad++) {
            const { read } = failing(fakePeImage(ID), bad);
            expect(loadedBuildId(read), `read ${bad} failing`).toEqual({ kind: 'unreadable' });
            expect(loadedBuildId(read)).toEqual({ kind: 'id', id: ID });
        }
    });

    it('is none for a library without one, and for what is no library', () => {
        const bare = fakePeImage(ID);
        bare.writeUInt32LE(0, 0x98 + 112 + 48);
        expect(loadedBuildId(over(bare))).toEqual({ kind: 'none' });
        expect(loadedBuildId(over(Buffer.alloc(0x1000, 1)))).toEqual({ kind: 'none' });
        const noCodeView = fakePeImage(ID);
        noCodeView.writeUInt32LE(3, 0x1000 + 12);
        expect(loadedBuildId(over(noCodeView))).toEqual({ kind: 'none' });
    });

    it.each([
        ['DOS header', 0, 0x40],
        ['debug directory', 0x1000, 0x1000 + 28],
        ['CodeView record', 0x1040, 0x1040 + 32],
    ])('is unreadable while its %s is all zeros, and right once filled in', (_, from, to) => {
        const image = fakePeImage(ID);
        image.fill(0, from, to);
        expect(loadedBuildId(over(image))).toEqual({ kind: 'unreadable' });
        fakePeImage(ID).copy(image, from, from, to);
        expect(loadedBuildId(over(image))).toEqual({ kind: 'id', id: ID });
    });
});
