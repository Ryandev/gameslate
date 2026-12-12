import { describe, expect, it } from 'vitest';
import type { PackData } from './pack.js';
import { iconUse, showsGamePictures } from './pack-icons.js';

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
        ['only theme colours', { ...bare, theme: { colors: { accent: '#ffd23f' } } }, false],
    ])("a pack with %s: shows the game's pictures (case %#)", (_, pack, shows) => {
        expect(showsGamePictures(pack)).toBe(shows);
    });
});
