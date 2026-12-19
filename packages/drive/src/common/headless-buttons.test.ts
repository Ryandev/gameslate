import { describe, expect, it } from 'vitest';
import { buttonsOf, buttonToPressKey, RPCS3_KEYS, XENIA_KEYS } from './headless-buttons.js';
import { padInput, PAD_BUTTONS } from './retroarch-pad.js';
import { keysymOf } from './x11-input.js';

describe('the headless button map', () => {
    it.each([
        ['rpcs3', 'Cross', 'x'],
        ['rpcs3', 'Circle', 'c'],
        ['rpcs3', 'Start', 'Return'],
        ['rpcs3', 'PS Button', 'BackSpace'],
        ['rpcs3', 'Stick Up', 'w'],
        ['rpcs3', 'Stick Left', 'a'],
        ['rpcs3', 'Right Stick Down', 'k'],
        ['retroarch:dolphin', 'A', 'pad:A'],
        ['retroarch:dolphin', 'B', 'pad:B'],
        ['retroarch:dolphin', 'Z', 'pad:R'],
        ['retroarch:dolphin', 'L', 'pad:L2'],
        ['retroarch:dolphin', 'Start', 'pad:START'],
        ['retroarch:dolphin', 'Up', 'pad:UP'],
        ['retroarch:dolphin', 'Stick Left', 'pad:LSTICK:-1,0'],
        ['retroarch:dolphin', 'Stick Down', 'pad:LSTICK:0,1'],
        /* the Dreamcast's A is the RetroPad's B, its X the RetroPad's Y (Flycast's descriptors) */
        ['retroarch:flycast', 'A', 'pad:B'],
        ['retroarch:flycast', 'B', 'pad:A'],
        ['retroarch:flycast', 'X', 'pad:Y'],
        ['retroarch:flycast', 'Y', 'pad:X'],
        ['retroarch:flycast', 'L', 'pad:L2'],
        ['retroarch:flycast', 'R', 'pad:R2'],
        ['retroarch:flycast', 'Start', 'pad:START'],
        ['retroarch:flycast', 'Down', 'pad:DOWN'],
        ['retroarch:flycast', 'Stick Up', 'pad:LSTICK:0,-1'],
        ['xenia', 'Start', 'Return'],
        ['xenia', 'A', 'z'],
        ['xenia', 'Stick Up', 'w'],
    ])('%s presses %s as %s', (emulator, button, key) => {
        expect(buttonToPressKey(emulator, button, {})).toBe(key);
    });

    it('refuses a button the console lacks, naming the ones it has', () => {
        expect(() => buttonToPressKey('rpcs3', 'A', {})).toThrow(
            /"A" isn't a button of rpcs3 \(Cross, /,
        );
        expect(() => buttonToPressKey('retroarch:dolphin', 'Cross', {})).toThrow(/Start/);
        expect(() => buttonToPressKey('rpcs3', 'cross', {})).toThrow(/isn't a button/);
    });

    it('refuses an emulator it has no map for', () => {
        expect(() => buttonsOf('retroarch:mupen64plus_next', {})).toThrow(
            /no button map for "retroarch:mupen64plus_next"/,
        );
    });

    it('gives every RPCS3 button an X key drive press can make, and no two the same key', () => {
        const keysyms = Object.values(RPCS3_KEYS).map(k => keysymOf(k.keysym));
        expect(new Set(keysyms).size).toBe(keysyms.length);
        const qt = Object.values(RPCS3_KEYS).map(k => k.qt);
        expect(new Set(qt).size).toBe(qt.length);
    });

    /* the Demon's Souls agent pressed raw W A S D for want of these (2026-12-14) */
    it("names each stick direction as the other emulators' tables do, on the keys Xenia's are on", () => {
        const sticks = ['Stick', 'Right Stick'].flatMap(s =>
            ['Up', 'Down', 'Left', 'Right'].map(d => `${s} ${d}`),
        );
        for (const button of sticks) {
            expect(buttonToPressKey('rpcs3', button, {}), button).toBe(
                buttonToPressKey('xenia', button, {}),
            );
            /* RPCS3's own setting: "Stick Up" is its "Left Stick Up" */
            expect(RPCS3_KEYS[button]?.setting, button).toBe(
                button.startsWith('Right') ? button : `Left ${button}`,
            );
        }
        expect(
            buttonsOf('retroarch:dolphin', {}).filter(b => /^(Right )?Stick \w+$/.test(b)),
        ).toEqual(sticks);
    });

    it('gives every Xenia button an X key drive press can make and its own WinKey bind, no two the same', () => {
        const keys = Object.values(XENIA_KEYS);
        const keysyms = keys.map(k => keysymOf(k.keysym));
        expect(new Set(keysyms).size).toBe(keys.length);
        expect(new Set(keys.map(k => k.winkey)).size).toBe(keys.length);
        expect(new Set(keys.map(k => k.bind)).size).toBe(keys.length);
        /* a letter or digit, or a virtual-key code: what Xenia's WinKey binds parse */
        for (const k of keys) expect(k.winkey).toMatch(/^(?:[A-Z0-9]|0x[0-9A-F]{2})$/);
    });

    /* the left-stick pushes each map has: the GameCube's eight (its diagonals), the Dreamcast's
     * four */
    it.each([
        ['retroarch:dolphin', 8],
        ['retroarch:flycast', 4],
    ])(
        'gives every %s button or stick push an input the network pad takes, no two the same',
        (emulator, sticks) => {
            const keys = buttonsOf(emulator, {}).map(b => buttonToPressKey(emulator, b, {}));
            for (const key of keys) {
                const input = padInput(key);
                if (input?.kind === 'stick') {
                    /* a single direction lies on its axis; only a diagonal splits the push */
                    if (key.split(',').some(v => /0\.7071$/.test(v)))
                        expect(Math.hypot(input.x, input.y)).toBeCloseTo(1, 3);
                    else expect(Math.abs(input.x) + Math.abs(input.y)).toBe(1);
                } else {
                    expect(input).toMatchObject({ kind: 'button' });
                    expect(key.slice(4) in PAD_BUTTONS).toBe(true);
                }
            }
            expect(keys.filter(k => k.startsWith('pad:LSTICK:'))).toHaveLength(sticks);
            expect(new Set(keys).size).toBe(keys.length);
        },
    );

    /* Wind Waker's pot run (2026-12-15) turned the camera with the C-stick and walked Link into
     * a pot half way between the stick's up and left */
    it.each([
        ['Right Stick Up', { kind: 'stick', index: 1, x: 0, y: -1 }],
        ['Right Stick Down', { kind: 'stick', index: 1, x: 0, y: 1 }],
        ['Right Stick Left', { kind: 'stick', index: 1, x: -1, y: 0 }],
        ['Right Stick Right', { kind: 'stick', index: 1, x: 1, y: 0 }],
        ['Stick Up Left', { kind: 'stick', index: 0, x: -0.7071, y: -0.7071 }],
        ['Stick Up Right', { kind: 'stick', index: 0, x: 0.7071, y: -0.7071 }],
        ['Stick Down Left', { kind: 'stick', index: 0, x: -0.7071, y: 0.7071 }],
        ['Stick Down Right', { kind: 'stick', index: 0, x: 0.7071, y: 0.7071 }],
    ])('pushes the GameCube %s', (button, input) =>
        expect(padInput(buttonToPressKey('retroarch:dolphin', button, {}))).toEqual(input),
    );
});
