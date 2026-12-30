import type * as Xbox360 from '@mabelguide/sources/consoles/xbox360';
import { describe, expect, it, vi } from 'vitest';
import { findHeadlessEmulator } from './headless-emulator.js';

/* the Xbox 360 platform's own pattern, swapped for one no copy of it would match */
vi.mock('@mabelguide/sources/consoles/xbox360', async importActual => ({
    ...(await importActual<typeof Xbox360>()),
    XENIA_EXE: /^renamed-xenia\.exe$/i,
}));

describe('findHeadlessEmulator', () => {
    it("knows Xenia by the Xbox 360 platform's own name for it, not a copy", () => {
        const preloader = '/home/user/proton/files/lib/wine/x86_64-unix/wine-preloader';
        expect(
            findHeadlessEmulator([
                { pid: 1, exe: preloader, args: ['Z:\\xenia\\renamed-xenia.exe', 'game.iso'] },
            ]),
        ).toEqual({ emulator: 'xenia', pid: 1 });
        expect(
            findHeadlessEmulator([
                { pid: 2, exe: preloader, args: ['Z:\\xenia\\xenia_canary.exe', 'game.iso'] },
            ]),
        ).toBeUndefined();
    });
});
