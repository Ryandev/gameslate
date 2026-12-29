import { fileSha1, type Sha1Transform } from '../common/file-sha1.js';

/*
 * A Super Nintendo cartridge file (.sfc, .smc). The console's own header sits at 0xFFC0 of bank 0:
 * 0x7FC0 into a LoROM cartridge's file, 0xFFC0 into a HiROM one's, and 512 bytes further on in a
 * dump whose copier wrote a header of its own first. It is known by its checksum beside that
 * checksum's complement, and by the map mode saying the layout it was found at.
 */

/** The copier's own header, which some dumps start with: not part of the cartridge. */
const COPIER_HEADER_BYTES = 512;
const ROM_BLOCK_BYTES = 1024;

/** The bytes at bank 0's 0xFFC0: the header, then the interrupt vectors. */
export const SNES_HEADER_BYTES = 64;
/** Where the console sees them. */
export const SNES_HEADER_ADDRESS = 0xffc0;

/* offsets into the header */
const TITLE_BYTES = 21;
const MAP_MODE = 0x15;
const CHIPS = 0x16;
const VERSION = 0x1b;
const COMPLEMENT = 0x1c;
const CHECKSUM = 0x1e;

/* the map mode's low four bits, by where the header is in the file */
const LAYOUTS = [
    { headerAt: 0x7fc0, modes: [0, 2, 3] },
    { headerAt: 0xffc0, modes: [1, 0xa] },
] as const;

/* the chips byte's high four bits, when its low four say there is a processor in the cartridge */
const COPROCESSORS = new Map([
    [1, 'Super FX'],
    [3, 'SA-1'],
]);
const FIRST_COPROCESSOR = 3;
/** What stands in for a title that has no letter or digit: many cartridges can share it. */
export const UNTITLED = 'UNTITLED';

/** How much of a file's start holds every place the header can be. */
export const SNES_HEAD_BYTES = COPIER_HEADER_BYTES + SNES_HEADER_ADDRESS + SNES_HEADER_BYTES;

/** A cartridge's facts, from its header. */
export interface SnesRom {
    /** the header's title, letters and digits only, dashes between: "THE-LEGEND-OF-ZELDA" */
    readonly title: string;
    readonly checksum: number;
    readonly version: number;
    /** a second processor that maps memory its own way, or null */
    readonly coprocessor: string | null;
    /** the 64 bytes the console sees at 00:FFC0 */
    readonly header: Uint8Array;
}

function headerAt(head: Uint8Array, at: number, modes: readonly number[]): SnesRom | null {
    const header = head.slice(at, at + SNES_HEADER_BYTES);
    if (header.length < SNES_HEADER_BYTES) return null;
    const v = new DataView(header.buffer);
    const checksum = v.getUint16(CHECKSUM, true);
    if ((checksum ^ v.getUint16(COMPLEMENT, true)) !== 0xffff) return null;
    if (!modes.includes(v.getUint8(MAP_MODE) & 0xf)) return null;
    const title = String.fromCharCode(...header.subarray(0, TITLE_BYTES))
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    const chips = v.getUint8(CHIPS);
    return {
        title: title || UNTITLED,
        checksum,
        version: v.getUint8(VERSION),
        coprocessor:
            (chips & 0xf) >= FIRST_COPROCESSOR ? (COPROCESSORS.get(chips >> 4) ?? null) : null,
        header,
    };
}

/** The cartridge whose file starts with `head` (SNES_HEAD_BYTES of it), or null when it's none. */
export function readSnesRom(head: Uint8Array): SnesRom | null {
    for (const { headerAt: at, modes } of LAYOUTS) {
        for (const copier of [0, COPIER_HEADER_BYTES]) {
            const rom = headerAt(head, at + copier, modes);
            if (rom) return rom;
        }
    }
    return null;
}

/** "SNES-THE-LEGEND-OF-ZELDA.AF0D.v0": the title, the header's checksum and its version byte. */
export const snesBuildId = (rom: SnesRom): string =>
    `${snesGameId(rom)}.${rom.checksum.toString(16).toUpperCase().padStart(4, '0')}.v${rom.version}`;

/** The build id's part every revision of a game shares. */
export const snesGameId = (rom: SnesRom): string => `SNES-${rom.title}`;

export const SNES_BUILD_ID = /^SNES-[A-Za-z0-9-]+\.[0-9A-F]{4}\.v\d{1,3}$/;

/* Leaves out a copier's header. Only the whole length says whether there is one (a cartridge is a
 * whole number of kilobytes), so the file's size is given. */
function withoutCopierHeader(fileBytes: number): Sha1Transform {
    let skip = fileBytes % ROM_BLOCK_BYTES === COPIER_HEADER_BYTES ? COPIER_HEADER_BYTES : 0;
    return {
        chunk(bytes) {
            const from = Math.min(skip, bytes.length);
            skip -= from;
            return bytes.subarray(from);
        },
        end: () => {},
    };
}

/** The sha1 of the cartridge in a file of `fileBytes`, a copier's header left out: No-Intro's. */
export const snesRomSha1 = (
    filePath: string,
    fileBytes: number,
    chunkBytes?: number,
): Promise<string> => fileSha1(filePath, withoutCopierHeader(fileBytes), chunkBytes);
