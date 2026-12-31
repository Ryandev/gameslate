/*
 * The two codes a raw PlayStation sector (2352 bytes, CD-ROM XA mode 2) carries about itself, as
 * ECMA-130 gives them: a checksum over its data, and, in a form 1 sector, repair codes. Form 1
 * holds files; form 2, video and sound, has no repair codes and may leave its checksum empty.
 */

const SYNC = [0, ...Array.from({ length: 10 }, () => 0xff), 0];
const HEADER_AT = 12;
const HEADER_BYTES = 4;
const MODE_AT = 15;
const SUBMODE_AT = 18;
const FORM2_FLAG = 0x20;
/* the checksum covers the sector from its subheader on */
const SUMMED_FROM = 16;
const FORM1_SUM_AT = 2072;
const FORM2_SUM_AT = 2348;

const BYTES_PER_WORD = 2;
const P_CODES_AT = 2076;
const P_COLUMNS = 43;
const P_ROWS = 24;
const Q_CODES_AT = 2248;
const Q_DIAGONALS = 26;
const Q_STEPS = 43;
const Q_STEP_WORDS = 44;
const Q_WORDS = 1118;

/* x^32 + x^31 + x^16 + x^15 + x^4 + x^3 + x + 1, lowest bit first */
const SUM_POLYNOMIAL = 0xd8018001;
const SUM_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
    let left = byte;
    for (let bit = 0; bit < 8; bit++) left = left & 1 ? (left >>> 1) ^ SUM_POLYNOMIAL : left >>> 1;
    return left;
});

/* the repair codes' field: bytes, with x^8 + x^4 + x^3 + x^2 + 1 */
const double = (v: number): number => ((v << 1) ^ (v & 0x80 ? 0x11d : 0)) & 0xff;
const DOUBLED = Uint8Array.from({ length: 256 }, (_, v) => double(v));
/* v divided by 3, which is x + 1 there */
const THIRD = new Uint8Array(256);
for (let v = 0; v < 256; v++) THIRD[double(v) ^ v] = v;

export type SectorKind = 'form1' | 'form2' | 'other mode' | 'not data';

export function kindOfSector(sector: Buffer): SectorKind {
    if (!SYNC.every((byte, i) => sector[i] === byte)) return 'not data';
    if (sector[MODE_AT] !== 2) return 'other mode';
    return (sector.readUInt8(SUBMODE_AT) & FORM2_FLAG) !== 0 ? 'form2' : 'form1';
}

const FRAMES_PER_SECOND = 75;
const SECONDS_PER_MINUTE = 60;
/* a disc's addresses count from the two seconds before its first sector */
const ADDRESS_OF_FIRST = 150;
const asBcd = (v: number): number => Math.floor(v / 10) * 16 + (v % 10);

/* minute, second and frame of the sector `at` places into the disc */
function addressOf(at: number): number[] {
    const frames = at + ADDRESS_OF_FIRST;
    const seconds = Math.floor(frames / FRAMES_PER_SECOND);
    return [
        Math.floor(seconds / SECONDS_PER_MINUTE),
        seconds % SECONDS_PER_MINUTE,
        frames % FRAMES_PER_SECOND,
    ].map(asBcd);
}

/** Whether a data sector's own address is the one of its place, `at` sectors into the disc. */
export const isInPlace = (sector: Buffer, at: number): boolean =>
    addressOf(at).every((part, i) => sector[HEADER_AT + i] === part);

export function writeAddress(sector: Buffer, at: number): void {
    sector.set(addressOf(at), HEADER_AT);
}

/** Whether nothing but zeros follows a sector's header: codes over zeros are zero too, so they match. */
export const isBlank = (sector: Buffer): boolean =>
    sector
        .subarray(SUMMED_FROM)
        .every(
            (byte, i) =>
                byte === 0 || i === SUBMODE_AT - SUMMED_FROM || i === SUBMODE_AT + 4 - SUMMED_FROM,
        );

const sumAt = (kind: 'form1' | 'form2'): number => (kind === 'form1' ? FORM1_SUM_AT : FORM2_SUM_AT);

/** The checksum a sector's data should have. */
export function dataSum(sector: Buffer, kind: 'form1' | 'form2'): number {
    let sum = 0;
    for (let i = SUMMED_FROM; i < sumAt(kind); i++)
        sum = (sum >>> 8) ^ (SUM_TABLE[(sum ^ (sector[i] ?? 0)) & 0xff] ?? 0);
    return sum >>> 0;
}

/** The checksum the sector carries. */
export const carriedSum = (sector: Buffer, kind: 'form1' | 'form2'): number =>
    sector.readUInt32LE(sumAt(kind));

export function writeSum(sector: Buffer, kind: 'form1' | 'form2', sum: number): void {
    sector.writeUInt32LE(sum, sumAt(kind));
}

interface CodeLines {
    codesAt: number;
    lines: number;
    steps: number;
    wordAt: (line: number, step: number) => number;
}

const P_LINES: CodeLines = {
    codesAt: P_CODES_AT,
    lines: P_COLUMNS,
    steps: P_ROWS,
    wordAt: (column, row) => column + P_COLUMNS * row,
};
const Q_LINES: CodeLines = {
    codesAt: Q_CODES_AT,
    lines: Q_DIAGONALS,
    steps: Q_STEPS,
    wordAt: (diagonal, step) => (Q_STEP_WORDS * step + P_COLUMNS * diagonal) % Q_WORDS,
};
const byteOffsets = ({ lines, steps, wordAt }: CodeLines): Uint16Array =>
    Uint16Array.from(
        { length: lines * BYTES_PER_WORD * steps },
        (_, i) =>
            HEADER_AT +
            BYTES_PER_WORD * wordAt(Math.floor(i / steps / BYTES_PER_WORD), i % steps) +
            (Math.floor(i / steps) % BYTES_PER_WORD),
    );
/* P first: Q covers P's codes too */
const CODES = [P_LINES, Q_LINES].map(code => ({ ...code, offsets: byteOffsets(code) }));

/**
 * Writes a form 1 sector's repair codes anew. Each line of bytes gets two codes: with them the
 * line adds up to nothing, plain and weighted by powers of two. In mode 2 the address counts as
 * zero, so a file can be moved on the disc without new codes.
 */
export function writeRepairCodes(sector: Buffer): void {
    const header = Buffer.from(sector.subarray(HEADER_AT, HEADER_AT + HEADER_BYTES));
    sector.fill(0, HEADER_AT, HEADER_AT + HEADER_BYTES);
    for (const { codesAt, lines, steps, offsets } of CODES) {
        const codes = lines * BYTES_PER_WORD;
        for (let line = 0; line < codes; line++) {
            let plain = 0;
            let weighted = 0;
            for (let step = 0; step < steps; step++) {
                const byte = sector[offsets[line * steps + step] ?? 0] ?? 0;
                plain ^= byte;
                weighted = (DOUBLED[weighted] ?? 0) ^ byte;
            }
            const twice = DOUBLED[DOUBLED[weighted] ?? 0] ?? 0;
            const first = THIRD[twice ^ plain] ?? 0;
            sector[codesAt + line] = first;
            sector[codesAt + codes + line] = first ^ plain;
        }
    }
    header.copy(sector, HEADER_AT);
}
