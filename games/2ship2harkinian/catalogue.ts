import type {
    Catalogue,
    CatalogueCounter,
    CatalogueItem,
    CatalogueMission,
    ReferenceSection,
} from '@gameslate/sdk';
import {
    MM_BOSS_REMAINS,
    MM_GREAT_FAIRY_FOUNTAINS,
    MM_MASK_GUIDE,
    MM_OCARINA_SONGS,
    MM_OWL_STATUES,
    MM_PAUSE_MASK_GRID_24,
    MM_QUICK_REFERENCE_CARDS,
} from './schedule.js';
import { chips, EQUIPMENT, pinRules } from './pins.js';
import { METER_COUNTERS } from '../zelda/live.js';

/* "Mask of Truth" → "Truth", "Postman's Hat" → "Postman": the slot shows the distinguishing word. */
export function shortMaskName(name: string): string {
    return name.replace(/^Mask of (the )?/i, '').replace(/('s)?\s*(Mask|Hat|Hood)$/i, '');
}

const masks: CatalogueItem[] = MM_PAUSE_MASK_GRID_24.map(id => {
    const g = MM_MASK_GUIDE[id];
    return {
        id,
        label: g?.name ?? id,
        icon: id,
        category: g?.category === 'transformation' ? 'form' : 'mask',
        short: shortMaskName(g?.name ?? id),
        ...(g ? { source: `${g.region} · ${g.timing}. ${g.hint}` } : {}),
    };
});

const remains: CatalogueItem[] = MM_BOSS_REMAINS.map(r => ({
    id: r.id,
    label: r.name,
    icon: r.id,
    category: 'quest',
    source: `${r.temple} Temple`,
}));

/* Songs plus the two time variants, which unlock with the Song of Time. */
const songIds = [...new Set(MM_OCARINA_SONGS.map(s => s.unlockedBy ?? s.id))];
const songs: CatalogueItem[] = songIds.map(id => ({
    id,
    label: MM_OCARINA_SONGS.find(s => s.id === id)?.name ?? id,
    icon: 'song_note',
    category: 'song',
}));

export const items: CatalogueItem[] = [
    ...EQUIPMENT,
    ...masks,
    ...remains,
    ...songs,
    { id: 'ocarina_of_time', label: 'Ocarina of Time', icon: 'ocarina_of_time', category: 'item' },
];

const tier = (values: string[]) => Object.fromEntries(values.map((v, i) => [String(i), v]));

export const counters: CatalogueCounter[] = [
    { id: 'heartContainers', label: 'Hearts', icon: 'heart_piece', max: 20 },
    { id: 'heartPieces', label: 'Pieces of Heart', icon: 'heart_piece', max: 4 },
    { id: 'bottlesOwned', label: 'Bottles', icon: 'bottle', max: 6 },
    {
        id: 'walletTier',
        label: 'Wallet',
        icon: 'adults_wallet',
        display: tier(['99', '200', '500']),
    },
    {
        id: 'quiverTier',
        label: 'Quiver',
        icon: 'heros_bow',
        display: tier(['—', '30', '40', '50']),
    },
    {
        id: 'bombBagTier',
        label: 'Bomb Bag',
        icon: 'bomb_bag',
        display: tier(['—', '20', '30', '40']),
    },
    { id: 'strayFairies', label: 'Stray Fairies', max: 15 },
    { id: 'smallKeys', label: 'Small Keys', icon: 'small_key', role: 'keys' },
    ...METER_COUNTERS,
    { id: 'rupees', label: 'Rupees' },
    { id: 'swampSkulltulas', label: 'Swamp Spider House', icon: 'gold_skulltula', max: 30 },
    { id: 'oceanSkulltulas', label: 'Oceanside Spider House', icon: 'gold_skulltula', max: 30 },
    { id: 'fairiesWoodfall', label: 'Woodfall Fairies', max: 15 },
    { id: 'fairiesSnowhead', label: 'Snowhead Fairies', max: 15 },
    { id: 'fairiesGreatBay', label: 'Great Bay Fairies', max: 15 },
    { id: 'fairiesStoneTower', label: 'Stone Tower Fairies', max: 15 },
    { id: 'clockMinutes', label: 'Clock' },
];

/* Main-story chapters share a group and section; each is a plain mission otherwise. */
const chapter = (m: Omit<CatalogueMission, 'group' | 'section'>): CatalogueMission => ({
    ...m,
    group: 'main',
    section: 'Main Story',
});

const missions: CatalogueMission[] = [
    chapter({
        id: 'prologue',
        title: 'Reclaim the Ocarina of Time',
        detail: 'Clock Town · First Cycle',
        done: { has: 'ocarina_of_time' },
        ask: 'How do I reclaim the Ocarina of Time from Skull Kid?',
    }),
    chapter({
        id: 'woodfall',
        title: 'Southern Swamp & Woodfall Temple',
        detail: "Woodfall · Odolwa's Remains",
        done: { has: 'remains_odolwa' },
        steps: [
            {
                id: 'sonata',
                label: 'Learn the Sonata of Awakening (rescue the Deku Princess)',
                done: { has: 'song_sonata' },
            },
            {
                id: 'odolwa',
                label: 'Clear Woodfall Temple and defeat Odolwa',
                done: { has: 'remains_odolwa' },
            },
        ],
        ask: 'What should I do next to free the first Giant in Woodfall?',
    }),
    chapter({
        id: 'snowhead',
        title: 'Mountain Village & Snowhead Temple',
        detail: "Snowhead · Goht's Remains",
        done: { has: 'remains_goht' },
        steps: [
            {
                id: 'lullaby',
                label: "Learn the Goron Lullaby (Goron Elder's son)",
                done: { has: 'song_goron_lullaby' },
            },
            {
                id: 'goht',
                label: 'Clear Snowhead Temple and defeat Goht',
                done: { has: 'remains_goht' },
            },
        ],
        ask: 'What should I do next in Snowhead?',
    }),
    chapter({
        id: 'great_bay',
        title: 'Great Bay Coast & Great Bay Temple',
        detail: "Great Bay · Gyorg's Remains",
        done: { has: 'remains_gyorg' },
        steps: [
            {
                id: 'bossa_nova',
                label: 'Learn the New Wave Bossa Nova (rescue the 7 Zora Eggs)',
                done: { has: 'song_bossa_nova' },
            },
            {
                id: 'gyorg',
                label: 'Clear Great Bay Temple and defeat Gyorg',
                done: { has: 'remains_gyorg' },
            },
        ],
        ask: 'What should I do next at Great Bay?',
    }),
    chapter({
        id: 'ikana',
        title: 'Ikana Canyon & Stone Tower Temple',
        detail: "Ikana · Twinmold's Remains",
        done: { has: 'remains_twinmold' },
        steps: [
            {
                id: 'elegy',
                label: 'Learn the Elegy of Emptiness (Ancient Castle of Ikana)',
                done: { has: 'song_elegy' },
            },
            {
                id: 'twinmold',
                label: 'Clear Stone Tower Temple and defeat Twinmold',
                done: { has: 'remains_twinmold' },
            },
        ],
        ask: 'What should I do next in Ikana?',
    }),
    {
        id: 'moon',
        title: 'Summon the Four Giants',
        group: 'main',
        section: 'Main Story',
        detail: 'Clock Tower Rooftop · Midnight Day 3',
        done: { flag: 'game_complete' },
        availableWhen: { all: MM_BOSS_REMAINS.map(r => ({ has: r.id })) },
        ask: 'All four Giants are free. What do I do on the Clock Tower at the end of the third day?',
    },
    ...MM_GREAT_FAIRY_FOUNTAINS.map((f): CatalogueMission => ({
        id: `fairy_${f.id}`,
        title: f.reward,
        group: 'side',
        section: 'Great Fairy Fountains',
        detail: f.temple,
        done: f.statKey ? { counter: f.statKey, gte: f.target } : { has: 'great_fairys_mask' },
        ...(f.statKey ? { progress: { counter: f.statKey, target: f.target } } : {}),
        ask: `How do I return all the Stray Fairies for the ${f.temple} Great Fairy?`,
    })),
    {
        id: 'spider_swamp',
        title: 'Mask of Truth',
        group: 'side',
        section: 'Spider Houses',
        detail: 'Swamp Spider House · 30 Gold Skulltulas',
        done: { any: [{ counter: 'swampSkulltulas', gte: 30 }, { has: 'mask_of_truth' }] },
        progress: { counter: 'swampSkulltulas', target: 30 },
        ask: 'Where are the Gold Skulltulas I still need in the Swamp Spider House?',
    },
    {
        id: 'spider_ocean',
        title: "Giant's Wallet",
        group: 'side',
        section: 'Spider Houses',
        detail: 'Oceanside Spider House · 30 Gold Skulltulas (claim on Day 1)',
        done: {
            any: [
                { counter: 'oceanSkulltulas', gte: 30 },
                { counter: 'walletTier', gte: 2 },
            ],
        },
        progress: { counter: 'oceanSkulltulas', target: 30 },
        ask: 'Where are the Gold Skulltulas I still need in the Oceanside Spider House?',
    },
];

const songEntry = (s: (typeof MM_OCARINA_SONGS)[number]) => ({
    id: s.id,
    title: s.name,
    sequence: s.notes.map(n => n.toLowerCase()),
    notes: [s.effect],
    ...(s.unlockedBy ? { badge: 'Time variant' } : {}),
    revealWhen: { has: s.unlockedBy ?? s.id },
});

const reference: ReferenceSection[] = [
    {
        id: 'songs_utility',
        title: 'Time & Utility Melodies',
        defaultOpen: true,
        entries: MM_OCARINA_SONGS.filter(s => s.category === 'utility').map(songEntry),
    },
    {
        id: 'songs_story',
        title: 'Temple Awakening & Story',
        entries: MM_OCARINA_SONGS.filter(s => s.category === 'story').map(songEntry),
    },
    ...MM_QUICK_REFERENCE_CARDS.map(card => ({
        id: card.id,
        title: card.title,
        badge: card.badge,
        entries: [{ id: `${card.id}_rows`, title: card.title, rows: card.rows }],
    })),
];

export const catalogue: Catalogue = {
    variants: [
        { id: 'vanilla', label: 'Vanilla' },
        { id: 'randomizer', label: 'Randomizer', shuffled: true },
    ],
    items,
    counters,
    flagSets: ['owls'],
    inventoryLayouts: [
        {
            kind: 'counters',
            id: 'capacity',
            title: 'Hearts, Bottles & Capacity',
            counters: [
                'heartPieces',
                'heartContainers',
                'bottlesOwned',
                'walletTier',
                'quiverTier',
                'bombBagTier',
            ],
        },
        {
            kind: 'slotGrid',
            id: 'masks',
            title: 'Masks',
            columns: 6,
            slots: [...MM_PAUSE_MASK_GRID_24],
        },
        {
            kind: 'slotGrid',
            id: 'remains',
            title: 'Boss Remains',
            columns: 4,
            slots: MM_BOSS_REMAINS.map(r => r.id),
        },
    ],
    missions,
    collectibles: [
        {
            id: 'owl_statues',
            title: 'Owl Statues',
            noun: 'Owl Statue',
            icon: 'owl_statue',
            entries: MM_OWL_STATUES.map(o => ({
                id: `owl_${o.locationId}`,
                name: `${o.name} Owl Statue`,
                locationId: o.locationId,
                collectedBy: { bit: { set: 'owls', index: o.bit >> 3, mask: 1 << (o.bit & 7) } },
            })),
        },
    ],
    reference,
    chips,
    pinRules,
};
