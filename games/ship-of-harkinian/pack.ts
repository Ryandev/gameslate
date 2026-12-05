import type { Catalogue, CatalogueChip, CollectibleSet, GamePack, GameState } from '@gameslate/sdk';
import { readCounter } from '@gameslate/sdk';
import { chestItemRules, DUNGEON_ITEM_RULES } from '../zelda/chests.js';
import { ZELDA_ICON_RULES } from '../zelda/icons.js';
import { counters, inventoryLayouts, items, TRADE_SEQUENCE } from './catalogue/items.js';
import { missions } from './catalogue/missions.js';
import { reference } from './catalogue/reference.js';
import { CHEST_ITEMS, EQUIPMENT } from './catalogue/chests.js';

/*
 * Ship of Harkinian (Ocarina of Time). Checklist entries come from check-notes.json, which
 * tools/after-extract.ts builds on the player's PC (after `gameslate extract-assets oot`) from SoH's own data (never committed,
 * .claude/rules/data-licensing.md).
 */
const LOCAL_NOTES = 'check-notes.json';

const collectibles: CollectibleSet[] = [
    {
        id: 'gold_skulltulas',
        title: 'Gold Skulltulas',
        noun: 'Gold Skulltula',
        icon: 'gold_skulltula',
        counter: 'skulltulas',
        localSource: { file: LOCAL_NOTES, key: 'collectibleSets.gs' },
    },
    {
        id: 'pieces_of_heart',
        title: 'Pieces of Heart',
        noun: 'Piece of Heart',
        icon: 'heart_container',
        counter: 'heartPieces',
        localSource: { file: LOCAL_NOTES, key: 'collectibleSets.hearts' },
    },
    {
        id: 'chests',
        title: 'Chests',
        noun: 'chest',
        localSource: { file: LOCAL_NOTES, key: 'collectibleSets.chests' },
    },
];

/* Only one adult trade item is held at a time, so at most one trade chip shows. */
const chips: CatalogueChip[] = [
    ...TRADE_SEQUENCE.map(t => ({
        id: `trade_${t.id}`,
        label: `Where does the ${t.label} go?`,
        prompt: `I'm holding the ${t.label} in the Biggoron trade sequence. Where do I take it next from {location}, and is there a time limit?`,
        when: { has: t.id },
    })),
    ...(['adult', 'child'] as const).map(age => ({
        id: `where_next_${age}`,
        label: `Where next (${age === 'adult' ? 'Adult' : 'Child'})?`,
        prompt: `Based on my spiritual stones, medallions and gear as ${age} Link, where should I head next from {location}?`,
        when: age === 'adult' ? { flag: 'is_adult' } : { not: { flag: 'is_adult' } },
    })),
];

export const catalogue: Catalogue = {
    variants: [
        { id: 'vanilla', label: 'Vanilla' },
        { id: 'master_quest', label: 'Master Quest' },
        { id: 'randomizer', label: 'Randomizer', shuffled: true },
    ],
    items: [...items, ...EQUIPMENT],
    counters,
    flagSets: ['gs', 'itemGetInf'],
    inventoryLayouts,
    missions,
    collectibles,
    reference,
    chips,
    pinRules: [...DUNGEON_ITEM_RULES, ...chestItemRules(CHEST_ITEMS), ...ZELDA_ICON_RULES],
};

const WALLET_CAPACITY = [99, 200, 500];

function describeState(state: GameState): string[] {
    const facts: string[] = [];
    const adult = readCounter(state, 'isAdult');
    if (adult !== undefined) facts.push(`Link is ${adult ? 'an adult' : 'a child'}`);
    const hearts = readCounter(state, 'heartContainers');
    const pieces = readCounter(state, 'heartPieces');
    if (hearts !== undefined) {
        facts.push(`${hearts} heart containers${pieces ? ` plus ${pieces}/4 pieces` : ''}`);
    }
    const wallet = readCounter(state, 'walletTier');
    if (wallet !== undefined) facts.push(`wallet holds ${WALLET_CAPACITY[wallet] ?? 99} rupees`);
    const gs = readCounter(state, 'skulltulas');
    if (gs !== undefined) facts.push(`${gs} Gold Skulltula tokens`);
    return facts;
}

const pack: GamePack = {
    id: 'ship-of-harkinian',
    title: 'The Legend of Zelda: Ocarina of Time (Ship of Harkinian)',
    catalogue,
    /* the N64 engines use roughly 20 world units per metre */
    world: { unitsPerMeter: 20 },
    describeState,
};

export default pack;
