import { describe, expect, it } from 'vitest';
import type { ConsoleMemory } from '@mabelguide/sources';
import { n64Screen } from './n64-screen.js';

describe('n64Screen', () => {
    const memory = (byteOrder: 'big' | 'little') => ({ byteOrder }) as unknown as ConsoleMemory;
    it("takes an N64's memory and refuses a PlayStation's", () => {
        expect(n64Screen(memory('big')).byteOrder).toBe('big');
        expect(() => n64Screen(memory('little'))).toThrow(/isn't running an N64 game/);
    });
});
