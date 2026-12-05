import type { CatalogueCounter, CatalogueItem, CatalogueLayout } from '@gameslate/sdk';
import { METER_COUNTERS } from '../../zelda/live.js';

/*
 * Ocarina of Time items the catalogue's conditions and layouts refer to. Ids match what the
 * decoder emits (games/ship-of-harkinian/decode.ts);
 * the pack contract test fails if a condition names an id that isn't declared here.
 */
const stones: CatalogueItem[] = [
    {
        id: 'kokiri_emerald',
        label: "Kokiri's Emerald",
        icon: 'kokiri_emerald',
        short: 'Emerald',
        category: 'quest',
        source: 'Inside the Deku Tree',
    },
    {
        id: 'goron_ruby',
        label: "Goron's Ruby",
        icon: 'goron_ruby',
        short: 'Ruby',
        category: 'quest',
        source: "Dodongo's Cavern",
    },
    {
        id: 'zora_sapphire',
        label: "Zora's Sapphire",
        icon: 'zora_sapphire',
        short: 'Sapphire',
        category: 'quest',
        source: "Inside Jabu-Jabu's Belly",
    },
];

const medallions: CatalogueItem[] = [
    {
        id: 'medallion_light',
        label: 'Light Medallion',
        icon: 'medallion_light',
        short: 'Light',
        category: 'quest',
        source: 'Temple of Time (Rauru)',
    },
    {
        id: 'medallion_forest',
        label: 'Forest Medallion',
        icon: 'medallion_forest',
        short: 'Forest',
        category: 'quest',
        source: 'Forest Temple',
    },
    {
        id: 'medallion_fire',
        label: 'Fire Medallion',
        icon: 'medallion_fire',
        short: 'Fire',
        category: 'quest',
        source: 'Fire Temple',
    },
    {
        id: 'medallion_water',
        label: 'Water Medallion',
        icon: 'medallion_water',
        short: 'Water',
        category: 'quest',
        source: 'Water Temple',
    },
    {
        id: 'medallion_shadow',
        label: 'Shadow Medallion',
        icon: 'medallion_shadow',
        short: 'Shadow',
        category: 'quest',
        source: 'Shadow Temple',
    },
    {
        id: 'medallion_spirit',
        label: 'Spirit Medallion',
        icon: 'medallion_spirit',
        short: 'Spirit',
        category: 'quest',
        source: 'Spirit Temple',
    },
];

export const SONG_IDS = [
    'song_lullaby',
    'song_epona',
    'song_saria',
    'song_sun',
    'song_time',
    'song_storms',
    'song_minuet',
    'song_bolero',
    'song_serenade',
    'song_requiem',
    'song_nocturne',
    'song_prelude',
] as const;

const songNames: Record<(typeof SONG_IDS)[number], string> = {
    song_lullaby: "Zelda's Lullaby",
    song_epona: "Epona's Song",
    song_saria: "Saria's Song",
    song_sun: "Sun's Song",
    song_time: 'Song of Time',
    song_storms: 'Song of Storms',
    song_minuet: 'Minuet of Forest',
    song_bolero: 'Bolero of Fire',
    song_serenade: 'Serenade of Water',
    song_requiem: 'Requiem of Spirit',
    song_nocturne: 'Nocturne of Shadow',
    song_prelude: 'Prelude of Light',
};

const songs: CatalogueItem[] = SONG_IDS.map(id => ({
    id,
    label: songNames[id],
    icon: 'song_note',
    category: 'song',
}));

/** Biggoron trade sequence, in order. Only one is held at a time. */
export const TRADE_SEQUENCE = [
    {
        id: 'pocket_egg',
        label: 'Pocket Egg',
        next: 'Hatch it overnight, then wake someone who oversleeps',
    },
    { id: 'pocket_cucco', label: 'Pocket Cucco', next: 'Show it to the man napping in Kakariko' },
    { id: 'cojiro', label: 'Cojiro', next: 'Take it to a young man in the Lost Woods' },
    { id: 'odd_mushroom', label: 'Odd Mushroom', next: 'Bring it to the potion shop in Kakariko' },
    { id: 'odd_potion', label: 'Odd Potion', next: 'Return to the Lost Woods with the potion' },
    {
        id: 'poachers_saw',
        label: "Poacher's Saw",
        next: 'Give it to the carpenter boss in Gerudo Valley',
    },
    {
        id: 'broken_gorons_sword',
        label: "Broken Goron's Sword",
        next: 'Take it up Death Mountain to Biggoron',
    },
    { id: 'prescription', label: 'Prescription', next: 'Show it to King Zora' },
    { id: 'eyeball_frog', label: 'Eyeball Frog', next: 'Rush it to the Lakeside Laboratory' },
    { id: 'eyedrops', label: 'Eyedrops', next: 'Rush them back to Biggoron' },
    { id: 'claim_check', label: 'Claim Check', next: 'Wait for Biggoron to finish the sword' },
] as const;

