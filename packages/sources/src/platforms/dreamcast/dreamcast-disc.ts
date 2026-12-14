/*
 * A Dreamcast GD-ROM as a `.gdi` names it, and its IP.BIN. The `.gdi` is a text table of the
 * disc's tracks (number, first sector, type, sector size, file); the high-density area starts at
 * sector 45000, and its first sector is IP.BIN: the hardware id ("SEGA SEGAKATANA"), the product
 * number and version, the disc's number, the boot file. The console's boot ROM loads IP.BIN to
 * 0x8C008000, so the same bytes are how the running game is recognised in RAM.
 */

/** Where the high-density area starts: the sector IP.BIN is in. */
export const HIGH_DENSITY_LBA = 45000;
/** How much of IP.BIN identifying a disc reads (its metadata, before the title's text ends). */
export const IP_BIN_META_BYTES = 0x100;
/** A raw (2352-byte) sector, as a `.gdi`'s data tracks usually hold them. */
export const RAW_SECTOR_BYTES = 2352;
/** A cooked (2048-byte) sector: only the user data. */
export const COOKED_SECTOR_BYTES = 2048;

const DATA_TRACK_TYPE = 4;
const SECTOR_SIZES: readonly number[] = [RAW_SECTOR_BYTES, COOKED_SECTOR_BYTES];
/* a raw sector's sync pattern, then its address and mode byte; Mode 1 data follows at 16, Mode 2
 * Form 1's after an 8-byte subheader */
const SYNC = Uint8Array.of(0x00, ...Array<number>(10).fill(0xff), 0x00);
const MODE_BYTE_OFFSET = 15;
const MODE1_DATA_OFFSET = 16;
const MODE2_DATA_OFFSET = 24;

const HARDWARE_ID = 'SEGA SEGAKATANA';
const DEVICE_INFO_OFFSET = 0x20;
const PRODUCT_OFFSET = 0x40;
const PRODUCT_BYTES = 10;
const VERSION_OFFSET = 0x4a;
const VERSION_BYTES = 6;
/* what SEGA's product numbers (T-00001, MK-00001) and versions (V1.002) are made of */
const PRODUCT = /^[A-Z0-9][A-Z0-9-]{0,9}$/;
const VERSION = /^V\d\.\d{3}$/;
/* "GD-ROM1/1": this disc's number and how many the game has */
const DISC_OF = /GD-ROM(\d{1,2})\/(\d{1,2})/;

/** One track a `.gdi` lists. */
export interface GdiTrack {
    number: number;
    /** its first sector on the disc */
    lba: number;
    /** a data track (4), not audio (0) */
    data: boolean;
    sectorBytes: number;
    /** its file, as the `.gdi` names it (relative to the `.gdi`'s folder) */
    file: string;
}

/* `3 45000 4 2352 track03.bin 0`, or a file name in quotes when it has spaces */
const TRACK_LINE = /^(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(?:"([^"]+)"|(\S+))\s+(\d+)$/;

/**
 * The tracks a `.gdi`'s text lists; null when the text isn't a `.gdi` (its first line isn't a
 * track count), so another console's image named `.gdi` is no game. Throws when it starts as one
 * and then can't be read: a Dreamcast disc that can't be named is said.
 */
export function parseGdi(text: string): GdiTrack[] | null {
    const lines = text.split(/\r?\n/).map(l => l.trim());
    const count = /^\d{1,3}$/.test(lines[0] ?? '') ? Number(lines[0]) : null;
    if (count === null) return null;
    const tracks = lines
        .slice(1)
        .filter(l => l !== '')
        .map(line => {
            const m = TRACK_LINE.exec(line);
            if (!m) throw new Error(`a .gdi line that isn't a track (${JSON.stringify(line)})`);
            const sectorBytes = Number(m[4]);
            if (!SECTOR_SIZES.includes(sectorBytes)) {
                throw new Error(`a .gdi track with ${sectorBytes}-byte sectors`);
            }
            return {
                number: Number(m[1]),
                lba: Number(m[2]),
                data: Number(m[3]) === DATA_TRACK_TYPE,
                sectorBytes,
                file: m[5] ?? m[6] ?? '',
            };
        });
    if (tracks.length !== count) {
        throw new Error(`a .gdi that says ${count} tracks and lists ${tracks.length}`);
    }
    return tracks;
}

