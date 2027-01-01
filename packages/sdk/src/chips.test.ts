import { describe, expect, it } from 'vitest';
import type { Catalogue } from './catalogue/catalogue-schema.js';
import { fillChipText, getActiveChips } from './chips.js';
import type { GameState } from './types-schema.js';

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'woodfall_temple',
    position: null,
    inventory: ['pocket_egg'],
    objectives: {},
    flags: {},
    counters: { strayFairies: 7 },
};

const emptyCatalogue: Catalogue = {
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [],
    pinRules: [],
    chips: [],
};

describe('fillChipText', () => {
    const vars = { location: 'Woodfall Temple', difficulty: 'Day 1' };
    it.each([
        ['location', 'Secrets in {location}', 'Secrets in Woodfall Temple'],
        ['difficulty', 'Events on {difficulty}', 'Events on Day 1'],
        ['counter', 'Fairies ({counter:strayFairies}/15)', 'Fairies (7/15)'],
        ['no placeholders', 'Where next?', 'Where next?'],
    ])('%s', (_name, text, expected) => {
        expect(fillChipText(text, vars, state)).toBe(expected);
    });

    it('returns null when a value is missing rather than printing it', () => {
        expect(fillChipText('On {difficulty}', { location: 'X' }, state)).toBeNull();
        expect(fillChipText('{counter:magic}', vars, state)).toBeNull();
    });
});

describe('fillChipText with durations', () => {
    const counters = [
        { id: 'record', label: 'Record', format: 'duration' as const },
        { id: 'laps', label: 'Laps' },
    ];
    const raced = { ...state, counters: { record: 83_456, laps: 3 } };
    it('ITEMS-78: a long time reads in hours in chip text', () => {
        const long = { ...state, counters: { record: 26_943_200, laps: 3 } };
        expect(fillChipText('Played {counter:record}', { location: 'X' }, long, counters)).toBe(
            'Played 7h 29m 03s',
        );
    });
    it('ITEMS-99: a playtime counter reads as time played in chip text', () => {
        const played = [{ id: 'played', label: 'Play Time', format: 'playtime' as const }];
        const now = { ...state, counters: { played: 511_983 } };
        expect(fillChipText('Played {counter:played}', { location: 'X' }, now, played)).toBe(
            'Played 8m 31s',
        );
    });
    it('fills a duration counter as a time and other counters as numbers', () => {
        expect(
            fillChipText(
                'Beat {counter:record} in {counter:laps} laps',
                { location: 'X' },
                raced,
                counters,
            ),
        ).toBe(`Beat 1'23"456 in 3 laps`);
    });
    it('fills a percent counter as its card shows it, not its raw value', () => {
        const fuel = [{ id: 'fuel', label: 'Fuel', format: 'percent' as const, max: 20_224 }];
        expect(
            fillChipText(
                'Fuel at {counter:fuel}',
                { location: 'X' },
                { ...state, counters: { fuel: 5056 } },
                fuel,
            ),
        ).toBe('Fuel at 25%');
    });
    it("drops the chip when a percent counter's max is unread", () => {
        const fuel = [{ id: 'fuel', label: 'Fuel', format: 'percent' as const, max: 'fuelMax' }];
        expect(
            fillChipText(
                '{counter:fuel}',
                { location: 'X' },
                { ...state, counters: { fuel: 1 } },
                fuel,
            ),
        ).toBeNull();
    });
    it("drops the chip when a duration isn't whole milliseconds", () => {
        expect(
            fillChipText(
                'Beat {counter:record}',
                { location: 'X' },
                { ...state, counters: { record: 16.5 } },
                counters,
            ),
        ).toBeNull();
    });
    it('fills from the catalogue in getActiveChips', () => {
        const chips = getActiveChips(
            {
                ...emptyCatalogue,
                counters,
                chips: [
                    { id: 'beat', label: 'Beat it', prompt: 'How do I beat {counter:record}?' },
                ],
            },
            raced,
            { location: 'X' },
        );
        expect(chips[0]?.prompt).toBe(`How do I beat 1'23"456?`);
    });
});

describe('getActiveChips', () => {
    const catalogue: Catalogue = {
        items: [{ id: 'pocket_egg', label: 'Pocket Egg', category: 'trade' }],
        counters: [{ id: 'strayFairies', label: 'Stray Fairies' }],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        pinRules: [],
        chips: [
            { id: 'egg', label: 'Egg', prompt: 'Egg at {location}?', when: { has: 'pocket_egg' } },
            { id: 'cucco', label: 'Cucco', prompt: 'Cucco?', when: { has: 'pocket_cucco' } },
            { id: 'phase', label: 'On {difficulty}', prompt: 'What happens on {difficulty}?' },
            { id: 'always', label: 'Where next?', prompt: 'Where next from {location}?' },
        ],
    };

    it('keeps met chips in order, fills them, and drops ones with missing values', () => {
        expect(getActiveChips(catalogue, state, { location: 'Woodfall Temple' })).toEqual([
            { id: 'egg', label: 'Egg', prompt: 'Egg at Woodfall Temple?' },
            { id: 'always', label: 'Where next?', prompt: 'Where next from Woodfall Temple?' },
        ]);
    });
});
