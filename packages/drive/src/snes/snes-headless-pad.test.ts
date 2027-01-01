import { describe, expect, it } from 'vitest';
import { buttonsOf, buttonToPressKey } from '../common/headless-buttons.js';
import { padInput, PAD_BUTTONS } from '../common/retroarch-pad.js';
import { parseHeadlessRecipe } from '../common/headless-recipe.js';
import { parseStepsFlag } from '../common/steps.js';
import { headless } from '../headless.js';
import { SNES_PRESS_MAPS } from './snes-headless-pad.js';

const CORE = 'retroarch:snes9x';

describe("the Super Nintendo pad in RetroArch's Snes9x core", () => {
    it.each([
        ['A', 'pad:A'],
        ['B', 'pad:B'],
        ['X', 'pad:X'],
        ['Y', 'pad:Y'],
        ['L', 'pad:L'],
        ['R', 'pad:R'],
        ['Start', 'pad:START'],
        ['Select', 'pad:SELECT'],
        ['Up', 'pad:UP'],
        ['Down', 'pad:DOWN'],
        ['Left', 'pad:LEFT'],
        ['Right', 'pad:RIGHT'],
    ])('presses %s as %s', (button, key) => {
        expect(buttonToPressKey(CORE, button, SNES_PRESS_MAPS)).toBe(key);
        expect(padInput(key)).toMatchObject({ kind: 'button' });
        expect(key.slice(4) in PAD_BUTTONS).toBe(true);
    });

    it("has the pad's twelve buttons and no other: no stick, no second pair of shoulders", () => {
        expect(buttonsOf(CORE, SNES_PRESS_MAPS)).toHaveLength(12);
        expect(() => buttonToPressKey(CORE, 'Stick Up', SNES_PRESS_MAPS)).toThrow(/Stick Up/);
    });

    it('is what a recipe for the core presses', () => {
        expect(
            parseHeadlessRecipe(parseStepsFlag('Start, wait 6s, Right 2s'), CORE, SNES_PRESS_MAPS),
        ).toMatchObject([
            { kind: 'press', key: 'pad:START' },
            { kind: 'wait', ms: 6000 },
            { kind: 'press', key: 'pad:RIGHT' },
        ]);
    });

    /* the shot is refused only after every button was found, so nothing is sent to a RetroArch */
    it('is known to `drive headless press`, which gs-game press calls', async () => {
        await expect(headless(['press', CORE, 'Select, shot map'])).rejects.toThrow(
            /press takes no shot/,
        );
    });
});
