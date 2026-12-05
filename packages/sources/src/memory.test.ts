import { describe, expect, it } from 'vitest';
import { parseProcMaps, readableRegionsOf } from './memory.js';

/* lines from RetroArch's maps on the gaming PC, 2026-12-05, running Mario Tennis */
const MAPS = `
7e8673000000-7e8673800000 rw-s 1a2b3000 00:06 1234 /dev/dri/renderD128
7e868cffb000-7e868d7fb000 rw-p 00000000 00:00 0
7e8674000000-7e8678000000 rw-s 00000000 00:01 77 /memfd:pulseaudio (deleted)
7e8739d5a000-7e873ad5b000 rw-s 00000000 00:19 88 /dev/shm/u1000-Shm_389bc051
7e8700000000-7e8700100000 rw-s 00000000 00:06 99 /dev/nvidia0
7e86ee001000-7e872e000000 ---p 00000000 00:00 0
`;

describe('readableRegionsOf', () => {
    it("offers readable memory but not a GPU device's buffers, which fail a read with EIO", () => {
        expect(readableRegionsOf(parseProcMaps(MAPS))).toEqual([
            { start: 0x7e868cffb000n, end: 0x7e868d7fb000n },
            { start: 0x7e8674000000n, end: 0x7e8678000000n },
            /* shared memory files can hold an emulator's RAM: kept */
            { start: 0x7e8739d5a000n, end: 0x7e873ad5b000n },
        ]);
    });
});
