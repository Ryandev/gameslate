import { describe, expect, it } from 'vitest';
import { readXbox360Disc, XBOX360_BUILD_ID, xbox360BuildId } from './xbox360-disc.js';
import { findXdvdfsPartition, findXdvdfsRootFile, type ReadAt } from './xdvdfs.js';
import { readXex, xexVersionText } from './xex.js';
import {
    FAKE_BUILD_ID,
    FAKE_IMAGE_BASE,
    FAKE_PE_CHECKSUM,
    FAKE_PE_TIMESTAMP,
    fakeXbox360Iso,
    fakeXexHeader,
} from './testing/xbox360-fakes.js';

const readerOf =
    (image: Uint8Array, shift = 0): ReadAt =>
    (offset, length) =>
        image.slice(offset - shift < 0 ? image.length : offset - shift, offset - shift + length);

/* an image whose partition starts far in, stored without the bytes before it (an XGD2 disc's
 * partition is 254 MiB in) */
function sparseAt(partition: number, image: Uint8Array): ReadAt {
    return (offset, length) =>
        offset < partition
            ? new Uint8Array(length)
            : image.slice(offset - partition, offset - partition + length);
}

describe('readXex', () => {
    it("SETTINGS-61: reads the title, media id, version, disc, load address and the PE image's checksum and timestamp", () => {
        const xex = readXex(
            fakeXexHeader({
                version: 0x20003105,
                discNumber: 2,
                discCount: 3,
                imageBase: 0x82400000,
            }),
        );
        expect(xex).toEqual({
            titleId: '54455354',
            mediaId: '0BADF00D',
            version: 0x20003105,
            discNumber: 2,
            discCount: 3,
            imageBase: 0x82400000,
            peChecksum: FAKE_PE_CHECKSUM,
            peTimestamp: FAKE_PE_TIMESTAMP,
        });
        expect(xexVersionText(0x20003105)).toBe('2.0.49.5');
    });

    it('takes the load address from the security info when the image base header is absent', () => {
        expect(
            readXex(fakeXexHeader({ imageBase: null, loadAddress: 0x82100000 }))?.imageBase,
        ).toBe(0x82100000);
    });

    it('is not an XEX2 header without its magic', () => {
        const header = fakeXexHeader();
        header[3] = 0x31;
        expect(readXex(header)).toBeNull();
        expect(readXex(new Uint8Array(4))).toBeNull();
    });

    it.each([
        ['without execution info', { withoutExecutionInfo: true }, /without execution info/],
        ["without the PE image's checksum", { withoutChecksum: true }, /checksum and timestamp/],
        ['whose execution info lies past its end', { headerBytes: 0x210 }, /past its end/],
    ])('refuses a header %s', (_, options, error) => {
        expect(() => readXex(fakeXexHeader(options))).toThrow(error);
    });

    it('refuses a header shorter than it says, and one with more optional headers than fit', () => {
        expect(() => readXex(fakeXexHeader().subarray(0, 0x100))).toThrow(/short of the 1024/);
        const header = fakeXexHeader();
        new DataView(header.buffer).setUint32(0x14, 1000, false);
        expect(() => readXex(header)).toThrow(/1000 optional headers/);
    });
});

describe('the XDVDFS volume', () => {
    it.each([
        ['a rebuilt image', 0],
        ['an XGD2 disc', 0xfd90000],
        ['an XGD3 disc', 0x2080000],
        ['a partition Xenia also tries at 0xFB20', 0xfb20],
        ['a partition Xenia also tries at 0x20600', 0x20600],
    ])('SETTINGS-61: finds default.xex in %s', (_, partition) => {
        const image = fakeXbox360Iso(undefined, { partition: 0 });
        const read = partition === 0 ? readerOf(image) : sparseAt(partition, image);
        expect(findXdvdfsPartition(read)).toBe(partition);
        expect(readXbox360Disc(read)?.titleId).toBe('54455354');
    });

    it('finds the file at any depth of the tree, in any case', () => {
        const file = (name: string) => ({ name, bytes: Uint8Array.of(1, 2, 3) });
        const image = fakeXbox360Iso([
            file('a'),
            file('b'),
            file('c'),
            file('d'),
            file('e'),
            file('f'),
            file('DEFAULT.XEX'),
        ]);
        const found = findXdvdfsRootFile(readerOf(image), 0, 'default.xex');
        expect(found?.size).toBe(3);
        expect(image.slice(found!.offset, found!.offset + 3)).toEqual(Uint8Array.of(1, 2, 3));
        expect(findXdvdfsRootFile(readerOf(image), 0, 'nothing.bin')).toBeNull();
    });

    it('stops at a tree that loops back on itself', () => {
        const image = fakeXbox360Iso([
            { name: 'a', bytes: new Uint8Array(1) },
            { name: 'b', bytes: new Uint8Array(1) },
        ]);
        /* b (a's left child, 16 bytes in) has itself as its right child */
        new DataView(image.buffer).setUint16(40 * 2048 + 16 + 2, 16 / 4, true);
        expect(findXdvdfsRootFile(readerOf(image), 0, 'default.xex')).toBeNull();
    });

    it('is no Xbox disc without the volume magic', () => {
        expect(
            readXbox360Disc(readerOf(fakeXbox360Iso(undefined, { magic: 'MICROSOFT*XBOX*MEDIB' }))),
        ).toBeNull();
        expect(readXbox360Disc(readerOf(new Uint8Array(0x20000)))).toBeNull();
    });

    it.each([
        ['no default.xex', [{ name: 'default.xbe', bytes: new Uint8Array(8) }], /no default\.xex/],
        [
            'a default.xex that is no XEX2',
            [{ name: 'default.xex', bytes: new Uint8Array(64) }],
            /isn't an XEX2/,
        ],
        [
            'a default.xex whose header is longer than the file',
            [{ name: 'default.xex', bytes: fakeXexHeader().subarray(0, 0x200) }],
            /says its header is 1024 bytes/,
        ],
    ])(
        'SETTINGS-61: says an Xbox disc with %s, rather than take it for no game',
        (_, entries, error) => {
            expect(() => readXbox360Disc(readerOf(fakeXbox360Iso(entries)))).toThrow(error);
        },
    );

    it('refuses a root folder that runs past the image', () => {
        const image = fakeXbox360Iso();
        expect(() => readXbox360Disc(readerOf(image.subarray(0, 40 * 2048 + 8)))).toThrow(
            /past the image's end/,
        );
    });
});

describe('xbox360BuildId', () => {
    it('SETTINGS-61: is the title id and the media id', () => {
        const xex = readXex(fakeXexHeader())!;
        expect(xbox360BuildId(xex)).toBe(FAKE_BUILD_ID);
        expect(XBOX360_BUILD_ID.test(FAKE_BUILD_ID)).toBe(true);
        expect(xex.imageBase).toBe(FAKE_IMAGE_BASE);
    });
});
