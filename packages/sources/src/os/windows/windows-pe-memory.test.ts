import { describe, expect, it } from 'vitest';
import { fakePeImage } from '../../testing/fake-pe.js';
import { buildIdInMemory, type ReadImage } from './windows-pe-memory.js';

const ID = '8a9aa6d976cb69489e87c4330cf86369';
const over =
    (bytes: Buffer): ReadImage =>
    (offset, length) =>
        offset + length > bytes.length ? null : bytes.subarray(offset, offset + length);

describe('WINGAME-07: the build id of an image in memory', () => {
    it('WINGAME-07: reads the CodeView id from the headers where they sit in memory', () => {
        expect(buildIdInMemory(over(fakePeImage(ID)))).toBe(ID);
    });

    it.each([
        ['not MZ', (b: Buffer) => b.writeUInt16LE(0x1234, 0)],
        ['an NT header far away', (b: Buffer) => b.writeUInt32LE(0x7fffffff, 0x3c)],
        [
            'an NT header past the first page',
            (b: Buffer) => {
                b.copy(b, 0x1800, 0x80, 0x80 + 24 + 0xf0);
                b.writeUInt32LE(0x1800, 0x3c);
            },
        ],
        ['no PE signature', (b: Buffer) => b.writeUInt32LE(0, 0x80)],
        ['a 32-bit machine', (b: Buffer) => b.writeUInt16LE(0x14c, 0x84)],
        ['a huge optional header', (b: Buffer) => b.writeUInt16LE(0xffff, 0x94)],
        ['a PE32 optional header', (b: Buffer) => b.writeUInt16LE(0x10b, 0x98)],
        ['no debug directory entry', (b: Buffer) => b.writeUInt32LE(0, 0x98 + 112 + 48)],
        ['a debug directory too large', (b: Buffer) => b.writeUInt32LE(1 << 30, 0x98 + 112 + 52)],
        [
            'a debug directory off the image',
            (b: Buffer) => b.writeUInt32LE(0x7000_0000, 0x98 + 112 + 48),
        ],
        ['a CodeView of the wrong type', (b: Buffer) => b.writeUInt32LE(3, 0x1000 + 12)],
        ['a CodeView record too small', (b: Buffer) => b.writeUInt32LE(4, 0x1000 + 16)],
        ['a CodeView record that isn’t RSDS', (b: Buffer) => b.write('NB10', 0x1040, 'ascii')],
    ])('WINGAME-07: %s gives no build id and never throws', (_name, damage) => {
        const image = fakePeImage(ID);
        damage(image);
        expect(buildIdInMemory(over(image))).toBeNull();
    });

    it('WINGAME-07: memory that can’t be read gives no build id', () => {
        expect(buildIdInMemory(() => null)).toBeNull();
        expect(buildIdInMemory(over(fakePeImage(ID).subarray(0, 100)))).toBeNull();
    });
});
