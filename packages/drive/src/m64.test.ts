import { describe, expect, it } from 'vitest';
import { checkM64Rom, parseM64 } from './m64.js';

/* F-Zero X (U)'s header CRC1 and country, as Lord Tom's 2467M records them */
const CRC = Buffer.from('b30ed978', 'hex');
const COUNTRY_E = 0x45;

/** A `.m64` as mupen64-rr writes one: 0x400 bytes of header, then 4 bytes a sample. */
function m64(
    samples: ReadonlyArray<readonly [number, number, number]>,
    o: {
        count?: number;
        start?: number;
        controllers?: number;
        version?: number;
        extra?: number;
        revision?: number;
    } = {},
): Buffer {
    const buf = Buffer.alloc(0x400 + (samples.length + (o.extra ?? 0)) * 4);
    buf.write('M64\x1a', 0, 'latin1');
    buf.writeUInt32LE(o.version ?? 3, 0x4);
    buf.writeUInt32LE(1773, 0xc);
    buf.writeUInt32LE(27, 0x10);
    buf.writeUInt32LE(o.count ?? samples.length, 0x18);
    buf.writeUInt16LE(o.start ?? 2, 0x1c);
    buf.writeUInt32LE(o.controllers ?? 0x1, 0x20);
    buf.write('F-ZERO X', 0xc4, 'latin1');
    CRC.copy(buf, 0xe4);
    buf.writeUInt16LE(COUNTRY_E | ((o.revision ?? 0) << 8), 0xe8);
    buf.write('Lord Tom', 0x222);
    buf.write('Death Race', 0x300);
    samples.forEach(([bits, x, y], i) => {
        buf.writeUInt16LE(bits, 0x400 + i * 4);
        buf.writeInt8(x, 0x400 + i * 4 + 2);
        buf.writeInt8(y, 0x400 + i * 4 + 3);
    });
    return buf;
}

describe('mupen64 movies', () => {
    it("reads the header and each sample's buttons and stick", () => {
        const movie = parseM64(
            m64([
                [0x0000, 0, 0],
                [0x0090, -128, 127] /* A + Start */,
                [0x2c21, 5, -3] /* L + C Down + C Up + Z + DPad R */,
            ]),
        );
        expect(movie).toMatchObject({
            viCount: 1773,
            rerecords: 27,
            romName: 'F-ZERO X',
            country: COUNTRY_E,
            author: 'Lord Tom',
            description: 'Death Race',
        });
        expect(movie.romCrc).toEqual(CRC);
        expect(movie.samples).toEqual([
            { x: 0, y: 0, buttons: new Set() },
            { x: -128, y: 127, buttons: new Set(['Start', 'A']) },
            { x: 5, y: -3, buttons: new Set(['DPad R', 'Z', 'C Down', 'C Up', 'L']) },
        ]);
    });

    it('reads only the samples the header counts: mupen64-rr leaves rerecorded input after them', () => {
        expect(parseM64(m64([[0x0080, 0, 0]], { extra: 5 })).samples).toHaveLength(1);
    });

    it("reads 0xC000 as the movie's reset", () => {
        expect(parseM64(m64([[0xc000, 0, 0]])).samples).toEqual(['reset']);
    });

    it.each([
        ['no signature', Buffer.alloc(0x400), /no M64 signature/],
        ['no samples', m64([]), /holds no samples/],
        ['another version', m64([], { version: 1 }), /m64 version 1/],
        ['a savestate start', m64([], { start: 1 }), /starts from a savestate/],
        ['an EEPROM start', m64([], { start: 4 }), /start type 4/],
        ['a second controller', m64([], { controllers: 0x3 }), /controllers 0b0011/],
        ['a memory pak', m64([], { controllers: 0x11 }), /has a pak/],
        ['a rumble pak', m64([], { controllers: 0x101 }), /has a pak/],
        ['samples the file lacks', m64([[0, 0, 0]], { count: 2 }), /counts 2 samples/],
        ['a reserved bit alone', m64([[0x4000, 0, 0]]), /sample 0 \(0x4000\) sets reserved bits/],
        ['a reset with buttons', m64([[0xc080, 0, 0]]), /sample 0 \(0xc080\)/],
    ])('refuses %s', (_, file, message) => {
        expect(() => parseM64(file)).toThrow(message);
    });
});

describe("a mupen64 movie's ROM", () => {
    /* a ROM header: big-endian magic, CRC1 at 0x10, country at 0x3E */
    function rom(crc: Buffer, country: number): Buffer {
        const z64 = Buffer.alloc(0x40);
        z64.writeUInt32BE(0x80371240, 0);
        crc.copy(z64, 0x10);
        z64[0x3e] = country;
        return z64;
    }
    const byteSwapped = (b: Buffer) => Buffer.from(b).swap16();
    const wordSwapped = (b: Buffer) => Buffer.from(b).swap32();
    const movie = parseM64(m64([[0, 0, 0]]));

    it('matches by CRC1 and country, in any byte order', () => {
        expect(() => checkM64Rom(movie, rom(CRC, COUNTRY_E))).not.toThrow();
        expect(() => checkM64Rom(movie, byteSwapped(rom(CRC, COUNTRY_E)))).not.toThrow();
        expect(() => checkM64Rom(movie, wordSwapped(rom(CRC, COUNTRY_E)))).not.toThrow();
    });

    it("reads the country alone from the header's u16, whose high byte is the ROM's revision", () => {
        const rev1 = parseM64(m64([[0, 0, 0]], { revision: 1 }));
        expect(rev1.country).toBe(COUNTRY_E);
        expect(() => checkM64Rom(rev1, rom(CRC, COUNTRY_E))).not.toThrow();
    });

    it.each([
        [
            'another CRC',
            rom(Buffer.from('916b8b5b', 'hex'), COUNTRY_E),
            /this ROM is CRC 916b8b5b country E/,
        ],
        ['another country', rom(CRC, 0x4a), /country J/],
    ])('refuses %s', (_, file, message) => {
        expect(() => checkM64Rom(movie, file)).toThrow(message);
    });

    it("refuses a file that isn't an N64 ROM", () => {
        expect(() => checkM64Rom(movie, Buffer.from('not a rom'))).toThrow(/isn't an N64 ROM/);
    });
});