/** The data tracks of the high-density area, in order: the first holds IP.BIN, and together they
 * hold the game's files (a game may put its boot file in the last, past audio tracks). */
export function highDensityDataTracks(tracks: readonly GdiTrack[]): GdiTrack[] {
    const area = tracks
        .filter(t => t.data && t.lba >= HIGH_DENSITY_LBA)
        .sort((a, b) => a.number - b.number);
    if (area[0]?.lba !== HIGH_DENSITY_LBA) {
        /* a CD-ROM's tracks (a MIL-CD game, a homebrew disc) all start below the high-density
         * area: its IP.BIN is elsewhere, and only GD-ROM images are read */
        if (tracks.every(t => t.lba < HIGH_DENSITY_LBA)) {
            throw new Error(
                `a .gdi laid out as a CD, with no data track at sector ${HIGH_DENSITY_LBA}: only GD-ROM images are read`,
            );
        }
        throw new Error(`a .gdi with no data track at sector ${HIGH_DENSITY_LBA} (no IP.BIN)`);
    }
    return area;
}

/** The user data of a track's first sector, raw (Mode 1 or Mode 2 Form 1) or cooked; null when
 * the file is shorter than its sector. */
export function firstSectorData(head: Uint8Array, sectorBytes: number): Uint8Array | null {
    if (head.length < sectorBytes) return null;
    if (sectorBytes === COOKED_SECTOR_BYTES) return head.subarray(0, COOKED_SECTOR_BYTES);
    if (!SYNC.every((b, i) => head[i] === b)) {
        throw new Error('a raw data track whose first sector has no sync pattern');
    }
    const mode = head[MODE_BYTE_OFFSET];
    if (mode !== 1 && mode !== 2) {
        throw new Error(`a raw data track whose first sector is in mode ${String(mode)}`);
    }
    const at = mode === 2 ? MODE2_DATA_OFFSET : MODE1_DATA_OFFSET;
    return head.subarray(at, at + COOKED_SECTOR_BYTES);
}

/** What IP.BIN says about a disc. */
export interface DreamcastDisc {
    /** `T-00001` */
    product: string;
    /** `V1.002` */
    version: string;
    /** 1 for the first (or only) disc */
    discNumber: number;
    /** IP.BIN's metadata, as RAM holds it at 0x8C008000 once the game booted */
    ipBin: Uint8Array;
}

/** A Dreamcast build id: the product number and version (`T-00001.V1.002`), and the disc after a
 * game's first (`T-00001.V1.002.d2`): each disc is its own image, pinned by its own sha1. */
export const DREAMCAST_BUILD_ID = /^[A-Z0-9][A-Z0-9-]{0,9}\.V\d\.\d{3}(?:\.d\d{1,2})?$/;

export function dreamcastBuildId(disc: Pick<DreamcastDisc, 'product' | 'version' | 'discNumber'>) {
    const id = `${disc.product}.${disc.version}`;
    return disc.discNumber === 1 ? id : `${id}.d${disc.discNumber}`;
}

const text = (bytes: Uint8Array, at: number, length: number) =>
    String.fromCharCode(...bytes.subarray(at, at + length));

/**
 * The disc IP.BIN describes; null when the sector isn't a Dreamcast IP.BIN (no hardware id).
 * Throws when it has the hardware id but no product number or version: a Dreamcast disc that
 * can't be named is said, not taken for no game.
 */
export function readIpBin(sector: Uint8Array): DreamcastDisc | null {
    if (sector.length < IP_BIN_META_BYTES || text(sector, 0, HARDWARE_ID.length) !== HARDWARE_ID) {
        return null;
    }
    /* padded with spaces, or NULs by some mastering tools */
    const product = text(sector, PRODUCT_OFFSET, PRODUCT_BYTES).replace(/[ \0]+$/, '');
    const version = text(sector, VERSION_OFFSET, VERSION_BYTES);
    if (!PRODUCT.test(product) || !VERSION.test(version)) {
        throw new Error(
            `a Dreamcast IP.BIN whose product number or version isn't one (${JSON.stringify(product)}, ${JSON.stringify(version)})`,
        );
    }
    const of = DISC_OF.exec(text(sector, DEVICE_INFO_OFFSET, 16));
    const discNumber = of ? Number(of[1]) : 1;
    return { product, version, discNumber, ipBin: sector.slice(0, IP_BIN_META_BYTES) };
}