const trade: CatalogueItem[] = [
    ...TRADE_SEQUENCE.map(t => ({ id: t.id, label: t.label, icon: t.id, category: 'trade' })),
    {
        id: 'biggoron_sword',
        label: "Biggoron's Sword",
        icon: 'biggoron_sword',
        category: 'equipment',
    },
    { id: 'giants_knife', label: "Giant's Knife", icon: 'biggoron_sword', category: 'equipment' },
];

export const MASK_SHOP = [
    {
        id: 'keaton_mask',
        label: 'Keaton Mask',
        buyer: 'Kakariko gate guard',
        paidFlag: 'paid_keaton_mask',
    },
    {
        id: 'skull_mask',
        label: 'Skull Mask',
        buyer: 'Skull Kid in the Lost Woods',
        paidFlag: 'paid_skull_mask',
    },
    {
        id: 'spooky_mask',
        label: 'Spooky Mask',
        buyer: 'Kakariko Graveyard boy',
        paidFlag: 'paid_spooky_mask',
    },
    {
        id: 'bunny_hood',
        label: 'Bunny Hood',
        buyer: 'Running man in Hyrule Field',
        paidFlag: 'paid_bunny_hood',
    },
    {
        id: 'mask_of_truth',
        label: 'Mask of Truth',
        buyer: 'Yours to keep once every mask is sold',
        paidFlag: 'paid_bunny_hood',
    },
] as const;

export const BONUS_MASKS: CatalogueItem[] = [
    { id: 'goron_mask_oot', label: 'Goron Mask', icon: 'goron_mask_oot', category: 'mask' },
    { id: 'zora_mask_oot', label: 'Zora Mask', icon: 'zora_mask_oot', category: 'mask' },
    { id: 'gerudo_mask', label: 'Gerudo Mask', icon: 'gerudo_mask', category: 'mask' },
];

const masks: CatalogueItem[] = [
    ...MASK_SHOP.map(m => ({
        id: m.id,
        label: m.label,
        icon: m.id,
        category: 'mask',
    })),
    ...BONUS_MASKS,
];

export const SPELLS = [
    { id: 'dins_fire', label: "Din's Fire", where: 'Great Fairy near Hyrule Castle' },
    { id: 'farores_wind', label: "Farore's Wind", where: "Great Fairy at Zora's Fountain" },
    { id: 'nayrus_love', label: "Nayru's Love", where: 'Great Fairy at the Desert Colossus' },
] as const;

const spells: CatalogueItem[] = SPELLS.map(s => ({
    id: s.id,
    label: s.label,
    icon: s.id,
    category: 'spell',
}));

export const items: CatalogueItem[] = [
    ...stones,
    ...medallions,
    ...songs,
    ...trade,
    ...masks,
    ...spells,
];

/** Capacity tiers → display values (z64item.h UpgradeType capacities). */
export const counters: CatalogueCounter[] = [
    { id: 'heartContainers', label: 'Hearts', icon: 'heart_container', max: 20 },
    { id: 'heartPieces', label: 'Pieces of Heart', icon: 'heart_container', max: 4 },
    { id: 'bottlesOwned', label: 'Bottles', icon: 'bottle', max: 4 },
    { id: 'skulltulas', label: 'Gold Skulltulas', icon: 'gold_skulltula', max: 100 },
    { id: 'smallKeys', label: 'Small Keys', icon: 'small_key', role: 'keys' },
    ...METER_COUNTERS,
    { id: 'rupees', label: 'Rupees' },
    {
        id: 'walletTier',
        label: 'Wallet',
        icon: 'adults_wallet',
        display: { '0': '99', '1': '200', '2': '500' },
    },
    {
        id: 'quiverTier',
        label: 'Quiver',
        icon: 'quiver',
        display: { '0': '—', '1': '30', '2': '40', '3': '50' },
    },
    {
        id: 'bombBagTier',
        label: 'Bomb Bag',
        icon: 'bomb_bag',
        display: { '0': '—', '1': '20', '2': '30', '3': '40' },
    },
    {
        id: 'bulletBagTier',
        label: 'Seed Bag',
        icon: 'bullet_bag',
        display: { '0': '—', '1': '30', '2': '40', '3': '50' },
    },
    { id: 'isAdult', label: 'Age', display: { '0': 'Child', '1': 'Adult' } },
];

export const inventoryLayouts: CatalogueLayout[] = [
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
            'bulletBagTier',
        ],
    },
    {
        kind: 'slotGrid',
        id: 'stones',
        title: 'Spiritual Stones',
        columns: 3,
        slots: stones.map(i => i.id),
    },
    {
        kind: 'slotGrid',
        id: 'medallions',
        title: 'Sage Medallions',
        columns: 6,
        slots: medallions.map(i => i.id),
    },
];
