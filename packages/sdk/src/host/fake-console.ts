import { Bytes } from '../bytes.js';
import type { GameMemory } from '../plugin/contract.js';
import { guard } from '../guard.js';

/*
 * For plugin tests: an emulated console's memory as the core hands it to a plugin, from a
 * snapshot (an rdram.bin) or blank for a test to write into. The address rules are the core's
 * readers' (packages/sources/src/platforms/{n64,psx}, held equal by a test there): guest addresses
 * in KSEG0 (0x80000000) or KSEG1 (0xA0000000), or their sign-extended 64-bit forms; anything else,
 * a null pointer included, reads null rather than low RAM. Why: gameslate-n64's own fake masked
 * every address, so a null pointer read RAM byte 0 in tests while the core read null (2026-12-07).
 */

const MB = 1024 * 1024;
const KSEG_MASK = 0x1fffffffn;
const KSEG0 = 0x80000000n;
const KSEG1 = 0xa0000000n;
const SIGN_EXTENDED = 0xffffffff00000000n;

export type FakeConsoleId = 'n64' | 'psx';

/** Each console's RAM as the core reads it: its byte order and the sizes a snapshot may have. */
export const CONSOLE_RAM: Readonly<
    Record<FakeConsoleId, { byteOrder: 'big' | 'little'; sizes: readonly number[] }>
> = {
    /* a 4 MB snapshot (no Expansion Pak) or 8 MB; the emulator holds 8 MB either way, and the
     * core bounds reads by it, so a 4 MB snapshot reads zeros above 4 MB as the core does */
    n64: { byteOrder: 'big', sizes: [4 * MB, 8 * MB] },
    psx: { byteOrder: 'little', sizes: [2 * MB] },
};

export interface FakeConsoleMemory {
    memory: GameMemory;
    /** the console's RAM as the emulator holds it (a smaller snapshot padded with zeros),
     * physical address 0 first, in the console's byte order */
    ram: Uint8Array;
    /** writes an integer at a guest address in the console's byte order; throws outside RAM */
    write(guest: number, size: 1 | 2 | 4, value: number): void;
    writeFloat(guest: number, value: number): void;
}

export interface FakeConsoleOptions {
    buildId: string;
    /** a snapshot of the whole RAM; a blank RAM of the largest size when absent */
    ram?: Uint8Array;
    commandLine?: readonly string[];
}

/** The memory a plugin reads for a game on `console`, from a snapshot or blank. */
export function fakeConsoleMemory(
    console: FakeConsoleId,
    { buildId, ram: snapshot, commandLine = [] }: FakeConsoleOptions,
): FakeConsoleMemory {
    const { byteOrder, sizes } = CONSOLE_RAM[console];
    const held = Math.max(...sizes);
    if (snapshot !== undefined && !sizes.includes(snapshot.length))
        throw new Error(
            `a ${console} RAM snapshot is ${sizes.map(s => `${s / MB} MB`).join(' or ')}, not ${snapshot.length} bytes`,
        );
    const ram = snapshot?.length === held ? snapshot : new Uint8Array(held);
    if (snapshot !== undefined && snapshot !== ram) ram.set(snapshot);
    const view = new DataView(ram.buffer, ram.byteOffset, ram.byteLength);
    const little = byteOrder === 'little';
    const physical = (address: bigint, byteLength: number): number | null => {
        const a = address >= SIGN_EXTENDED ? address - SIGN_EXTENDED : address;
        const segment = a & ~KSEG_MASK;
        if (segment !== KSEG0 && segment !== KSEG1) return null;
        const phys = Number(a & KSEG_MASK);
        return byteLength >= 0 && phys + byteLength <= ram.length ? phys : null;
    };
    const physicalForWrite = (guest: number, size: number): number => {
        const phys = physical(BigInt(guest >>> 0), size);
        guard(phys !== null, `0x${(guest >>> 0).toString(16)} isn't in the ${console}'s RAM`);
        return phys;
    };
    const memory: GameMemory = {
        buildId,
        commandLine,
        moduleBase: 0n,
        read: (address, byteLength) => {
            const phys = physical(address, byteLength);
            return phys === null ? null : new Bytes(ram.slice(phys, phys + byteLength));
        },
        isValidRange: (address, byteLength) => physical(address, byteLength) !== null,
        /* consoles have no symbol table the emulator could show */
        resolveSymbol: () => null,
        refreshMappings: () => {},
    };
    return {
        memory,
        ram,
        write: (guest, size, value) => {
            const at = physicalForWrite(guest, size);
            if (size === 1) view.setUint8(at, value);
            else if (size === 2) view.setUint16(at, value, little);
            else view.setUint32(at, value, little);
        },
        writeFloat: (guest, value) => view.setFloat32(physicalForWrite(guest, 4), value, little),
    };
}

/** An N64's RDRAM (big-endian, 4 or 8 MB) as a plugin reads it. */
export const fakeN64Memory = (options: FakeConsoleOptions) => fakeConsoleMemory('n64', options);

/** A PlayStation's 2 MB main RAM (little-endian) as a plugin reads it. */
export const fakePsxMemory = (options: FakeConsoleOptions) => fakeConsoleMemory('psx', options);
