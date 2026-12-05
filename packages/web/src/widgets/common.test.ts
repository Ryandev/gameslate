import type { PackData } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { packOffersPanel } from './common.js';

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
        expect(packOffersPanel(p, panel)).toBe(offered);
    });
});
