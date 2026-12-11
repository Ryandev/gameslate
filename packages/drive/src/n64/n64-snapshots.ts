import type { OldRamFormat } from '../common/snapshot-series.js';

/** What N64 runs file as their RAM: `rdram.bin`, the console's RDRAM big-endian, filed before
 * ram.json existed and still filed (tas-run.ts, bizhawk-run.ts). */
export const N64_OLD_RAM_FORMATS: readonly OldRamFormat[] = [
    { file: 'rdram.bin', layout: { platform: 'n64', byteOrder: 'big' } },
];
