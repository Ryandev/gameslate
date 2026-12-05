import { describe, expect, it } from 'vitest';
import { RDRAM_BYTES, coreStateOf, rdramFromState, rdramMemory } from './retroarch-state.js';

/** A RetroArch state file: RASTATE, then 8-aligned blocks */
function stateFile(blocks: Array<[string, Buffer]>): Buffer {
    const parts: Buffer[] = [Buffer.from('RASTATE\x01', 'latin1')];
    for (const [id, data] of blocks) {
        const header = Buffer.alloc(8);
        header.write(id, 0, 'latin1');
        header.writeUInt32LE(data.length, 4);
        parts.push(header, data, Buffer.alloc((8 - (data.length % 8)) % 8));
    }
    return Buffer.concat(parts);
}

/** a core's state: M64+SAVE … RDRAM as little-endian words, `at` bytes in */
function mupenState(at = 444): Buffer {
    const core = Buffer.alloc(at + RDRAM_BYTES + 16);
    core.write('M64+SAVE', 0, 'latin1');
    core.writeUInt32LE(0x80112cc0, at + 0x300);
    core.writeUInt32LE(0xb0000000, at + 0x308);
    return core;
}

describe('RAM from a RetroArch state of mupen64plus-next', () => {
    it("finds the core's MEM block past other blocks", () => {
        const file = stateFile([
            ['RPLY', Buffer.from('abc')],
            ['MEM ', Buffer.from('core state')],
            ['END ', Buffer.alloc(0)],
        ]);
        expect(coreStateOf(file).toString()).toBe('core state');
    });

    it('refuses a compressed or foreign file, or one without MEM', () => {
        expect(() => coreStateOf(Buffer.from('\x28\xb5\x2f\xfdzstd'))).toThrow(
            /not a RetroArch state/,
        );
        expect(() => coreStateOf(stateFile([['END ', Buffer.alloc(0)]]))).toThrow(/no MEM block/);
        expect(() => rdramFromState(stateFile([['MEM ', Buffer.from('snes9x')]]))).toThrow(
            /M64\+SAVE/,
        );
    });

    it("finds parallel-n64's RDRAM 4 bytes further in, by osRomBase", () => {
        const rdram = rdramFromState(stateFile([['MEM ', mupenState(448)]]));
        expect(rdram.readUInt32BE(0x300)).toBe(0x80112cc0);
        const noRom = mupenState();
        noRom.writeUInt32LE(0, 444 + 0x308);
        expect(() => rdramFromState(stateFile([['MEM ', noRom]]))).toThrow(/osRomBase/);
    });

    it("puts RDRAM in the console's byte order, at its KSEG0 addresses", () => {
        const rdram = rdramFromState(stateFile([['MEM ', mupenState()]]));
        expect(rdram.length).toBe(RDRAM_BYTES);
        expect(rdram.readUInt32BE(0x300)).toBe(0x80112cc0);
        const memory = rdramMemory(rdram);
        expect(memory.read(0x80000300n, 4)?.readUInt32BE(0)).toBe(0x80112cc0);
        expect(memory.read(0x807ffffen, 4)).toBeNull();
        expect(memory.isValidRange(0x80000000n, RDRAM_BYTES)).toBe(true);
        expect(memory.read(0x10000n, 4)).toBeNull();
    });
});
