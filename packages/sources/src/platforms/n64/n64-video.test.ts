import { Bytes } from '@mabelguide/sdk';
import type { GameMemory } from '@mabelguide/sdk/plugin';
import { describe, expect, it } from 'vitest';
import { findViCurr, findViCurrIfSet, readScreen } from './n64-video.js';

/* A console's RAM (big-endian, guest addresses) with libultra's video globals laid out as in
 * Mario Kart 64 (contexts at 0x800eb3d0 and 0x800eb400, __osViCurr at 0x800eb430). */
function console64(opts: { pixel: 16 | 32; width?: number }) {
    const ram = new Uint8Array(8 * 1024 * 1024);
    const v = new DataView(ram.buffer);
    const at = (g: number) => g & 0x1fffffff;
    const put = (g: number, value: number) => v.setUint32(at(g), value >>> 0);
    const width = opts.width ?? 320;
    const [ctxA, ctxB, viCurr, mode, fb] = [
        0x800eb3d0, 0x800eb400, 0x800eb430, 0x800e0000, 0x80300000,
    ];
    put(viCurr, ctxB);
    put(viCurr + 4, ctxA);
    for (const ctx of [ctxA, ctxB]) {
        put(ctx + 4, fb);
        put(ctx + 8, mode);
    }
    put(mode + 4, opts.pixel === 32 ? 3 : 2);
    put(mode + 8, width);
    if (opts.pixel === 16) v.setUint16(at(fb), 0b11111_00000_11111_1); /* magenta */
    else put(fb, 0x11223344);
    const memory: GameMemory = {
        buildId: 'TEST.0',
        commandLine: [],
        moduleBase: 0n,
        read: (a, n) => {
            const i = at(Number(a));
            return i + n <= ram.length ? new Bytes(ram.slice(i, i + n)) : null;
        },
        isValidRange: () => true,
        resolveSymbol: () => null,
        refreshMappings: () => {},
    };
    return { memory, put, viCurr: BigInt(viCurr) };
}

describe('the N64 screen from RDRAM', () => {
    it("finds libultra's __osViCurr without symbols", () => {
        expect(findViCurr(console64({ pixel: 16 }).memory)).toBe(0x800eb430n);
    });

    it('has no video context before boot sets one up, and refuses two', () => {
        const blank = console64({ pixel: 16 });
        for (let a = 0x800eb3d0; a < 0x800eb438; a += 4) blank.put(a, 0);
        expect(findViCurrIfSet(blank.memory)).toBeUndefined();
        expect(() => findViCurr(blank.memory)).toThrow(/0 candidates/);
        const two = console64({ pixel: 16 });
        /* a second, self-consistent pair: contexts at 0x80200000 and +0x30, the pair just after */
        const [ctxA, ctxB, pair] = [0x80200000, 0x80200030, 0x80200060];
        for (const ctx of [ctxA, ctxB]) {
            two.put(ctx + 4, 0x80300000);
            two.put(ctx + 8, 0x800e0000);
        }
        two.put(pair, ctxB);
        two.put(pair + 4, ctxA);
        expect(() => findViCurrIfSet(two.memory)).toThrow(/2 candidates/);
    });

    /* 2026-12-04: Bomberman Hero's heap held a pair whose contexts had framebuffer-like words but no mode */
    it('ignores a pair whose contexts have no video mode', () => {
        const c = console64({ pixel: 16 });
        const [ctxA, ctxB, pair] = [0x80200000, 0x80200030, 0x80200060];
        for (const ctx of [ctxA, ctxB]) {
            c.put(ctx + 4, 0x80300000);
            c.put(ctx + 8, 0x08000000);
        }
        c.put(pair, ctxB);
        c.put(pair + 4, ctxA);
        expect(findViCurr(c.memory)).toBe(0x800eb430n);
    });

    it('ignores the same pointer pair elsewhere unless the contexts sit just before it', () => {
        const c = console64({ pixel: 16 });
        /* heap data that looks like a pair, 0x30 apart, with framebuffers, but not before itself */
        c.put(0x80200000, 0x800eb3d0);
        c.put(0x80200004, 0x800eb400);
        expect(findViCurr(c.memory)).toBe(0x800eb430n);
    });

    it('converts a 16-bit (5551) framebuffer and a 32-bit one, sized by the video mode', () => {
        const sixteen = console64({ pixel: 16 });
        const s = readScreen(sixteen.memory, sixteen.viCurr);
        expect([s.width, s.height]).toEqual([320, 240]);
        expect([...s.pixels.subarray(0, 4)]).toEqual([255, 0, 255, 255]);
        const hiRes = console64({ pixel: 32, width: 640 });
        const h = readScreen(hiRes.memory, hiRes.viCurr);
        expect([h.width, h.height]).toEqual([640, 480]);
        expect([...h.pixels.subarray(0, 4)]).toEqual([0x11, 0x22, 0x33, 255]);
    });
});
