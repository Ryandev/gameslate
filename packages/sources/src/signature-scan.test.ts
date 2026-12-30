import { SignatureSchema } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { MAX_SCAN_BYTES, scanImage, type ScannableImage } from './signature-scan.js';

/* An executable image as regions of bytes at addresses (synthetic code, no game binary). */
function image(regions: Array<[bigint, Uint8Array]>): ScannableImage {
    return {
        regions: regions.map(([start, bytes]) => ({ start, end: start + BigInt(bytes.length) })),
        read: (address, length) => {
            for (const [start, bytes] of regions) {
                const at = Number(address - start);
                if (at >= 0 && at + length <= bytes.length) return bytes.subarray(at, at + length);
            }
            return null;
        },
    };
}

/* mov rax, [rip + 0x2000] at 0x140001010 */
const code = new Uint8Array(0x100);
code.set([0x48, 0x8b, 0x05, 0x00, 0x20, 0x00, 0x00], 0x10);
const BASE = 0x140001000n;
const sig = (s: object) => SignatureSchema.parse(s);

describe('scanImage', () => {
    it('follows a RIP-relative pointer in the matched instruction', () => {
        const found = scanImage(
            image([[BASE, code]]),
            sig({ pattern: '48 8B 05 ?? ?? ?? ??', offset: 3, kind: 'rip32' }),
        );
        /* displacement at 0x140001013; the instruction ends at 0x140001017 */
        expect(found).toBe(0x140001017n + 0x2000n);
    });

    it('finds a match that straddles two regions only within one region, and nothing when absent', () => {
        expect(
            scanImage(image([[BASE, code]]), sig({ pattern: 'CC CC', kind: 'match' })),
        ).toBeNull();
        const second = new Uint8Array(0x40);
        second.set([0x90, 0x90, 0xcc, 0xcc], 0x20);
        expect(
            scanImage(
                image([
                    [BASE, code],
                    [0x150000000n, second],
                ]),
                sig({ pattern: 'CC CC', kind: 'match' }),
            ),
        ).toBe(0x150000022n);
    });

    it('refuses an ambiguous signature', () => {
        const twice = code.slice();
        twice.set([0x48, 0x8b, 0x05, 1, 2, 3, 4], 0x80);
        expect(() =>
            scanImage(image([[BASE, twice]]), sig({ pattern: '48 8B 05', kind: 'match' })),
        ).toThrow(/more than once/);
    });

    it('refuses an image over the scan limit, and throws on unreadable memory', () => {
        const huge: ScannableImage = {
            regions: [{ start: 0n, end: BigInt(MAX_SCAN_BYTES) + 1n }],
            read: () => null,
        };
        expect(() => scanImage(huge, sig({ pattern: '48', kind: 'match' }))).toThrow(
            /over the scan limit/,
        );
        const holey: ScannableImage = { regions: [{ start: 0n, end: 0x100n }], read: () => null };
        expect(() => scanImage(holey, sig({ pattern: '48', kind: 'match' }))).toThrow(
            /could not read/,
        );
    });
});
