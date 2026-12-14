import { describe, expect, it } from 'vitest';
import { buttonsOf, buttonToPressKey, RPCS3_KEYS } from './headless-buttons.js';
import { padInput, PAD_BUTTONS } from './retroarch-pad.js';
import { keysymOf } from './x11-input.js';

describe('the headless button map', () => {
    it.each([
        ['rpcs3', 'Cross', 'x'],
        ['rpcs3', 'Circle', 'c'],
        ['rpcs3', 'Start', 'Return'],
        ['rpcs3', 'PS Button', 'BackSpace'],
        ['retroarch:dolphin', 'A', 'pad:A'],
        ['retroarch:dolphin', 'B', 'pad:B'],
        ['retroarch:dolphin', 'Z', 'pad:R'],
        ['retroarch:dolphin', 'L', 'pad:L2'],
        ['retroarch:dolphin', 'Start', 'pad:START'],
        ['retroarch:dolphin', 'Up', 'pad:UP'],
    ])('%s presses %s as %s', (emulator, button, key) => {
        expect(buttonToPressKey(emulator, button)).toBe(key);
    });

    it('refuses a button the console lacks, naming the ones it has', () => {
        expect(() => buttonToPressKey('rpcs3', 'A')).toThrow(
            /"A" isn't a button of rpcs3 \(Cross, /,
        );
        expect(() => buttonToPressKey('retroarch:dolphin', 'Cross')).toThrow(/Start/);
        expect(() => buttonToPressKey('rpcs3', 'cross')).toThrow(/isn't a button/);
    });

    it('refuses an emulator it has no map for', () => {
        expect(() => buttonsOf('retroarch:flycast')).toThrow(
            /no button map for "retroarch:flycast"/,
        );
    });

    it('gives every RPCS3 button an X key drive press can make, and no two the same key', () => {
        const keysyms = Object.values(RPCS3_KEYS).map(k => keysymOf(k.keysym));
        expect(new Set(keysyms).size).toBe(keysyms.length);
        const qt = Object.values(RPCS3_KEYS).map(k => k.qt);
        expect(new Set(qt).size).toBe(qt.length);
    });

    it('gives every GameCube button a RetroPad button the network pad takes, and no two the same', () => {
        const keys = buttonsOf('retroarch:dolphin').map(b =>
            buttonToPressKey('retroarch:dolphin', b),
        );
        for (const key of keys) expect(padInput(key)).toMatchObject({ kind: 'button' });
        expect(keys.every(k => k.slice(4) in PAD_BUTTONS)).toBe(true);
        expect(new Set(keys).size).toBe(keys.length);
    });
});
