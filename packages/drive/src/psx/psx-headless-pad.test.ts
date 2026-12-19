import { describe, expect, it } from 'vitest';
import { buttonsOf, buttonToPressKey } from '../common/headless-buttons.js';
import { padInput, PAD_BUTTONS } from '../common/retroarch-pad.js';
import { parseHeadlessRecipe } from '../common/headless-recipe.js';
import { parseStepsFlag } from '../common/steps.js';
import { PSX_PRESS_MAPS } from './psx-headless-pad.js';

const CORE = 'retroarch:mednafen_psx_hw';

describe("the PlayStation pad in RetroArch's Beetle PSX core", () => {
    it.each([
        ['Cross', 'pad:B'],
        ['Circle', 'pad:A'],
        ['Square', 'pad:Y'],
        ['Triangle', 'pad:X'],
        ['L1', 'pad:L'],
        ['R2', 'pad:R2'],
        ['Select', 'pad:SELECT'],
        ['Start', 'pad:START'],
        ['Up', 'pad:UP'],
    ])('presses %s as %s', (button, key) => {
        expect(buttonToPressKey(CORE, button, PSX_PRESS_MAPS)).toBe(key);
    });

    it('gives every button a RetroPad button the network pad takes, no two the same', () => {
        const keys = buttonsOf(CORE, PSX_PRESS_MAPS).map(b =>
            buttonToPressKey(CORE, b, PSX_PRESS_MAPS),
        );
        for (const key of keys) {
            expect(padInput(key)).toMatchObject({ kind: 'button' });
            expect(key.slice(4) in PAD_BUTTONS).toBe(true);
        }
        expect(new Set(keys).size).toBe(keys.length);
    });

    it("is what a recipe for the core presses, and isn't known without the console's maps", () => {
        expect(
            parseHeadlessRecipe(parseStepsFlag('Start, wait 6s, Cross'), CORE, PSX_PRESS_MAPS),
        ).toMatchObject([
            { kind: 'press', key: 'pad:START' },
            { kind: 'wait', ms: 6000 },
            { kind: 'press', key: 'pad:B' },
        ]);
        expect(() => parseHeadlessRecipe(parseStepsFlag('Start'), CORE, {})).toThrow(
            /no button map for "retroarch:mednafen_psx_hw"/,
        );
    });
});
