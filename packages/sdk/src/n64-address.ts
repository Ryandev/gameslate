/*
 * RetroAchievements' N64 addresses and the console's own. RA (rcheevos) reads RDRAM as the
 * emulator stores it: physical offsets in little-endian 32-bit words. Mabel reads guest
 * addresses (0x80…) in the console's big-endian order. A value's bytes keep their place within
 * its aligned word, so only the address moves: a byte by ^3, a 16-bit value by ^2, a 32-bit one
 * not at all. (Checked on 2026-11-29: 16 OoT and 16 MM save fields land on RA's notes this way.)
 */

import { guard } from './guard.js';

const KSEG0 = 0x80000000;
const PHYSICAL_MASK = 0x1fffffff;

export type N64ValueBytes = 1 | 2 | 4;

const SWIZZLE: Record<N64ValueBytes, number> = { 1: 3, 2: 2, 4: 0 };
const swizzle = (size: N64ValueBytes): number => SWIZZLE[size];

function checkAligned(address: number, size: N64ValueBytes, what: string): void {
    guard(address % size === 0, () => `${what} 0x${address.toString(16)} isn't aligned to ${size}`);
}

/** A guest address (0x80…) for a value RA notes at `ra` (an RDRAM offset), of `size` bytes. */
export function raToGuest(ra: number, size: N64ValueBytes): number {
    const physical = ra ^ swizzle(size);
    checkAligned(physical, size, 'RA address');
    return (KSEG0 | physical) >>> 0;
}

/** The RA address (an RDRAM offset) of the `size`-byte value at guest address `guest`. */
export function guestToRa(guest: number, size: N64ValueBytes): number {
    checkAligned(guest, size, 'guest address');
    return (guest & PHYSICAL_MASK) ^ swizzle(size);
}
