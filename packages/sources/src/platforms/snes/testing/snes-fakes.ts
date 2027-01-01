import { SNES_WRAM_BYTES } from '../snes-memory.js';

/* Synthetic Super Nintendo cartridges and Snes9x processes for tests (no game data). */

const ROM_BYTES = 0x80000;
/* the room Snes9x keeps for a cartridge, whatever its size */
const ROM_BUFFER_BYTES = 0x800000;

export interface FakeRomOptions {
    hiRom?: boolean;
    copierHeader?: boolean;
    /** the header's chips byte: 0x13 a Super FX, 0x35 an SA-1 */
    chips?: number;
    /** the header's byte for the cartridge's own RAM: 5 is 32 KB */
    ramSize?: number;
    title?: string;
}

/* the header's map-mode byte: HiROM, an SA-1 cartridge, or plain LoROM */
function mapModeOf(hiRom: boolean | undefined, chips: number): number {
    if (hiRom) return 0x21;
    return chips === SA1.chips ? 0x23 : 0x20;
}

/** A cartridge file with a header where its layout has it. */
export function fakeSnesRom({
    hiRom,
    copierHeader,
    chips = 0,
    ramSize = 0,
    title = 'TEST CARTRIDGE',
}: FakeRomOptions = {}): Uint8Array {
    const rom = new Uint8Array(ROM_BYTES).map((_, i) => (i * 31 + (i >> 8)) & 0xff);
    const at = hiRom ? 0xffc0 : 0x7fc0;
    rom.set(
        [...title.padEnd(21)].map(c => c.charCodeAt(0)),
        at,
    );
    const v = new DataView(rom.buffer);
    v.setUint8(at + 0x15, mapModeOf(hiRom, chips));
    v.setUint8(at + 0x16, chips);
    v.setUint8(at + 0x18, ramSize);
    v.setUint8(at + 0x1b, 1);
    v.setUint16(at + 0x1c, 0xedcb, true);
    v.setUint16(at + 0x1e, 0x1234, true);
    if (!copierHeader) return rom;
    const dumped = new Uint8Array(512 + rom.length);
    dumped.set(rom, 512);
    return dumped;
}

/** An SA-1 cartridge's header, with 32 KB of RAM of its own. */
export const SA1 = { chips: 0x35, ramSize: 5 } as const;

const MAP_BYTES = 0x1000 * 8;
/** One fake Snes9x: RAM (4 bytes into an 8-byte word, as the core's is), its table, its cartridge. */
const RAM_AT = 4;
const MAP_AT = RAM_AT + SNES_WRAM_BYTES + 4;
export const FAKE_SNES9X_BYTES = MAP_AT + MAP_BYTES + ROM_BUFFER_BYTES;

/** What a fake Snes9x's RAM holds at 7E:0100. */
export const FAKE_WRAM_MARK = Uint8Array.of(1, 2, 3, 4);

/*
 * An SA-1 game's: Snes9x's page of registers, the chip's 2 KB at 0x3000 of it, and the room it
 * keeps for a cartridge's RAM. They stand in the cartridge's room here, past the cartridge.
 */
const REGISTERS_IN_ROOM = 0x600000;
const CARTRIDGE_RAM_IN_ROOM = 0x700000;
const CARTRIDGE_RAM_ROOM = 0x80000;
/** the second processor's own table of the addresses it sees, which begins as a copy */
const CHIP_TABLE_IN_ROOM = 0x7f0000;

/** What a fake SA-1 game's two areas hold, byte by byte. */
export const fakeChipByte = (i: number): number => (i * 7 + (i >> 8) * 3 + 1) & 0xff;
export const fakeCartridgeRamByte = (i: number): number => (i * 5 + (i >> 8) * 11 + 2) & 0xff;

export interface FakeSnes9xOptions {
    hiRom?: boolean;
    sa1?: boolean;
    /** the header's byte for an SA-1 cartridge's RAM, when not 32 KB */
    ramSize?: number;
    /** changes the table after it's built, as a table that isn't Snes9x's would be */
    spoil?: (table: BigUint64Array) => void;
}

/** A Snes9x's memory as it is at address `start` (a multiple of 8) of a process. */
export function fakeSnes9x(
    start: bigint,
    { hiRom, sa1, ramSize = SA1.ramSize, spoil }: FakeSnes9xOptions = {},
): Uint8Array {
    const out = new Uint8Array(FAKE_SNES9X_BYTES);
    out.set(FAKE_WRAM_MARK, RAM_AT + 0x100);
    const wram = start + BigInt(RAM_AT);
    const rom = start + BigInt(MAP_AT + MAP_BYTES);
    out.set(fakeSnesRom({ hiRom, ...(sa1 ? { ...SA1, ramSize } : {}) }), MAP_AT + MAP_BYTES);
    const table = new BigUint64Array(0x1000);
    /* the cartridge, 512 KB, again and again through every bank below 7E and from 80 up; a HiROM
     * one fills the whole of banks 40 to 7D and C0 up */
    for (let bank = 0; bank < 0x100; bank++) {
        const half = hiRom ? bank % 8 : bank % 16;
        const firstBlock = hiRom && (bank & 0x40) !== 0 ? 0 : 8;
        const bytes = BigInt(half * (hiRom ? 0x10000 : 0x8000) - (hiRom ? 0 : 0x8000));
        table.fill(rom + bytes, bank * 16 + firstBlock, bank * 16 + 16);
        if ((bank & 0x7f) < 0x40) table.fill(wram, bank * 16, bank * 16 + 2);
    }
    table.fill(wram, 0x7e0, 0x7f0);
    table.fill(wram + 0x10000n, 0x7f0, 0x800);
    if (sa1) addSa1(out.subarray(MAP_AT + MAP_BYTES), rom, table);
    spoil?.(table);
    out.set(new Uint8Array(table.buffer), MAP_AT);
    return out;
}

function addSa1(room: Uint8Array, rom: bigint, table: BigUint64Array): void {
    for (let i = 0; i < 0x800; i++) room[REGISTERS_IN_ROOM + 0x3000 + i] = fakeChipByte(i);
    for (let i = 0; i < CARTRIDGE_RAM_ROOM; i++)
        room[CARTRIDGE_RAM_IN_ROOM + i] = fakeCartridgeRamByte(i);
    const registers = rom + BigInt(REGISTERS_IN_ROOM);
    const ram = rom + BigInt(CARTRIDGE_RAM_IN_ROOM);
    for (let bank = 0; bank < 0x100; bank++)
        if ((bank & 0x7f) < 0x40) table[bank * 16 + 3] = registers;
    for (let bank = 0x40; bank < 0x4f; bank++)
        table.fill(ram + BigInt((bank & 3) * 0x10000), bank * 16, bank * 16 + 16);
    /* the chip sees its RAM at 00:0000, and no work RAM at all */
    const chips = table.slice();
    for (let bank = 0; bank < 0x40; bank++)
        for (const b of [bank, bank + 0x80]) {
            chips[b * 16] = registers + 0x3000n;
            chips[b * 16 + 1] = 0n;
        }
    chips.fill(0n, 0x7e0, 0x800);
    room.set(new Uint8Array(chips.buffer), CHIP_TABLE_IN_ROOM);
}
