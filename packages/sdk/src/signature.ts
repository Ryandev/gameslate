import { z } from 'zod';

/*
 * Signature scans (issue #14): finding where a closed-source game keeps something by a byte
 * pattern in its code, so a plugin survives patches and store versions instead of hard-coding an
 * address. The core runs the scan over the game's executable image; this module is the pure part
 * (patterns, matching, and turning a match into an address) shared by the core and tests.
 *
 *   pattern  "48 8B 05 ?? ?? ?? ??"   hex bytes, `??` for any byte
 *   offset   bytes from the match's start to the field of interest
 *   kind     what the field is:
 *     match    the field's own address
 *     rip32    a 32-bit displacement relative to the end of the instruction (x86-64 RIP
 *              addressing); `instructionEnd` counts any bytes after the displacement (an
 *              immediate) that still belong to the instruction
 *     abs32 / abs64   an absolute pointer stored there
 */

const PATTERN_RE = /^(?:[0-9A-Fa-f]{2}|\?\?)(?: (?:[0-9A-Fa-f]{2}|\?\?))*$/;
/* Long enough to be unique in a game's code, short enough to read in one go. */
const MAX_PATTERN_BYTES = 64;

export const SignatureSchema = z
    .object({
        pattern: z
            .string()
            .regex(PATTERN_RE, 'hex bytes separated by spaces, ?? for any byte')
            .refine(p => !p.startsWith('??'), 'must start with a fixed byte'),
        offset: z.number().int().min(-4096).max(4096).default(0),
        kind: z.enum(['match', 'rip32', 'abs32', 'abs64']),
        instructionEnd: z.number().int().min(0).max(16).default(0),
    })
    .strict()
    .refine(s => s.pattern.split(' ').length <= MAX_PATTERN_BYTES, 'pattern is too long');

export type Signature = z.input<typeof SignatureSchema>;
export type ParsedSignature = z.output<typeof SignatureSchema>;

/** A pattern as bytes and which of them must match. */
export function parsePattern(pattern: string): { bytes: Uint8Array; fixed: boolean[] } {
    const tokens = pattern.split(' ');
    return {
        bytes: Uint8Array.from(tokens, t => (t === '??' ? 0 : parseInt(t, 16))),
        fixed: tokens.map(t => t !== '??'),
    };
}

/**
 * Every offset in `haystack` where the pattern matches (at most `limit`). The first byte is
 * fixed (the schema insists), so the native indexOf finds candidates.
 */
export function findPattern(haystack: Uint8Array, pattern: string, limit = 2): number[] {
    const { bytes, fixed } = parsePattern(pattern);
    const first = bytes[0] ?? 0;
    const hits: number[] = [];
    for (
        let i = haystack.indexOf(first);
        i >= 0 && i + bytes.length <= haystack.length;
        i = haystack.indexOf(first, i + 1)
    ) {
        let k = 1;
        while (k < bytes.length && (!fixed[k] || haystack[i + k] === bytes[k])) k++;
        if (k === bytes.length) {
            hits.push(i);
            if (hits.length >= limit) break;
        }
    }
    return hits;
}

/** How many bytes past the field `resolveSignature` needs to read. */
export function fieldBytes(sig: ParsedSignature): number {
    if (sig.kind === 'abs64') return 8;
    return sig.kind === 'match' ? 0 : 4;
}

/**
 * The address a match points to. `fieldAddress` is match + offset; `field` holds the bytes there
 * (little-endian, `fieldBytes(sig)` of them).
 */
export function resolveSignature(
    sig: ParsedSignature,
    fieldAddress: bigint,
    field: Uint8Array,
): bigint {
    const view = new DataView(field.buffer, field.byteOffset, field.byteLength);
    switch (sig.kind) {
        case 'match':
            return fieldAddress;
        case 'rip32':
            return fieldAddress + 4n + BigInt(sig.instructionEnd) + BigInt(view.getInt32(0, true));
        case 'abs32':
            return BigInt(view.getUint32(0, true));
        case 'abs64':
            return view.getBigUint64(0, true);
    }
}
