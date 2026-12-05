import { readCounter, type GamePack, type GameState } from '@gameslate/sdk';
import { EMPTY_CATALOGUE, gadgetChips, SHOOTER_METERS } from '../shared/catalogue.js';
import { GADGETS, PD_ITEMS, PD_REFERENCE } from './catalogue.js';

export { GADGETS };

const ITEM_LABELS = new Map(PD_ITEMS.map(item => [item.id, item.label]));

function describeState(state: GameState): string[] {
    const facts: string[] = [];
    if (state.difficulty) facts.push(`difficulty: ${state.difficulty.replace(/_/g, ' ')}`);
    const health = readCounter(state, 'healthPct');
    const shield = readCounter(state, 'shieldPct');
    if (health !== undefined) {
        facts.push(`health ${health}%${shield ? `, shield ${shield}%` : ''}`);
    }
    if (state.equipped) {
        facts.push(`holding ${ITEM_LABELS.get(state.equipped) ?? state.equipped}`);
    }
    if (state.enemies && state.enemies.length > 0) {
        facts.push(`${state.enemies.length} active hostile(s) in stage`);
    }
    if (state.npcs && state.npcs.length > 0) {
        facts.push(`${state.npcs.length} ally/civilian character(s) in stage`);
    }
    return facts;
}

const pack: GamePack = {
    id: 'perfect-dark',
    title: 'Perfect Dark',
    catalogue: {
        ...EMPTY_CATALOGUE,
        items: PD_ITEMS,
        counters: [...SHOOTER_METERS],
        reference: PD_REFERENCE,
        chips: gadgetChips(GADGETS),
    },
    /* the PC port keeps the N64 scale: about 32 world units per metre */
    world: { unitsPerMeter: 32 },
    describeState,
};

export default pack;
