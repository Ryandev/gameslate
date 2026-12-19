import { describe, expect, it } from 'vitest';
import { parseProcMaps, readableRegionsOf, sharedReadableRegionsOf } from './proc-memory.js';

/* lines from RetroArch's maps on the gaming PC, 2026-12-05, running Mario Tennis */
const MAPS = `
7e8673000000-7e8673800000 rw-s 1a2b3000 00:06 1234 /dev/dri/renderD128
7e868cffb000-7e868d7fb000 rw-p 00000000 00:00 0
7e8674000000-7e8678000000 rw-s 00000000 00:01 77 /memfd:pulseaudio (deleted)
7e8739d5a000-7e873ad5b000 rw-s 00000000 00:19 88 /dev/shm/u1000-Shm_389bc051
7e8700000000-7e8700100000 rw-s 00000000 00:06 99 /dev/nvidia0
7e86ee001000-7e872e000000 ---p 00000000 00:00 0
`;

/* a PlayStation core's RAM mirror mapped from 2 MB into its memfd (a made-up line in the kernel's format) */
const MIRROR = '7e8740000000-7e8740200000 rw-s 00200000 00:01 1025 /memfd:lightrec_memfd (deleted)';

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

describe('sharedReadableRegionsOf', () => {
    it("names each rw-s file mapping's dev:inode, hex offset and file; private and GPU mappings have none", () => {
        expect(sharedReadableRegionsOf(parseProcMaps(`${MAPS}${MIRROR}\n`))).toEqual([
            { start: 0x7e868cffb000n, end: 0x7e868d7fb000n },
            {
                start: 0x7e8674000000n,
                end: 0x7e8678000000n,
                shared: { id: '00:01:77', fileOffset: 0n, path: '/memfd:pulseaudio (deleted)' },
            },
            {
                start: 0x7e8739d5a000n,
                end: 0x7e873ad5b000n,
                shared: { id: '00:19:88', fileOffset: 0n, path: '/dev/shm/u1000-Shm_389bc051' },
            },
            {
                start: 0x7e8740000000n,
                end: 0x7e8740200000n,
                shared: {
                    id: '00:01:1025',
                    fileOffset: 0x200000n,
                    path: '/memfd:lightrec_memfd (deleted)',
                },
            },
        ]);
    });

    it('gives a shared mapping without a name no path', () => {
        const [region] = sharedReadableRegionsOf(
            parseProcMaps('7e8740000000-7e8740200000 rw-s 00000000 00:01 1026'),
        );
        expect(region?.shared).toEqual({ id: '00:01:1026', fileOffset: 0n });
    });

    it('throws on a shared mapping line missing its offset or file', () => {
        expect(() => parseProcMaps('7e8740000000-7e8740200000 rw-s')).toThrow(/without its offset/);
    });
});
