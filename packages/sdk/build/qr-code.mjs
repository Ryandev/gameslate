/*
 * A small QR encoder for the one thing the toolkit draws: a repository's address (PLUGINS-105).
 * Byte mode, error correction level M, versions 1 to 10 (213 bytes: more than any GitHub address
 * holds). No network and no dependency: the web app's `qrcode` package is not the sdk's to ask for.
 * The tests decode what it draws, checking the error correction too.
 */

const MAX_VERSION = 10;
/* per version, level M: data codewords, error codewords per block, [blocks, data per block] groups */
const LEVEL_M = [
    undefined,
    { data: 16, ec: 10, groups: [[1, 16]] },
    { data: 28, ec: 16, groups: [[1, 28]] },
    { data: 44, ec: 26, groups: [[1, 44]] },
    { data: 64, ec: 18, groups: [[2, 32]] },
    { data: 86, ec: 24, groups: [[2, 43]] },
    { data: 108, ec: 16, groups: [[4, 27]] },
    { data: 124, ec: 18, groups: [[4, 31]] },
    {
        data: 154,
        ec: 22,
        groups: [
            [2, 38],
            [2, 39],
        ],
    },
    {
        data: 182,
        ec: 22,
        groups: [
            [3, 36],
            [2, 37],
        ],
    },
    {
        data: 216,
        ec: 26,
        groups: [
            [4, 43],
            [1, 44],
        ],
    },
];
const ALIGNMENT = [
    undefined,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
];
const PAD_BYTES = [0xec, 0x11];
/* level M's two bits, the mask's three, then the format's BCH code, xor this so it is never all 0 */
const FORMAT_LEVEL_M = 0b00;
const FORMAT_XOR = 0x5412;
const FORMAT_POLY = 0x537;
const VERSION_POLY = 0x1f25;
const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    r => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/* GF(256) with the QR polynomial 0x11d */
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
    let x = 1;
    for (let i = 0; i < 255; i++) {
        EXP[i] = x;
        LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

/** The `count` error codewords of `data`. */
function reedSolomon(data, count) {
    let generator = [1];
    for (let i = 0; i < count; i++) {
        const next = new Array(generator.length + 1).fill(0);
        generator.forEach((g, j) => {
            next[j] ^= g;
            next[j + 1] ^= mul(g, EXP[i]);
        });
        generator = next;
    }
    const rest = new Array(count).fill(0);
    for (const byte of data) {
        const factor = byte ^ rest.shift();
        rest.push(0);
        generator.slice(1).forEach((g, j) => {
            rest[j] ^= mul(g, factor);
        });
    }
    return rest;
}

/** The data codewords of `bytes` in byte mode, padded to the version's size. */
function dataCodewords(bytes, version) {
    const bits = [];
    const put = (value, length) => {
        for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
    };
    put(0b0100, 4);
    put(bytes.length, version < 10 ? 8 : 16);
    for (const byte of bytes) put(byte, 8);
    const capacityBits = LEVEL_M[version].data * 8;
    put(0, Math.min(4, capacityBits - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    const words = [];
    for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let i = 0; words.length < LEVEL_M[version].data; i++) words.push(PAD_BYTES[i % 2]);
    return words;
}

/** The data and error codewords of every block, interleaved in the order they are placed. */
function interleaved(words, version) {
    const { ec, groups } = LEVEL_M[version];
    const blocks = [];
    let at = 0;
    for (const [count, size] of groups) {
        for (let i = 0; i < count; i++) {
            const data = words.slice(at, at + size);
            at += size;
            blocks.push({ data, ec: reedSolomon(data, ec) });
        }
    }
    const out = [];
    const longest = Math.max(...blocks.map(b => b.data.length));
    for (let i = 0; i < longest; i++)
        for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
    for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b.ec[i]);
    return out;
}

/** `value` followed by the remainder of its division by `poly` in GF(2), `bits` bits long. */
function bch(value, poly, bits) {
    const top = n => 31 - Math.clz32(n);
    let rest = value << bits;
    while (rest !== 0 && top(rest) >= top(poly)) rest ^= poly << (top(rest) - top(poly));
    return (value << bits) | rest;
}

/** A grid of `size` rows: `dark` holds the modules, `fixed` the ones that are not data. */
function blankGrid(size) {
    const make = () => Array.from({ length: size }, () => new Array(size).fill(false));
    return { dark: make(), fixed: make() };
}

/* the three finders with their light borders */
function drawFinders(set, size) {
    for (const [r0, c0] of [
        [0, 0],
        [0, size - 7],
        [size - 7, 0],
    ]) {
        for (let dr = -1; dr <= 7; dr++)
            for (let dc = -1; dc <= 7; dc++) {
                const ring = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
                const inside = dr >= 0 && dc >= 0 && dr < 7 && dc < 7;
                set(r0 + dr, c0 + dc, inside && ring !== 2);
            }
    }
}

/* the small squares, but not where a finder is */
function drawAlignment(set, version) {
    const centres = ALIGNMENT[version];
    const last = centres.at(-1);
    for (const r of centres)
        for (const c of centres) {
            if ((r === 6 && (c === 6 || c === last)) || (c === 6 && r === last)) continue;
            for (let dr = -2; dr <= 2; dr++)
                for (let dc = -2; dc <= 2; dc++)
                    set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
}

/* the version's 18 bits, in two blocks (7 and up) */
function drawVersion(set, version, size) {
    const info = bch(version, VERSION_POLY, 12);
    for (let i = 0; i < 18; i++) {
        const dark = ((info >> i) & 1) === 1;
        const a = Math.floor(i / 3);
        const b = (i % 3) + size - 11;
        set(a, b, dark);
        set(b, a, dark);
    }
}

function drawFunctionPatterns(grid, version) {
    const size = grid.dark.length;
    const set = (r, c, dark) => {
        if (r < 0 || c < 0 || r >= size || c >= size) return;
        grid.dark[r][c] = dark;
        grid.fixed[r][c] = true;
    };
    for (let i = 0; i < size; i++) {
        set(6, i, i % 2 === 0);
        set(i, 6, i % 2 === 0);
    }
    drawFinders(set, size);
    drawAlignment(set, version);
    /* the format's two copies are written later; a reserved module never overwrites the timing pattern it crosses */
    const reserve = (r, c) => {
        if (!grid.fixed[r][c]) set(r, c, false);
    };
    for (let i = 0; i < 9; i++) {
        reserve(8, i);
        reserve(i, 8);
    }
    for (let i = 0; i < 8; i++) {
        reserve(8, size - 1 - i);
        reserve(size - 1 - i, 8);
    }
    set(size - 8, 8, true);
    if (version >= 7) drawVersion(set, version, size);
}

/* data goes in two-column strips from the right, upward then downward, skipping column 6 */
function placeData(grid, codewords) {
    const size = grid.dark.length;
    let bit = 0;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let step = 0; step < size; step++) {
            const r = upward ? size - 1 - step : step;
            for (const c of [right, right - 1]) {
                if (grid.fixed[r][c]) continue;
                const word = codewords[bit >> 3];
                /* the version's remainder bits (past the last codeword) stay light */
                grid.dark[r][c] = word !== undefined && ((word >> (7 - (bit & 7))) & 1) === 1;
                bit++;
            }
        }
        upward = !upward;
    }
}

