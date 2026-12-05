import { Bytes } from '@gameslate/sdk';
import type { GameMemory } from '@gameslate/sources';

/*
 * The console's RAM, from a RetroArch save state of mupen64plus-next or parallel-n64. The state
 * holds all of it, taken at one frame, and needs no access to the emulator's process.
 *
 * A state file is `RASTATE\x01` then blocks of a 4-byte id, a little-endian length and the
 * data, padded to 8; the core's own state is the `MEM ` block (uncompressed only:
 * savestate_file_compression = false). mupen64plus's state (savestates_save_m64p) starts
 * `M64+SAVE`, a version, the ROM's md5 and registers, then RDRAM as little-endian words: 444
 * bytes in for mupen64plus-next, 448 for parallel-n64 (its savestates.c keeps more MI and RDRAM
 * registers). Which one is checked, not assumed: the boot code leaves osRomBase (0x80000308)
 * = 0xB0000000 in every game.
 */

const CONTAINER_MAGIC = 'RASTATE';
const BLOCK_HEADER_BYTES = 8;
const BLOCK_ALIGN = 8;
const CORE_MAGIC = 'M64+SAVE';
const RDRAM_OFFSETS = [444, 448];
const OS_ROM_BASE_AT = 0x308;
const OS_ROM_BASE = 0xb0000000;
export const RDRAM_BYTES = 0x800000;
const KSEG0 = 0x80000000n;
const KSEG_SPAN = 0x20000000n;

/** The core's own state: a RetroArch state file's `MEM ` block. */
export function coreStateOf(file: Buffer): Buffer {
    if (file.toString('latin1', 0, CONTAINER_MAGIC.length) !== CONTAINER_MAGIC) {
        throw new Error(
            'not a RetroArch state (compressed? set savestate_file_compression = "false")',
        );
    }
    let at = BLOCK_HEADER_BYTES;
    while (at + BLOCK_HEADER_BYTES <= file.length) {
        const id = file.toString('latin1', at, at + 4);
        const length = file.readUInt32LE(at + 4);
        const data = at + BLOCK_HEADER_BYTES;
        if (id === 'MEM ') return file.subarray(data, data + length);
        if (id === 'END ') break;
        at = data + Math.ceil(length / BLOCK_ALIGN) * BLOCK_ALIGN;
    }
    throw new Error('the state has no MEM block');
}

/** RDRAM (8 MB, in the console's big-endian order) from a mupen64plus-next state file. */
export function rdramFromState(file: Buffer): Buffer {
    const core = coreStateOf(file);
    if (core.toString('latin1', 0, CORE_MAGIC.length) !== CORE_MAGIC) {
        throw new Error("the state isn't mupen64plus's (no M64+SAVE)");
    }
    for (const offset of RDRAM_OFFSETS) {
        if (core.length < offset + RDRAM_BYTES) continue;
        /* little-endian words: the console's word at 0x308 is the host word there */
        if (core.readUInt32LE(offset + OS_ROM_BASE_AT) !== OS_ROM_BASE) continue;
        return Buffer.from(core.subarray(offset, offset + RDRAM_BYTES)).swap32();
    }
    throw new Error(`no RDRAM in the state at ${RDRAM_OFFSETS.join(' or ')} (osRomBase not found)`);
}

/** RDRAM as GameMemory, at its KSEG0 addresses (0x80000000…), for the screen and value reads. */
export function rdramMemory(rdram: Buffer): GameMemory {
    const offsetOf = (address: bigint, length: number): number | null => {
        const offset =
            address >= KSEG0 && address < KSEG0 + KSEG_SPAN ? Number(address - KSEG0) : -1;
        return offset >= 0 && offset + length <= rdram.length ? offset : null;
    };
    return {
        buildId: null,
        commandLine: [],
        moduleBase: 0n,
        read: (address, length) => {
            const offset = offsetOf(address, length);
            return offset === null ? null : new Bytes(rdram.subarray(offset, offset + length));
        },
        isValidRange: (address, length) => offsetOf(address, length) !== null,
        resolveSymbol: () => null,
        refreshMappings: () => undefined,
    };
}
