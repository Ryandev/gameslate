import { describe, expect, it } from 'vitest';
import { packToData, packViewsFor, type GamePack } from './pack.js';
import { PackDataSchema } from './pack-schema.js';
import { noLabelsContext } from '../mission-labels.js';
import type { GameState } from '../types-schema.js';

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
    const catalogue = {
        ...pack.catalogue,
        missions: [
            { id: 'm1', title: 'Star 1', group: 'main' as const, done: { flag: 'a' } },
            { id: 'm2', title: 'Star 2', group: 'main' as const, done: { flag: 'b' } },
        ],
    };
    /* hooks as the build skill writes them: the context defaults for callers without one */
    const titled: GamePack = {
        ...pack,
        catalogue,
        describeState: (_s, c = noLabelsContext(catalogue)) => [
            `act: ${c.missionTitle('m1')}`,
            `next: ${c.missionTitle('m2')}`,
        ],
        ui: {
            statusStrip: (_s, c = noLabelsContext(catalogue)) => ({ label: c.missionTitle('m1') }),
            timelines: (_s, c = noLabelsContext(catalogue)) => [
                { id: 't', title: c.missionTitle('m2'), entries: [] },
            ],
        },
    };

    /* the AI hears the title the Missions panel shows */
    it("gives the pack's code the extracted titles, the catalogue's where none was extracted", () => {
        const views = packViewsFor(titled, state, { m1: 'Lantern Peak Climb' });
        expect(views.facts).toEqual(['act: Lantern Peak Climb', 'next: Star 2']);
        expect(views.statusStrip).toEqual({ label: 'Lantern Peak Climb' });
        expect(views.timelines[0]?.title).toBe('Star 2');
    });

    it('uses the catalogue titles before any build', () => {
        expect(packViewsFor(titled, state, {}).facts).toEqual(['act: Star 1', 'next: Star 2']);
    });

    it('refuses labels for a mission the pack does not have', () => {
        expect(() => packViewsFor(titled, state, { m9: 'x' })).toThrow(/m9/);
    });

    /* sdk 0.3.31 is a patch: a plugin's tests written before it must still compile and pass */
    it('still takes the calls a plugin made before 0.3.31', () => {
        expect(packViewsFor(titled, state).facts).toEqual(['act: Star 1', 'next: Star 2']);
        expect(titled.describeState?.(state)).toEqual(['act: Star 1', 'next: Star 2']);
        expect(titled.ui?.statusStrip?.(state)).toEqual({ label: 'Star 1' });
    });

    it('still runs a pack whose describeState takes only the state', () => {
        const old: GamePack = { ...pack, describeState: s => [s.locationId] };
        expect(packViewsFor(old, state, {}).facts).toEqual(['here']);
    });
});

describe("a pack's theme", () => {
    const theme = {
        colors: {
            accent: '#2f6b3a',
            appBg: '#0b0f0d',
            trim: '#c9a23a',
            pageTop: '#dcc88c',
            cursor: '#ffe14a',
            highlight: '#ff7a6b',
            pageBottom: '#947b43',
        },
        logo: 'game_logo',
        headingFont: 'cinzel' as const,
        frame: 'page' as const,
        nav: 'plates' as const,
        tabTitles: { inventory: 'Items', reference: 'Quest' },
        tabIcons: { map: 'dungeon_map', chat: 'bottle_fairy' },
    };

    it('keeps the theme through packToData and the schema', () => {
        const data = packToData({ ...pack, theme });
        expect(PackDataSchema.parse(data).theme).toEqual(theme);
    });

    it('THEME-08: takes a slot colour with its ink', () => {
        const slots = { colors: { slotBg: '#a69c95', slotInk: '#120605' } };
        expect(PackDataSchema.parse({ ...packToData(pack), theme: slots }).theme).toEqual(slots);
    });

    it.each([
        ['a colour that is not #rrggbb', { colors: { accent: 'green' } }],
        ['a short hex colour', { colors: { accent: '#2f6' } }],
        ['a role the shell has no variable for', { colors: { glow: '#ffffff' } }],
        ['an empty logo id', { logo: '' }],
        ['a heading font the app does not bundle', { headingFont: 'papyrus' }],
        ['a frame it has no style for', { frame: 'gilded' }],
        ['an icon for a tab the app has not got', { tabIcons: { settings: 'cog' } }],
        ['a navigation it has no style for', { nav: 'carousel' }],
        ['an empty panel title', { tabTitles: { map: '' } }],
        ['a panel title too long for its plate', { tabTitles: { map: 'x'.repeat(25) } }],
        ['a page colour that is not #rrggbb', { colors: { pageTop: 'gold' } }],
        ['a cursor colour that is not #rrggbb', { colors: { cursor: 'yellow' } }],
        /* THEME-08 */
        ['a slot colour without its ink', { colors: { slotBg: '#a69c95' } }],
        ['a slot ink without its colour', { colors: { slotInk: '#120605' } }],
    ])('refuses %s', (_, bad) => {
        expect(PackDataSchema.safeParse({ ...packToData(pack), theme: bad }).success).toBe(false);
    });
});
