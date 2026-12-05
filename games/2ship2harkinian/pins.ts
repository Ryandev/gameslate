import type { CatalogueChip, PinRule } from '@gameslate/sdk';
import type { ChestItem } from '../zelda/chests.js';
import { chestItemRules, DUNGEON_ITEM_RULES, equipmentItems } from '../zelda/chests.js';
import { ZELDA_ICON_RULES } from '../zelda/icons.js';
import { MM_OWL_STATUES } from './data/masks.js';

/* Majora's Mask map pin rules: what each registry pin's status depends on. */

const CLOCK_TOWN = [
    'south_clock_town',
    'north_clock_town',
    'east_clock_town',
    'west_clock_town',
    'laundry_pool',
    'before_clock_town',
];

/* Each temple's 15 Stray Fairies are counted separately by the save. */
/* [location, counter, fairy icon colour] */
const TEMPLE_FAIRY_COUNTER: Array<[string, string, string]> = [
    ['woodfall_temple', 'fairiesWoodfall', 'stray_fairy_woodfall'],
    ['snowhead_temple', 'fairiesSnowhead', 'stray_fairy_snowhead'],
    ['great_bay_temple', 'fairiesGreatBay', 'stray_fairy_great_bay'],
    ['stone_tower_temple', 'fairiesStoneTower', 'stray_fairy_stone_tower'],
    ['stone_tower_temple_inverted', 'fairiesStoneTower', 'stray_fairy_stone_tower'],
];
export const TEMPLES = TEMPLE_FAIRY_COUNTER.map(([at]) => at);

const SPIDER_HOUSES: Array<[string, string]> = [
    ['swamp_spider_house', 'swampSkulltulas'],
    ['oceanside_spider_house', 'oceanSkulltulas'],
];

const CHEST_ITEMS: ChestItem[] = [
    { chest: "Hero's Bow Chest", items: ['heros_bow'] },
    { chest: 'Hookshot Chest', items: ['hookshot'] },
    { chest: 'Lens of Truth Chest', items: ['lens_of_truth'] },
    { chest: 'Mirror Shield Chest', items: ['mirror_shield'] },
    { chest: 'Kokiri Sword Chest', items: ['kokiri_sword'] },
    { chest: 'Fire Arrow Chest', items: ['fire_arrows'] },
    { chest: 'Ice Arrow Chest', items: ['ice_arrows'] },
    { chest: 'Light Arrow Chest', items: ['light_arrows'] },
    { chest: "Captain's Hat Chest", items: ['captains_hat'] },
    { chest: "Giant's Mask Chest", items: ['giants_mask'] },
];

export const EQUIPMENT = equipmentItems({
    boss_key: 'Boss Key',
    dungeon_map: 'Dungeon Map',
    compass: 'Compass',
    heros_bow: "Hero's Bow",
    hookshot: 'Hookshot',
    lens_of_truth: 'Lens of Truth',
    mirror_shield: 'Mirror Shield',
    kokiri_sword: 'Kokiri Sword',
    fire_arrows: 'Fire Arrows',
    ice_arrows: 'Ice Arrows',
    light_arrows: 'Light Arrows',
});

/*
 * Woods of Mystery: Koume and the monkeys move room each day (rooms 7 / 3 / 5 on days 1 / 2 / 3);
 * pin ids carry the room as `act_r<room>_`. Kotake isn't in the woods on day 1.
 */
const WOM = 'woods_of_mystery';
const DAY_PHASES = (day: 1 | 2 | 3) => [
    { difficulty: `day_${day}` },
    { difficulty: `night_${day}` },
];
const WOM_ROOM_BY_DAY: Array<[1 | 2 | 3, number]> = [
    [1, 7],
    [2, 3],
    [3, 5],
];

function woodsOfMysteryRules(): PinRule[] {
    const byRoom = WOM_ROOM_BY_DAY.map(([day, room]) => ({
        id: `wom_room${room}_npcs`,
        match: { at: WOM, ids: [`act_r${room}_1`, `act_r${room}_5`, `act_r${room}_6`] },
        hiddenWhen: { not: { any: DAY_PHASES(day) } },
    }));
    return [
        ...byRoom,
        {
            id: 'wom_koume_saved',
            match: { at: WOM, label: 'Koume' },
            hiddenWhen: { flag: 'saved_koume' },
        },
        {
            id: 'wom_kotake_day1',
            match: { at: WOM, label: 'Kotake' },
            hiddenWhen: { any: DAY_PHASES(1) },
        },
    ];
}

export const pinRules: PinRule[] = [
    ...MM_OWL_STATUES.map(o => ({
        id: `owl_${o.locationId}`,
        match: { at: o.locationId, label: 'Owl Statue' },
        collectedBy: { bit: { set: 'owls', index: o.bit >> 3, mask: 1 << (o.bit & 7) } },
    })),
    ...CLOCK_TOWN.map(at => ({
        id: `fairy_${at}`,
        match: { at, labelContains: 'Stray Fairy' },
        collectedBy: { flag: 'clock_town_fairy' },
        /* no Clock Town fairy icon is extracted; the Woodfall one is the closest match */
        icon: 'stray_fairy_woodfall',
    })),
    ...TEMPLE_FAIRY_COUNTER.map(([at, counter, icon]) => ({
        id: `fairies_${at}`,
        match: { at, labelContains: 'Stray Fairy' },
        collectedBy: { counter, gte: 15 },
        icon,
    })),
    ...SPIDER_HOUSES.map(([at, counter]) => ({
        id: `skulltulas_${at}`,
        match: { at, labelContains: 'Skulltula' },
        collectedBy: { counter, gte: 30 },
    })),
    ...DUNGEON_ITEM_RULES,
    ...chestItemRules(CHEST_ITEMS),
    ...woodsOfMysteryRules(),
    ...ZELDA_ICON_RULES,
];

export const chips: CatalogueChip[] = [
    {
        id: 'stray_fairies',
        label: 'Stray Fairies ({counter:strayFairies}/15)',
        prompt: 'Which Stray Fairies in {location} are near me or reachable with my current items?',
        when: { all: [{ counter: 'strayFairies', lte: 14 }, { any: TEMPLES.map(at => ({ at })) }] },
    },
    {
        id: 'schedule',
        label: 'Events on {difficulty}',
        prompt: "What Bombers' Notebook events, side quests or mask rewards happen on {difficulty} around {location} that I can do right now?",
    },
    {
        id: 'where_next',
        label: 'Where should I head next?',
        prompt: 'Based on my masks, songs and freed Giants, where should my main path lead next from {location}?',
    },
];
