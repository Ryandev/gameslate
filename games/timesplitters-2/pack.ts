import type { CatalogueItem, GamePack } from '@gameslate/sdk';
import { EMPTY_CATALOGUE, gadgetChips, SHOOTER_METERS } from '../shared/catalogue.js';

/*
 * TimeSplitters 2 (GameCube via Dolphin, run inside the Homefront install). Missions and
 * objectives come from the registry; the pack adds the story gadgets the AI chips ask about.
 */
export const GADGETS: CatalogueItem[] = [
    { id: 'electrotool', label: 'ElectroTool', category: 'gadget' },
    { id: 'digital_camera', label: 'Digital Camera', category: 'gadget' },
    { id: 'temporal_uplink', label: 'Temporal Uplink', category: 'gadget' },
];

const pack: GamePack = {
    id: 'timesplitters-2',
    title: 'TimeSplitters 2',
    catalogue: {
        ...EMPTY_CATALOGUE,
        items: GADGETS,
        counters: [...SHOOTER_METERS],
        chips: gadgetChips(GADGETS),
        variants: [{ id: 'vanilla', label: 'Story' }],
    },
    /* TS2 positions are already in metres */
    world: { unitsPerMeter: 1 },
};

export default pack;
