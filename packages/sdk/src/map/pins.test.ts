import { describe, expect, it } from 'vitest';
import type { PinRule } from '../catalogue/catalogue.js';
import { PinRuleSchema } from '../catalogue/catalogue.js';
import { findPinIcon, isPinCollected, isPinHidden } from './pins.js';
import type { GameState } from '../types.js';

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'woodfall',
    position: null,
    difficulty: 'day_2',
    inventory: ['hookshot'],
    objectives: {},
    flags: { saved_koume: false },
    flagSets: { owls: [0b0100_0000] },
};

const rules: PinRule[] = [
    {
        id: 'owl_woodfall',
        match: { at: 'woodfall', label: 'Owl Statue' },
        collectedBy: { bit: { set: 'owls', index: 0, mask: 0b0100_0000 } },
    },
    { id: 'hookshot_chest', match: { label: 'Hookshot Chest' }, collectedBy: { has: 'hookshot' } },
    {
        id: 'fairies',
        match: { labelContains: 'Stray Fairy' },
        collectedBy: { flag: 'not_streamed' },
    },
    { id: 'koume_r7', match: { ids: ['act_r7_1'] }, hiddenWhen: { not: { difficulty: 'day_1' } } },
    { id: 'koume_saved', match: { label: 'Koume' }, hiddenWhen: { flag: 'saved_koume' } },
];

describe('isPinCollected', () => {
    it.each([
        ['matching rule met', { id: 'o1', label: 'Owl Statue', locationId: 'woodfall' }, true],
        ['label-only rule met', { id: 'c1', label: 'Hookshot Chest' }, true],
        ['no rule matches', { id: 'c2', label: 'Compass Chest' }, false],
        ['unknown is not collected', { id: 'f1', label: 'Stray Fairy (Room 3)' }, false],
        [
            'registry collectedBy met',
            { id: 'x', label: 'Chest', collectedBy: { has: 'hookshot' } },
            true,
        ],
    ])('%s', (_name, pin, expected) => {
        expect(isPinCollected(pin, rules, state)).toBe(expected);
    });

    it("MAP-367: respects match.at by the pin's place, not the player's", () => {
        const at = (locationId: string) => ({ id: 'o1', label: 'Owl Statue', locationId });
        const away = { ...state, locationId: 'snowhead' };
        expect(isPinCollected(at('snowhead'), rules, state)).toBe(false);
        expect(isPinCollected(at('woodfall'), rules, away)).toBe(true);
    });
});

describe('isPinHidden', () => {
    it.each([
        ['Koume in room 7 on day 2', { id: 'act_r7_1', label: 'Koume' }, true],
        ['other Koume, not saved', { id: 'act_r3_1', label: 'Koume' }, false],
        ['unrelated pin', { id: 'act_r1_0', label: 'Monkey' }, false],
    ])('%s', (_name, pin, expected) => {
        expect(isPinHidden(pin, rules, state)).toBe(expected);
    });

    it('MAP-05: hides a pin by its own hiddenWhen, but only on a definite met', () => {
        const pin = { id: 't', label: 'Shotgun', hiddenWhen: { not: { difficulty: 'day_2' } } };
        expect(isPinHidden(pin, [], { ...state, difficulty: 'day_1' })).toBe(true);
        expect(isPinHidden(pin, [], state)).toBe(false);
        expect(isPinHidden(pin, [], { ...state, difficulty: undefined })).toBe(false);
    });

    it('stays visible when the phase is not streamed', () => {
        const bare = { ...state, difficulty: undefined };
        expect(isPinHidden({ id: 'act_r7_1', label: 'Koume' }, rules, bare)).toBe(false);
    });
});

describe('findPinIcon', () => {
    const iconRules: PinRule[] = [
        { id: 'fairy_wf', match: { at: 'woodfall', labelContains: 'Fairy' }, icon: 'fairy_green' },
        { id: 'fairy', match: { labelContains: 'Fairy' }, icon: 'fairy_pink' },
        { id: 'boss', match: { kind: 'objective', labelContains: 'Boss' }, icon: 'boss_skull' },
    ];
    it.each([
        [
            'specific rule wins by order',
            { id: 'a', label: 'Stray Fairy', locationId: 'woodfall' },
            'fairy_green',
        ],
        ['kind must match', { id: 'b', label: 'Boss Key Chest', kind: 'poi' }, undefined],
        ['kind matches', { id: 'c', label: 'Boss Door', kind: 'objective' }, 'boss_skull'],
        ['no rule', { id: 'd', label: 'Chest' }, undefined],
    ])('%s', (_name, pin, expected) => {
        expect(findPinIcon(pin, iconRules, state)).toBe(expected);
    });
});

describe('PinRuleSchema', () => {
    it.each([
        ['empty match', { id: 'r', match: {}, collectedBy: { has: 'a' } }],
        ['no effect', { id: 'r', match: { label: 'X' } }],
    ])('rejects %s', (_name, bad) => {
        expect(PinRuleSchema.safeParse(bad).success).toBe(false);
    });
});
