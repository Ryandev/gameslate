import { fieldBytes, findPattern, resolveSignature, type ParsedSignature } from '@gameslate/sdk';

/*
 * Runs a signature scan (issue #14) over a game's executable image: its mapped regions, read in
 * chunks that overlap by the pattern's length so a match across a chunk edge isn't missed. The
 * match must be unique: two would mean guessing which one the plugin meant.
 */

const CHUNK_BYTES = 16 * 1024 * 1024;
/* A scan reads at most this much (a big game's code is a few hundred MB at most). */
export const MAX_SCAN_BYTES = 512 * 1024 * 1024;

export interface ScannableImage {
    regions: Array<{ start: bigint; end: bigint }>;
    read(address: bigint, byteLength: number): Uint8Array | null;
}

/** Every match's address in the image (stops at two: one is the answer, two is an error). */
function matchesIn(image: ScannableImage, sig: ParsedSignature): bigint[] {
    const patternBytes = sig.pattern.split(' ').length;
    const total = image.regions.reduce((n, r) => n + Number(r.end - r.start), 0);
    if (total > MAX_SCAN_BYTES) throw new Error(`the image is ${total} bytes, over the scan limit`);
    const hits: bigint[] = [];
    for (const { start, end } of image.regions) {
        for (let at = start; at < end && hits.length < 2; at += BigInt(CHUNK_BYTES)) {
            const length = Number(
                end - at < BigInt(CHUNK_BYTES + patternBytes)
                    ? end - at
                    : BigInt(CHUNK_BYTES + patternBytes),
            );
            const chunk = image.read(at, length);
            if (!chunk) throw new Error(`could not read the image at 0x${at.toString(16)}`);
            for (const i of findPattern(chunk, sig.pattern, 2)) {
                /* the overlap belongs to the next chunk */
                if (i < CHUNK_BYTES) hits.push(at + BigInt(i));
            }
        }
    }
    return [...new Set(hits)];
}

/** The address the signature points to; null when it isn't in the image. Throws when ambiguous. */
export function scanImage(image: ScannableImage, sig: ParsedSignature): bigint | null {
    const hits = matchesIn(image, sig);
    if (hits.length > 1) throw new Error(`signature "${sig.pattern}" matches more than once`);
    const match = hits[0];
    if (match === undefined) return null;
    const fieldAddress = match + BigInt(sig.offset);
    const bytes = fieldBytes(sig);
    const field = bytes ? image.read(fieldAddress, bytes) : new Uint8Array();
    if (!field) throw new Error(`could not read the field at 0x${fieldAddress.toString(16)}`);
    return resolveSignature(sig, fieldAddress, field);
}