/* where bit i of the first copy of the format information sits, around the top-left finder */
function firstFormatCopy(i) {
    if (i < 6) return [i, 8];
    if (i < 8) return [i + 1, 8];
    if (i === 8) return [8, 7];
    return [8, 14 - i];
}

function writeFormat(dark, mask) {
    const size = dark.length;
    const info = bch((FORMAT_LEVEL_M << 3) | mask, FORMAT_POLY, 10) ^ FORMAT_XOR;
    const bit = i => ((info >> i) & 1) === 1;
    for (let i = 0; i < 15; i++) {
        /* first copy: around the top-left finder; second: split between the other two */
        const [r1, c1] = firstFormatCopy(i);
        dark[r1][c1] = bit(i);
        const [r2, c2] = i < 8 ? [8, size - 1 - i] : [size - 15 + i, 8];
        dark[r2][c2] = bit(i);
    }
}

/* the standard's four penalties: runs, 2x2 blocks, finder-like rows, and the dark share */
function penalty(dark) {
    const size = dark.length;
    let score = 0;
    const lines = [];
    for (let i = 0; i < size; i++) {
        lines.push(dark[i]);
        lines.push(dark.map(row => row[i]));
    }
    for (const line of lines) {
        let run = 1;
        for (let i = 1; i <= size; i++) {
            if (i < size && line[i] === line[i - 1]) run++;
            else {
                if (run >= 5) score += 3 + run - 5;
                run = 1;
            }
        }
        const text = line.map(d => (d ? '1' : '0')).join('');
        for (const pattern of ['10111010000', '00001011101']) {
            for (let at = text.indexOf(pattern); at !== -1; at = text.indexOf(pattern, at + 1))
                score += 40;
        }
    }
    for (let r = 0; r + 1 < size; r++)
        for (let c = 0; c + 1 < size; c++) {
            const v = dark[r][c];
            if (v === dark[r][c + 1] && v === dark[r + 1][c] && v === dark[r + 1][c + 1])
                score += 3;
        }
    const total = size * size;
    const darkCount = dark.flat().filter(Boolean).length;
    score += 10 * Math.floor(Math.abs((darkCount * 20) / total - 10));
    return score;
}

