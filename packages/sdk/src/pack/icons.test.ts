import { describe, expect, it } from 'vitest';
import type { PackData } from './pack-schema.js';
import { iconUse, showsGamePictures } from './icons.js';

const bare: PackData = {
    id: 'g',
    title: 'G',
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [{ id: 'sword', label: 'Sword' }],
        counters: [{ id: 'hp', label: 'HP' }],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
};

describe('iconUse', () => {
    it('lists which picture each tab, counter and item shows', () => {
        const pack: PackData = {
            ...bare,
            theme: { logo: 'logo', tabIcons: { map: 'map_tab' } },
            catalogue: {
                ...bare.catalogue,
                items: [
                    { id: 'sword', label: 'Sword', icon: 'sword_icon' },
                    { id: 'key', label: 'Key' },
                ],
                counters: [{ id: 'hp', label: 'HP', icon: 'heart' }],
            },
        };
        expect(iconUse(pack)).toEqual({
            logo: 'logo',
            tabs: { map: 'map_tab' },
            counters: { hp: 'heart' },
            items: { sword: 'sword_icon' },
            referenceEntries: {},
            manual: {},
            heldCells: {},
            pins: {},
        });
        expect(showsGamePictures(pack)).toBe(true);
    });

    it.each<[string, PackData, boolean]>([
        ['nothing', bare, false],
        ['a logo', { ...bare, theme: { logo: 'logo' } }, true],
        ['a tab icon', { ...bare, theme: { tabIcons: { chat: 'c' } } }, true],
        [
            'a counter icon',
            {
                ...bare,
                catalogue: { ...bare.catalogue, counters: [{ id: 'hp', label: 'HP', icon: 'h' }] },
            },
            true,
        ],
        [
            'an item icon',
            {
                ...bare,
                catalogue: { ...bare.catalogue, items: [{ id: 's', label: 'S', icon: 's' }] },
            },
            true,
        ],
        [
            "a counter row's held cell icon",
            {
                ...bare,
                catalogue: {
                    ...bare.catalogue,
                    counterRow: [
                        {
                            kind: 'held',
                            id: 'boss_key',
                            label: 'Boss Key',
                            icon: 'bk',
                            held: { flag: 'bk' },
                        },
                    ],
                },
            },
            true,
        ],
        [
            "a counter row's held cell without one",
            {
                ...bare,
                catalogue: {
                    ...bare.catalogue,
                    counterRow: [
                        { kind: 'held', id: 'boss_key', label: 'Boss Key', held: { flag: 'bk' } },
                    ],
                },
            },
            false,
        ],
        [
            "a pin rule's icon",
            {
                ...bare,
                catalogue: {
                    ...bare.catalogue,
                    pinRules: [{ id: 'chests', match: { kind: 'poi' }, icon: 'chest' }],
                },
            },
            true,
        ],
        [
            "a collectible set's icon (not drawn)",
            {
                ...bare,
                catalogue: {
                    ...bare.catalogue,
                    collectibles: [
                        { id: 'gs', title: 'Skulltulas', noun: 'Skulltula', icon: 'gs' },
                    ],
                },
            },
            false,
        ],
        [
            "QUEST-08: a Ref entry's own icon",
            {
                ...bare,
                catalogue: {
                    ...bare.catalogue,
                    reference: [
                        {
                            id: 'sec',
                            title: 'Sec',
                            entries: [{ id: 'gs', title: 'Gold Skulltulas', icon: 'gs_token' }],
                        },
                    ],
                },
            },
            true,
        ],
        ['only theme colours', { ...bare, theme: { colors: { accent: '#ffd23f' } } }, false],
    ])("a pack with %s: shows the game's pictures (case %#)", (_, pack, shows) => {
        expect(showsGamePictures(pack)).toBe(shows);
    });
});

describe("QUEST-08: a Ref entry's icon", () => {
    it("counts an entry's own icon, and not one its item's picture wins over", () => {
        const pack: PackData = {
            ...bare,
            catalogue: {
                ...bare.catalogue,
                reference: [
                    {
                        id: 'sec',
                        title: 'Sec',
                        entries: [
                            { id: 'gs', title: 'Gold Skulltulas', icon: 'gs_token' },
                            { id: 'sw', title: 'Sword', item: 'sword', icon: 'unused' },
                            { id: 'plain', title: 'Plain' },
                        ],
                    },
                ],
            },
        };
        expect(iconUse(pack).referenceEntries).toEqual({ 'sec/gs': 'gs_token' });
    });
});

describe('REFMAN-18: the manual names pictures of the game', () => {
    it('counts the logo, a picture and a callout icon, by where they are', () => {
        const pack: PackData = {
            ...bare,
            catalogue: {
                ...bare.catalogue,
                manual: {
                    logo: 'moon',
                    sections: [
                        {
                            id: 'hud',
                            title: 'On screen',
                            kind: 'onScreen',
                            picture: 'hud_pic',
                            callouts: [
                                { label: 'A', text: 'a', at: [0.1, 0.1], icon: 'heart' },
                                { label: 'B', text: 'b', at: [0.6, 0.6] },
                            ],
                        },
                    ],
                },
            },
        };
        expect(iconUse(pack).manual).toEqual({
            logo: 'moon',
            hud: 'hud_pic',
            'hud/1': 'heart',
        });
        expect(showsGamePictures(pack)).toBe(true);
        expect(iconUse(bare).manual).toEqual({});
    });
});
