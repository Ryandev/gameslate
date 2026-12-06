import { describe, expect, it } from 'vitest';
import { PackDataSchema, packToData, packViewsFor, type GamePack } from './pack.js';
import type { GameState } from './types.js';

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

describe('packViewsFor', () => {
    const state: GameState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'here',
        position: null,
        inventory: [],
        objectives: {},
        flags: {},
    };
    const titled: GamePack = {
        ...pack,
        catalogue: {
            ...pack.catalogue,
            missions: [
                { id: 'm1', title: 'Star 1', group: 'main', done: { flag: 'a' } },
                { id: 'm2', title: 'Star 2', group: 'main', done: { flag: 'b' } },
            ],
        },
        describeState: (_s, c) => [`act: ${c.missionTitle('m1')}`, `next: ${c.missionTitle('m2')}`],
        ui: {
            statusStrip: (_s, c) => ({ label: c.missionTitle('m1') }),
            timelines: (_s, c) => [{ id: 't', title: c.missionTitle('m2'), entries: [] }],
        },
    };

    /* the AI hears the title the Missions panel shows */
    it("gives the pack's code the extracted titles, the catalogue's where none was extracted", () => {
        const views = packViewsFor(titled, state, { m1: 'Big Bob-omb on the Summit' });
        expect(views.facts).toEqual(['act: Big Bob-omb on the Summit', 'next: Star 2']);
        expect(views.statusStrip).toEqual({ label: 'Big Bob-omb on the Summit' });
        expect(views.timelines[0]?.title).toBe('Star 2');
    });

    it('uses the catalogue titles before any build', () => {
        expect(packViewsFor(titled, state, {}).facts).toEqual(['act: Star 1', 'next: Star 2']);
    });

    it('refuses labels for a mission the pack does not have', () => {
        expect(() => packViewsFor(titled, state, { m9: 'x' })).toThrow(/m9/);
    });

    it('still runs a pack whose describeState takes only the state', () => {
        const old: GamePack = { ...pack, describeState: s => [s.locationId] };
        expect(packViewsFor(old, state, {}).facts).toEqual(['here']);
    });
});