/**
 * The modules of the QR code for `text` (UTF-8, error correction M): rows of booleans, true for
 * dark, without the quiet zone.
 * @param {string} text
 * @returns {boolean[][]}
 */
export function qrMatrix(text) {
    const bytes = [...Buffer.from(text, 'utf8')];
    let version = 1;
    const overhead = v => 1 + (v < 10 ? 1 : 2);
    while (version <= MAX_VERSION && bytes.length + overhead(version) > LEVEL_M[version].data)
        version++;
    if (version > MAX_VERSION)
        throw new Error(
            `${bytes.length} bytes are more than this encoder draws (version ${MAX_VERSION})`,
        );
    const size = 17 + 4 * version;
    const words = interleaved(dataCodewords(bytes, version), version);
    let best;
    for (let mask = 0; mask < MASKS.length; mask++) {
        const grid = blankGrid(size);
        drawFunctionPatterns(grid, version);
        placeData(grid, words);
        for (let r = 0; r < size; r++)
            for (let c = 0; c < size; c++)
                if (!grid.fixed[r][c] && MASKS[mask](r, c)) grid.dark[r][c] = !grid.dark[r][c];
        writeFormat(grid.dark, mask);
        const score = penalty(grid.dark);
        if (!best || score < best.score) best = { score, dark: grid.dark };
    }
    return best.dark;
}

const QUIET_ZONE = 4;
const DARK = '#000000';
const LIGHT = '#ffffff';

/**
 * An SVG of the code with its quiet zone: one path of dark runs, crisp edges, no script, no
 * external reference, and always the same bytes for the same text.
 * @param {boolean[][]} matrix
 * @param {string} label what a screen reader says
 * @returns {string}
 */
export function qrSvg(matrix, label) {
    const size = matrix.length + 2 * QUIET_ZONE;
    const runs = [];
    matrix.forEach((row, r) => {
        for (let c = 0; c < row.length; c++) {
            if (!row[c]) continue;
            let end = c;
            while (row[end + 1]) end++;
            runs.push(`M${c + QUIET_ZONE} ${r + QUIET_ZONE}h${end - c + 1}v1h-${end - c + 1}z`);
            c = end;
        }
    });
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * 6}" height="${size * 6}" shape-rendering="crispEdges" role="img">`,
        `<title>${label}</title>`,
        `<rect width="${size}" height="${size}" fill="${LIGHT}"/>`,
        `<path d="${runs.join('')}" fill="${DARK}"/>`,
        '</svg>',
        '',
    ].join('\n');
}
