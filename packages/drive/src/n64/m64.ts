import { toBigEndianRom } from '@gameslate/sources/consoles/n64';
import type { N64Button, N64Pad } from './bk2.js';

/*
 * mupen64-rr movies (`.m64`, TASVideos' older N64 format): a 0x400-byte header, then one 4-byte
 * sample per controller read: buttons (u16 LE), stick X, stick Y (s8). A sample is taken each time
 * the game reads the controller, not each frame, so a game that reads every other frame has half
 * as many samples as frames (F-Zero X's 2467M: 1143 over 1773). Only the samples the header
 * counts are the movie: mupen64-rr leaves rerecorded input after them.
 */

const SIGNATURE = 0x1a34364d; /* "M64\x1A", little-endian */
const VERSION = 3;
const HEADER_BYTES = 0x400;
const SAMPLE_BYTES = 4;
const START_POWER_ON = 2;
/* low nibble: controllers present; next two nibbles: their memory and rumble paks */
const PRESENT_MASK = 0xf;
const PAK_SHIFT = 4;
const PAK_MASK = 0xff;
/*
 * A sample of exactly 0xC000 (both reserved bits, nothing else) is mupen64-rr's movie reset: it
 * reloads the ROM, keeping the EEPROM (mupen64-rr-lua's VCR.cpp, `vr_reset_rom`), so a power
 * cycle rather than the console's reset button.
 */
const RESET_SAMPLE = 0xc000;
const RESERVED_BITS = 0xc000;

/* the button each bit of a sample's u16 is (BUTTONS in mupen64's plugin API) */
export const M64_BUTTON_BITS: readonly N64Button[] = [
    'DPad R',
    'DPad L',
    'DPad D',
    'DPad U',
    'Start',
    'Z',
    'B',
    'A',
    'C Right',
    'C Left',
    'C Down',
    'C Up',
    'R',
    'L',
];

/** One controller read: the pad, or the movie's reset (a power cycle) in its place. */
export type M64Sample = N64Pad | 'reset';

export interface M64Movie {
    /** VIs the recording lasted (mupen64-rr's frame count) */
    viCount: number;
    rerecords: number;
    /** the ROM header's internal name */
    romName: string;
    /** the ROM header's CRC1 bytes (0x10-0x13), in the header's own order */
    romCrc: Buffer;
    /** the ROM header's country code (0x3E): 'E' (0x45) is North America */
    country: number;
    author: string;
    description: string;
    /** player 1's controller, one entry per read */
    samples: M64Sample[];
}

const text = (buf: Buffer, start: number, end: number) =>
    buf.toString('utf8', start, end).replace(/\0[\s\S]*$/, '');

function sampleAt(buf: Buffer, at: number, index: number): M64Sample {
    const bits = buf.readUInt16LE(at);
    if (bits === RESET_SAMPLE) return 'reset';
    if (bits & RESERVED_BITS)
        throw new Error(
            `sample ${index} (0x${bits.toString(16)}) sets reserved bits with other input`,
        );
    const buttons = new Set(M64_BUTTON_BITS.filter((_, bit) => bits & (1 << bit)));
    return { x: buf.readInt8(at + 2), y: buf.readInt8(at + 3), buttons };
}

/* only player 1's controller, with no pak: anything else would need BizHawk's sync settings to match */
function checkControllers(flags: number): void {
    const present = flags & PRESENT_MASK;
    if (present !== 1)
        throw new Error(
            `the movie uses controllers 0b${present.toString(2).padStart(4, '0')}; only player 1's alone is supported`,
        );
    const paks = (flags >> PAK_SHIFT) & PAK_MASK;
    if (paks !== 0)
        throw new Error(
            `the movie's controller has a pak (flags 0x${flags.toString(16)}); BizHawk's default has none`,
        );
}

/** A `.m64` from power-on, player 1 only. Anything else (a savestate start, more players) throws. */
export function parseM64(buf: Buffer): M64Movie {
    if (buf.length < HEADER_BYTES || buf.readUInt32LE(0) !== SIGNATURE)
        throw new Error('not a mupen64 movie (no M64 signature)');
    const version = buf.readUInt32LE(0x4);
    if (version !== VERSION) throw new Error(`m64 version ${version}; only ${VERSION} is read`);
    const start = buf.readUInt16LE(0x1c);
    if (start !== START_POWER_ON)
        throw new Error(
            `the movie starts from ${start === 1 ? 'a savestate' : `start type ${start}`}, not power-on`,
        );
    checkControllers(buf.readUInt32LE(0x20));
    const count = buf.readUInt32LE(0x18);
    if (count === 0) throw new Error('the movie holds no samples');
    if (HEADER_BYTES + count * SAMPLE_BYTES > buf.length)
        throw new Error(`the header counts ${count} samples but the file holds fewer`);
    const samples = Array.from({ length: count }, (_, i) =>
        sampleAt(buf, HEADER_BYTES + i * SAMPLE_BYTES, i),
    );
    return {
        viCount: buf.readUInt32LE(0xc),
        rerecords: buf.readUInt32LE(0x10),
        romName: text(buf, 0xc4, 0xe4).trim(),
        romCrc: Buffer.from(buf.subarray(0xe4, 0xe8)),
        /* the header copies the ROM's u16 at 0x3E, read little-endian: the country, then the
         * revision byte (0x3F), which a rev 1 ROM sets */
        country: buf.readUInt8(0xe8),
        author: text(buf, 0x222, 0x300),
        description: text(buf, 0x300, 0x400),
        samples,
    };
}

const ROM_CRC1_AT = 0x10;
const ROM_COUNTRY_AT = 0x3e;

/** Throws unless `rom` (any byte order) is the ROM the movie was made on, by CRC1 and country. */
export function checkM64Rom(movie: M64Movie, rom: Buffer): void {
    const z64 = toBigEndianRom(rom);
    if (!z64) throw new Error("the ROM isn't an N64 ROM (no known byte order)");
    const crc = Buffer.from(z64.subarray(ROM_CRC1_AT, ROM_CRC1_AT + 4));
    const country = z64[ROM_COUNTRY_AT];
    if (!crc.equals(movie.romCrc) || country !== movie.country)
        throw new Error(
            `the movie was made on ${movie.romName} CRC ${movie.romCrc.toString('hex')} country ` +
                `${String.fromCharCode(movie.country)}; this ROM is CRC ${crc.toString('hex')} ` +
                `country ${String.fromCharCode(country ?? 0)}`,
        );
}
