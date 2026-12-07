import path from 'node:path';

/*
 * The save RAM BizHawk 2.x's N64 core (its Mupen64Plus fork) takes, as one buffer: what a movie
 * that starts from save RAM carries (`StartsFromSaveRam True`, `MovieSaveRam.bin`) and what it
 * writes beside itself as `<game>.<movie>.SaveRAM` when it closes. From BizHawk 2.9.1's
 * libmupen64plus/mupen64plus-core/src/memory/pif.c (save_saveram, load_saveram), with the size in
 * N64/NativeApi/mupen64plusCoreApi.cs (kSaveramSize):
 *
 *   0x00000  EEPROM, 2 KiB (a 4 Kbit chip uses the first 512 bytes)
 *   0x00800  four Controller Paks, 32 KiB each, players 1 to 4
 *   0x20800  FlashRAM, 128 KiB
 *   0x40800  SRAM, 32 KiB
 *
 * EEPROM and the paks are in the cartridge's byte order (the PIF commands memcpy them). FlashRAM
 * and SRAM are not: the core keeps them as the host's 32-bit words (`flashram[i ^ S8]`,
 * `sram[i ^ S8]` in flashram.c and dma.c, S8 = 3 on a little-endian host), so each 4-byte word's
 * bytes are reversed from the cartridge's.
 */

const EEPROM_BYTES = 0x800;
const EEPROM_4K_BYTES = 0x200;
const PAK_BYTES = 0x8000;
const PAKS = 4;
const FLASH_BYTES = 0x20000;
const SRAM_BYTES = 0x8000;
const PAKS_AT = EEPROM_BYTES;
const FLASH_AT = PAKS_AT + PAKS * PAK_BYTES;
const SRAM_AT = FLASH_AT + FLASH_BYTES;
export const SAVERAM_BYTES = SRAM_AT + SRAM_BYTES;
/* erased flash reads all ones; the core's flashram_format fills it so */
const FLASH_ERASED = 0xff;

/**
 * How a `.sra` or `.fla` holds its bytes: as the cartridge does (a dump read off the cartridge),
 * or with each 32-bit word reversed (Mupen64Plus 2.0's own files, which wrote the core's buffer
 * as it is; BizHawk keeps it so). The same bytes are valid either way, so the file can't say:
 * the caller names it.
 */
export type SaveOrder = 'cart' | 'swapped';

/** What a save file filled: a cartridge chip, player 1's pak, all four paks, or the whole save RAM. */
export type SaveKind = 'eeprom' | 'pak' | 'paks' | 'sram' | 'flash' | 'saveram';

/** `--save-order <cart|swapped>`, or undefined when not given. */
export function saveOrder(flag: string | undefined): SaveOrder | undefined {
    if (flag === undefined || flag === 'cart' || flag === 'swapped') return flag;
    throw new Error(`--save-order ${flag}: cart or swapped`);
}

/* each 32-bit word's bytes reversed: cartridge order <-> the core's */
function swapWords(bytes: Buffer): Buffer {
    return Buffer.from(bytes).swap32();
}

/**
 * Save RAM with the parts a save doesn't fill left blank: EEPROM and SRAM zero, FlashRAM erased
 * (0xff). The paks stay zero too: the core formats an empty pak, and that format isn't rebuilt
 * here, so a run that needs an empty pak goes without `--save`.
 */
function blankSaveRam(): Buffer {
    const ram = Buffer.alloc(SAVERAM_BYTES);
    ram.fill(FLASH_ERASED, FLASH_AT, SRAM_AT);
    return ram;
}

const KINDS: Partial<Record<string, { kind: SaveKind; sizes: readonly number[] }>> = {
    '.eep': { kind: 'eeprom', sizes: [EEPROM_4K_BYTES, EEPROM_BYTES] },
    '.mpk': { kind: 'pak', sizes: [PAK_BYTES, PAKS * PAK_BYTES] },
    '.sra': { kind: 'sram', sizes: [SRAM_BYTES] },
    '.fla': { kind: 'flash', sizes: [FLASH_BYTES] },
    '.saveram': { kind: 'saveram', sizes: [SAVERAM_BYTES] },
};

const ORDERED: readonly SaveKind[] = ['sram', 'flash'];

/** The kind of save a file holds, by its extension and size. */
function saveKind(name: string, bytes: number): SaveKind {
    const ext = path.extname(name).toLowerCase();
    const known = KINDS[ext];
    if (!known)
        throw new Error(
            `--save ${name}: a save is ${Object.keys(KINDS).join(', ')} (BizHawk's own .SaveRAM)`,
        );
    if (!known.sizes.includes(bytes))
        throw new Error(
            `--save ${name} is ${bytes} bytes; a ${ext} is ${known.sizes.join(' or ')}`,
        );
    if (known.kind === 'pak' && bytes === PAKS * PAK_BYTES) return 'paks';
    return known.kind;
}

/**
 * A save file as the core's save RAM. `.eep` and `.mpk` have one byte order; `.sra` and `.fla`
 * need `order`, and a whole `.SaveRAM` is taken as it is. A 128 KiB `.mpk` is Mupen64Plus's four
 * paks; a 32 KiB one is player 1's.
 */
export function saveToSaveRam(
    save: { name: string; bytes: Buffer },
    order: SaveOrder | undefined,
): { saveRam: Buffer; kind: SaveKind } {
    const kind = saveKind(save.name, save.bytes.length);
    if (ORDERED.includes(kind) && order === undefined)
        throw new Error(
            `--save ${save.name}: say its byte order with --save-order cart (the cartridge's own order) or swapped (each 32-bit word reversed, as Mupen64Plus writes it); the file can't tell`,
        );
    if (!ORDERED.includes(kind) && order !== undefined)
        throw new Error(`--save-order is for a .sra or .fla; ${save.name} has one byte order`);
    if (kind === 'saveram') return { saveRam: Buffer.from(save.bytes), kind };
    const ram = blankSaveRam();
    const core = order === 'cart' ? swapWords(save.bytes) : save.bytes;
    const at: Record<Exclude<SaveKind, 'saveram'>, number> = {
        eeprom: 0,
        pak: PAKS_AT,
        paks: PAKS_AT,
        flash: FLASH_AT,
        sram: SRAM_AT,
    };
    core.copy(ram, at[kind]);
    return { saveRam: ram, kind };
}
