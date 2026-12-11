import { describe, expect, it } from 'vitest';
import { parseCoreMemoryReply, readCoreMemory } from './core-memory.js';

describe("RetroArch's READ_CORE_MEMORY on mupen64plus-next", () => {
    it("reads READ_CORE_MEMORY's words back into the console's order", () => {
        /* mupen64plus-next maps RDRAM as host words: 0x800aba80 comes back 80 ba 0a 80 */
        const bytes = parseCoreMemoryReply(
            'READ_CORE_MEMORY 800abae0 80 BA 0A 80 B0 BA 0A 80',
            0x800abae0,
            8,
        );
        expect(bytes.readUInt32BE(0)).toBe(0x800aba80);
        expect(bytes.readUInt32BE(4)).toBe(0x800abab0);
    });

    it("fails loud on RetroArch's errors and on short or foreign answers", () => {
        expect(() =>
            parseCoreMemoryReply(
                'READ_CORE_MEMORY 800abae0 -1 no memory map defined',
                0x800abae0,
                4,
            ),
        ).toThrow(/no memory map defined/);
        expect(() =>
            parseCoreMemoryReply('READ_CORE_MEMORY 800abae0 01 02', 0x800abae0, 4),
        ).toThrow(/got 2/);
        expect(() =>
            parseCoreMemoryReply('READ_CORE_MEMORY 10 01 02 03 04', 0x800abae0, 4),
        ).toThrow(/unexpected/);
    });

    it('asks for whole words only', async () => {
        await expect(readCoreMemory(0x800f9391, 4)).rejects.toThrow(/align/);
    });
});
