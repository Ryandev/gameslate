import { describe, expect, it } from 'vitest';
import { PackDataSchema, packToData, type GamePack } from './pack.js';

const pack: GamePack = {
    id: 'puzzle',
    title: 'A Puzzle',
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
    world: { unitsPerMeter: 1 },
    describeState: () => [],
};

describe('a pack that leaves out the map panel', () => {
    it('keeps panels.map through packToData and the schema', () => {
        const data = packToData({ ...pack, panels: { map: false } });
        expect(data.panels).toEqual({ map: false });
        expect(PackDataSchema.parse(data).panels).toEqual({ map: false });
    });

    it('leaves panels out when the pack declares none', () => {
        expect('panels' in packToData(pack)).toBe(false);
    });

    it('refuses a map value that is not a boolean', () => {
        expect(
            PackDataSchema.safeParse({ ...packToData(pack), panels: { map: 'no' } }).success,
        ).toBe(false);
    });
});
