/*
 * Yaz0, Nintendo's compression for the GameCube's archives and the Zelda cartridges' files: a
 * 16-byte header ("Yaz0", the decompressed size), then groups of a flag byte and eight chunks,
 * each a literal byte (flag bit 1) or a back-reference (bit 0): two bytes NR RR (distance R+1,
 * length N+2), or when N is 0, a third byte giving length +0x12.
 *
 * This project's own MIT code, moved here from gameslate-shipofharkinian and gameslate-gamecube,
 * which each carried a copy.
 */

const MAGIC = 'Yaz0';
const HEADER_BYTES = 16;
/* the longest back-reference: N = 0, then a third byte of 0xff, + 0x12 */
const MAX_RUN = 0x111;

/** The decompressed size a Yaz0 block's header gives, once the header is checked. */
function readSize(src: Uint8Array): number {
    /* spread-ok: four bytes */
    const magic = String.fromCharCode(...src.subarray(0, MAGIC.length));
    if (magic !== MAGIC) throw new Error(`not a Yaz0 block (starts "${magic}")`);
    if (src.length < HEADER_BYTES)
        throw new Error(`a Yaz0 block shorter than its ${HEADER_BYTES}-byte header`);
    const size = new DataView(src.buffer, src.byteOffset, src.byteLength).getUint32(MAGIC.length);
    /* no chunk yields more per byte than a 3-byte back-reference's 0x111: a size past that is a
     * broken header, refused before it's allocated */
    const most = Math.ceil((src.length - HEADER_BYTES) / 3) * MAX_RUN;
    if (size > most) throw new Error(`a Yaz0 block of ${src.length} bytes says it holds ${size}`);
    return size;
}

/** The decompressed bytes of a Yaz0 block; throws on a block that isn't one or runs short. */
export function yaz0Decode(src: Uint8Array): Uint8Array {
    const size = readSize(src);
    const out = new Uint8Array(size);
    let s = HEADER_BYTES;
    let d = 0;
    /* the next source byte; a block that runs out before its size is broken, not short */
    const next = (): number => {
        const b = src[s++];
        if (b === undefined) throw new Error(`Yaz0 block ends at ${d} of ${size} bytes`);
        return b;
    };
    while (d < size) {
        const flags = next();
        for (let bit = 7; bit >= 0 && d < size; bit--) {
            if (flags & (1 << bit)) {
                out[d++] = next();
                continue;
            }
            const b1 = next();
            const b2 = next();
            const distance = (((b1 & 0x0f) << 8) | b2) + 1;
            const n = b1 >> 4;
            const length = n === 0 ? next() + 0x12 : n + 2;
            if (distance > d) throw new Error(`Yaz0 reference before the start at ${d}`);
            const end = Math.min(d + length, size);
            /* byte by byte: a reference may overlap what it is writing */
            for (; d < end; d++) out[d] = out[d - distance] ?? 0;
        }
    }
    return out;
}
