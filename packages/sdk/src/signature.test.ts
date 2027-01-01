import { describe, expect, it } from 'vitest';
import { findPattern, resolveSignature } from './signature.js';
import { SignatureSchema } from './signature-schema.js';

describe('signature patterns', () => {
    it.each([
        ['48 8B 05 ?? ?? ?? ??', true],
        ['48', true],
        ['?? 8B', false],
        ['48 8b 0', false],
        ['48  8B', false],
        ['GG', false],
        [Array(65).fill('90').join(' '), false],
    ])('%j valid: %s', (pattern, ok) => {
        expect(SignatureSchema.safeParse({ pattern, kind: 'match' }).success).toBe(ok);
    });

    it('refuses unknown fields and kinds', () => {
        expect(SignatureSchema.safeParse({ pattern: '48', kind: 'rip64' }).success).toBe(false);
        expect(
            SignatureSchema.safeParse({ pattern: '48', kind: 'match', module: 'x' }).success,
        ).toBe(false);
    });

    it('finds matches with wildcards, up to the limit', () => {
        const code = Uint8Array.from([
            0x90, 0x48, 0x8b, 0x05, 1, 2, 3, 4, 0x48, 0x8b, 0x0d, 0x48, 0x8b, 0x05, 9, 9, 9, 9,
        ]);
        expect(findPattern(code, '48 8B 05 ?? ?? ?? ??')).toEqual([1, 11]);
        expect(findPattern(code, '48 8B 05 ?? ?? ?? ??', 1)).toEqual([1]);
        expect(findPattern(code, '48 8B 0D')).toEqual([8]);
        expect(findPattern(code, 'CC')).toEqual([]);
        /* a match may not run off the end */
        expect(findPattern(code.subarray(0, 16), '48 8B 05 ?? ?? ?? ??')).toEqual([1]);
    });
});

describe('resolveSignature', () => {
    const le32 = (n: number) => {
        const b = new Uint8Array(4);
        new DataView(b.buffer).setInt32(0, n, true);
        return b;
    };
    const sig = (kind: 'match' | 'rip32' | 'abs32' | 'abs64', instructionEnd = 0) =>
        SignatureSchema.parse({ pattern: '48', kind, instructionEnd });

    it('follows a RIP-relative displacement from the end of the instruction', () => {
        /* mov rax, [rip+0x100] with the displacement at 0x1003: the instruction ends at 0x1007 */
        expect(resolveSignature(sig('rip32'), 0x1003n, le32(0x100))).toBe(0x1107n);
        expect(resolveSignature(sig('rip32'), 0x1003n, le32(-0x10))).toBe(0xff7n);
        /* cmp byte [rip+disp], imm8: one more byte before the instruction ends */
        expect(resolveSignature(sig('rip32', 1), 0x1003n, le32(0x100))).toBe(0x1108n);
    });

    it('reads absolute pointers, or gives the field address itself', () => {
        expect(resolveSignature(sig('abs32'), 0n, le32(0x00401000))).toBe(0x00401000n);
        const p64 = new Uint8Array(8);
        new DataView(p64.buffer).setBigUint64(0, 0x7ff6_1234_5678n, true);
        expect(resolveSignature(sig('abs64'), 0n, p64)).toBe(0x7ff6_1234_5678n);
        expect(resolveSignature(sig('match'), 0x2000n, new Uint8Array())).toBe(0x2000n);
    });
});
