import { describe, expect, it } from 'vitest';
import { EngineMemory, MAX_ENGINE_READ } from './engineMemory.js';

const info = {
    wasmSha256: 'a'.repeat(64),
    jsSha256: 'b'.repeat(64),
    sourceOffer: 'engine/source/',
    symbols: { players: 16 },
};
const ram = new Uint8Array(64).map((_, i) => i);
const memory = () => new EngineMemory(() => ram, info);

describe('the engine memory the plugin reads', () => {
    it('DEMO-05: reads inside the memory are copies, so the plugin cannot write the engine', () => {
        const got = memory().read(8n, 4);
        expect([...(got ?? [])]).toEqual([8, 9, 10, 11]);
        got?.fill(0);
        expect(ram[8]).toBe(8);
    });
    it('DEMO-05: a read past the end, before the start, too long or not a whole number is refused', () => {
        const m = memory();
        expect(m.read(62n, 4)).toBeNull();
        expect(m.read(-1n, 1)).toBeNull();
        expect(m.read(0n, 1.5)).toBeNull();
        expect(m.read(0n, -1)).toBeNull();
        expect(m.read(0n, MAX_ENGINE_READ + 1)).toBeNull();
        expect(m.isValidRange(0n, 64)).toBe(true);
        expect(m.isValidRange(1n, 64)).toBe(false);
    });
    it('DEMO-05: a read of exactly the cap succeeds and one byte more is refused, in a memory big enough for both', () => {
        const big = new EngineMemory(() => new Uint8Array(MAX_ENGINE_READ + 16), info);
        expect(big.read(0n, MAX_ENGINE_READ)?.length).toBe(MAX_ENGINE_READ);
        expect(big.read(0n, MAX_ENGINE_READ + 1)).toBeNull();
    });
    it("DEMO-05: a global's address is the build's own, and an unknown one is null", () => {
        const m = memory();
        expect(m.resolveSymbol('players')).toBe(16n);
        expect(m.resolveSymbol('nope')).toBeNull();
        expect(m.buildId).toBe(info.wasmSha256);
    });
});
