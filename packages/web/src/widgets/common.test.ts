import type { PackData } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { itemsShownElsewhere, makeIconUrl, packHasReference, packOffersPanel } from './common.js';

function pack(over: Partial<PackData> = {}, referenceSections = 0): PackData {
    return {
        id: 'g',
        title: 'G',
        world: { unitsPerMeter: 1 },
        catalogue: {
            items: [],
            counters: [],
            flagSets: [],
            inventoryLayouts: [],
            missions: [],
            collectibles: [],
            reference: Array.from({ length: referenceSections }, (_, i) => ({
                id: `r${i}`,
                title: 'R',
                entries: [],
            })),
            chips: [],
            pinRules: [],
        },
        ...over,
    };
}

describe('packOffersPanel', () => {
    it.each([
        ['map, no pack yet (the waiting state)', undefined, 'map', true],
        ['map, a pack that says nothing', pack(), 'map', true],
        ['map, a pack that keeps it', pack({ panels: { map: true } }), 'map', true],
        ['map, a pack that leaves it out', pack({ panels: { map: false } }), 'map', false],
        ['reference, no pack', undefined, 'reference', false],
        ['reference, no sections', pack(), 'reference', false],
        ['reference, a section', pack({}, 1), 'reference', true],
        ['inventory, map left out', pack({ panels: { map: false } }), 'inventory', true],
        ['chat, no pack', undefined, 'chat', true],
    ] as const)('%s', (_, p, panel, offered) => {
        expect(packOffersPanel(p, panel, false)).toBe(offered);
    });

    /* QUEST-09: a pack whose only Ref is its actor list offers Ref once the notes are built */
    const actorsOnly = pack();
    actorsOnly.catalogue.actorNotes = {
        file: 'notes/enemies.json',
        reference: { id: 'enemies', title: 'Enemies' },
    };
    it.each([
        ['QUEST-09: actor list, notes built', true, true],
        ['QUEST-09: actor list, notes not built', false, false],
    ])('%s', (_, built, offered) => {
        expect(packOffersPanel(actorsOnly, 'reference', built)).toBe(offered);
    });
});

describe('makeIconUrl', () => {
    it("SHELL-05: gives an icon's URL only once it's built, so a tab falls back to the app's", () => {
        const url = makeIconUrl('game', new Set(['dungeon_map']), 'webp');
        expect(url('dungeon_map')).toBe('/local-assets/game/icons/dungeon_map.webp');
        expect(url('kokiri_sword')).toBeNull();
        expect(url(undefined)).toBeNull();
        expect(makeIconUrl(null, new Set(['dungeon_map']), 'webp')('dungeon_map')).toBeNull();
    });

    it("ITEMS-47: names the picture in the game's own image format", () => {
        expect(makeIconUrl('game', new Set(['chainsaw']), 'png')('chainsaw')).toBe(
            '/local-assets/game/icons/chainsaw.png',
        );
    });
});

/* ITEMS-16 */
describe("the items Items' own list leaves out, as another part of the guide shows them", () => {
    it('takes the slot grids, the entries that name an item, and those an item reveals', () => {
        const { catalogue } = packData({
            items: ['sword', 'stone', 'map', 'boots'].map(id => ({ id, label: id })),
            inventoryLayouts: [
                { kind: 'slotGrid', id: 'g', title: 'Items', columns: 3, slots: ['sword'] },
            ],
            reference: [
                {
                    id: 'quest',
                    title: 'Quest',
                    slots: { columns: 3 },
                    entries: [{ id: 'stone-entry', title: 'Stone', item: 'stone' }],
                },
                {
                    id: 'places',
                    title: 'Places',
                    entries: [{ id: 'temple', title: 'Temple', revealWhen: { has: 'map' } }],
                },
            ],
        });
        expect([...itemsShownElsewhere(catalogue)].sort()).toEqual(['map', 'stone', 'sword']);
    });

    it('ITEMS-23: takes every stage of a chain, not only the one drawn first', () => {
        const { catalogue } = packData({
            items: ['sword', 'boots', 'hover_boots'].map(id => ({ id, label: id })),
            inventoryLayouts: [
                {
                    kind: 'slotGrid',
                    id: 'g',
                    title: 'Items',
                    columns: 3,
                    slots: ['sword', { chain: ['boots', 'hover_boots'] }],
                },
            ],
        });
        expect([...itemsShownElsewhere(catalogue)].sort()).toEqual([
            'boots',
            'hover_boots',
            'sword',
        ]);
    });
});

describe('a Ref entry that when hides (QUEST-44, QUEST-45)', () => {
    const hidden = { not: { has: 'pistol' } } as const;
    const withWhen = () =>
        packData({
            items: ['pistol', 'stone', 'map'].map(id => ({ id, label: id })),
            reference: [
                {
                    id: 'quest',
                    title: 'Quest',
                    entries: [
                        { id: 'stone-entry', title: 'Stone', item: 'stone', when: hidden },
                        { id: 'temple', title: 'Temple', revealWhen: { has: 'map' }, when: hidden },
                    ],
                },
            ],
        });
    const held = state({ inventory: ['pistol'] });

    it('QUEST-45: an item named only by a hidden entry is not shown elsewhere', () => {
        const { catalogue } = withWhen();
        expect([...itemsShownElsewhere(catalogue, held)]).toEqual([]);
    });
    it('QUEST-45: it is shown elsewhere while the entry is drawn, or with no state', () => {
        const { catalogue } = withWhen();
        expect([...itemsShownElsewhere(catalogue, state())].sort()).toEqual(['map', 'stone']);
        expect([...itemsShownElsewhere(catalogue, null)].sort()).toEqual(['map', 'stone']);
    });
    it('QUEST-44: the pack offers no Reference when every section is hidden', () => {
        const p = withWhen();
        expect(packHasReference(p, false, held)).toBe(false);
        expect(packOffersPanel(p, 'reference', false, held)).toBe(false);
        expect(packHasReference(p, false, state())).toBe(true);
        expect(packHasReference(p, false, null)).toBe(true);
    });
});
