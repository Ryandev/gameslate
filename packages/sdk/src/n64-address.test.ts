import { describe, expect, it } from 'vitest';
import { guestToRa, raToGuest } from './n64-address.js';

/* Majora's Mask US save fields (decomp-verified guest addresses) and where RA notes them. */
const MM_FIELDS = [
    { field: 'equippedMask (u8)', guest: 0x801ef674, ra: 0x1ef677, size: 1 },
    { field: 'rupees (s16)', guest: 0x801ef6aa, ra: 0x1ef6a8, size: 2 },
    { field: 'gameMode (s32)', guest: 0x801f3318, ra: 0x1f3318, size: 4 },
] as const;

describe('N64 addresses: RetroAchievements and the console', () => {
    it.each(MM_FIELDS)('$field: guest $guest is RA $ra', ({ guest, ra, size }) => {
        expect(guestToRa(guest, size)).toBe(ra);
        expect(raToGuest(ra, size)).toBe(guest);
    });

    it('accepts any KSEG mirror of a guest address', () => {
        expect(guestToRa(0xa01ef6aa, 2)).toBe(0x1ef6a8);
    });

    it('refuses a value that straddles its word', () => {
        expect(() => guestToRa(0x801ef6ab, 2)).toThrow(/aligned/);
        expect(() => raToGuest(0x1ef6a9, 4)).toThrow(/aligned/);
    });
});
