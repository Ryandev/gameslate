import { describe, expect, it } from 'vitest';
import {
    COOKED_SECTOR_BYTES,
    DREAMCAST_BUILD_ID,
    dreamcastBuildId,
    firstSectorData,
    highDensityDataTracks,
    parseGdi,
    readIpBin,
    RAW_SECTOR_BYTES,
} from './dreamcast-disc.js';
import { fakeGdi, fakeIpBin, fakeRawTrack } from './testing/dreamcast-fakes.js';

const gdiText = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('parseGdi', () => {
    it('SETTINGS-59: lists the tracks, a quoted file name whole', () => {
        const tracks = parseGdi(gdiText(fakeGdi(['Track 03.bin'])));
        expect(tracks).toEqual([
            { number: 1, lba: 0, data: true, sectorBytes: 2352, file: 'track01.bin' },
            { number: 2, lba: 600, data: false, sectorBytes: 2352, file: 'track02.raw' },
            { number: 3, lba: 45000, data: true, sectorBytes: 2352, file: 'Track 03.bin' },
        ]);
    });

    it('reads Windows line ends', () => {
        const text = gdiText(fakeGdi()).replaceAll('\n', '\r\n');
        expect(parseGdi(text)?.map(t => t.file)).toEqual([
            'track01.bin',
            'track02.raw',
            'track03.bin',
        ]);
    });

    it.each([
        ['another console’s image', '\x80\x37\x12\x40TEST'],
        ['a GameCube header', 'TEST01\x00\x02'],
        ['an empty file', ''],
    ])('takes %s for no .gdi', (_, text) => {
        expect(parseGdi(text)).toBeNull();
    });

    it.each([
        ['a line that isn’t a track', '1\n1 0 4 2352\n', /isn't a track/],
        ['fewer tracks than it says', '2\n1 0 4 2352 a.bin 0\n', /says 2 tracks and lists 1/],
        ['an odd sector size', '1\n1 0 4 2336 a.bin 0\n', /2336-byte sectors/],
    ])('says a .gdi with %s, rather than take it for no game', (_, text, why) => {
        expect(() => parseGdi(text)).toThrow(why);
    });
});

describe('highDensityDataTracks', () => {
    it('SETTINGS-59: gives the data tracks from sector 45000 on, in order, past an audio track', () => {
        const tracks = parseGdi(gdiText(fakeGdi(['t3.bin', 't4.raw', 't5.bin'])))!;
        expect(highDensityDataTracks(tracks).map(t => t.file)).toEqual(['t3.bin', 't5.bin']);
    });

    it('orders them by track number, however the .gdi lists them', () => {
        const tracks = parseGdi(
            '3\n5 245000 4 2352 t5.bin 0\n3 45000 4 2352 t3.bin 0\n1 0 4 2352 t1.bin 0\n',
        )!;
        expect(highDensityDataTracks(tracks).map(t => t.file)).toEqual(['t3.bin', 't5.bin']);
    });

    it('says a .gdi with no data track at sector 45000', () => {
        const tracks = parseGdi('2\n1 0 4 2352 a.bin 0\n2 600 0 2352 b.raw 0\n')!;
        expect(() => highDensityDataTracks(tracks)).toThrow(/no data track at sector 45000/);
        const audioThere = parseGdi('2\n1 0 4 2352 a.bin 0\n2 45000 0 2352 b.raw 0\n')!;
        expect(() => highDensityDataTracks(audioThere)).toThrow(
            'a .gdi with no data track at sector 45000 (no IP.BIN)',
        );
    });

    it('says a .gdi laid out as a CD is not a GD-ROM, which is all it reads', () => {
        const tracks = parseGdi('2\n1 0 4 2352 a.bin 0\n2 600 0 2352 b.raw 0\n')!;
        expect(() => highDensityDataTracks(tracks)).toThrow(
            /a \.gdi laid out as a CD.*only GD-ROM images are read/,
        );
    });
});

describe('firstSectorData', () => {
    it.each([
        ['a raw Mode 1 sector', fakeRawTrack(), RAW_SECTOR_BYTES],
        ['a raw Mode 2 Form 1 sector', fakeRawTrack(fakeIpBin(), { mode: 2 }), RAW_SECTOR_BYTES],
        ['a cooked sector', fakeIpBinSector(), COOKED_SECTOR_BYTES],
    ])('finds IP.BIN in %s', (_, head, sectorBytes) => {
        expect(firstSectorData(head, sectorBytes)?.subarray(0, 0x100)).toEqual(fakeIpBin());
    });

    it('waits on nothing: a file shorter than its sector is no sector', () => {
        expect(firstSectorData(new Uint8Array(100), RAW_SECTOR_BYTES)).toBeNull();
    });

    it('says a raw track in a mode that holds no data (0)', () => {
        expect(() =>
            firstSectorData(fakeRawTrack(fakeIpBin(), { mode: 0 }), RAW_SECTOR_BYTES),
        ).toThrow(/in mode 0/);
    });

    it('says a raw track with no sync pattern', () => {
        expect(() =>
            firstSectorData(fakeRawTrack(fakeIpBin(), { sync: false }), RAW_SECTOR_BYTES),
        ).toThrow(/no sync pattern/);
    });
});

function fakeIpBinSector(): Uint8Array {
    const sector = new Uint8Array(COOKED_SECTOR_BYTES);
    sector.set(fakeIpBin());
    return sector;
}

describe('readIpBin', () => {
    it('SETTINGS-59: reads the product number, version and disc number', () => {
        const disc = readIpBin(fakeIpBinSector());
        expect(disc).toMatchObject({ product: 'T-00001', version: 'V1.002', discNumber: 1 });
        expect(disc?.ipBin).toEqual(fakeIpBin());
        expect(dreamcastBuildId(disc!)).toBe('T-00001.V1.002');
    });

    it('reads a product number padded with NULs as one padded with spaces', () => {
        const sector = fakeIpBin({ product: 'T-00001' });
        sector.fill(0, 0x40 + 'T-00001'.length, 0x4a);
        expect(readIpBin(sector)?.product).toBe('T-00001');
    });

    it('SETTINGS-59: gives a later disc of a game its own build id', () => {
        const disc = readIpBin(fakeIpBin({ device: '1234 GD-ROM2/2' }));
        expect(disc?.discNumber).toBe(2);
        const id = dreamcastBuildId(disc!);
        expect(id).toBe('T-00001.V1.002.d2');
        expect(DREAMCAST_BUILD_ID.test(id)).toBe(true);
    });

    it.each([
        ['another hardware id', fakeIpBin({ hardware: 'SEGA SEGASATURN' })],
        ['a sector cut short', fakeIpBin().subarray(0, 0xff)],
        ['zeros', new Uint8Array(0x800)],
    ])('is no Dreamcast IP.BIN: %s', (_, sector) => {
        expect(readIpBin(sector)).toBeNull();
    });

    it.each([
        ['a product number with a lower-case letter', { product: 'mk-51000' }],
        ['a version that isn’t V<n>.<nnn>', { version: 'V1.0 5' }],
    ])('says an IP.BIN with %s, rather than take it for no game', (_, options) => {
        expect(() => readIpBin(fakeIpBin(options))).toThrow(/product number or version isn't one/);
    });

    it("doesn't take other consoles' build ids for its own", () => {
        for (const id of ['CZLE.2', 'SLUS-01040.130240e8', 'GZLE01.00', 'BLES00932.01.00'])
            expect(DREAMCAST_BUILD_ID.test(id)).toBe(false);
    });
});
