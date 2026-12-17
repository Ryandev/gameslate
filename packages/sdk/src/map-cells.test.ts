import { describe, expect, it } from 'vitest';
import { cellViewFor, layerHidesCells } from './map-cells.js';
import type { SpoilerLevel } from './spoilers.js';
import type { GameState } from './types.js';

const unread: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'castle',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};

/* MAP-19: a map layer's cells at each spoiler level, by its `exploredWhen` */
describe('cellViewFor', () => {
    const layer = {
        exploredWhen: {
            hall: { bit: { set: 'castleMap', index: 0, mask: 0b11 } },
            tower: { bit: { set: 'castleMap', index: 1, mask: 0b11 } },
        },
    };
    const read: GameState = { ...unread, flagSets: { castleMap: [0b01, 0] } };

    it.each<[SpoilerLevel, string | undefined, 'read' | 'unread', string]>([
        ['found', 'hall', 'read', 'shown'],
        ['found', 'tower', 'read', 'withheld'],
        ['left', 'tower', 'read', 'masked'],
        ['all', 'tower', 'read', 'shown'],
        /* a cell the layer doesn't name, or no cell, is drawn */
        ['found', 'cellar', 'read', 'shown'],
        ['found', undefined, 'read', 'shown'],
        /* unknown is never "not explored" */
        ['found', 'tower', 'unread', 'shown'],
    ])('level %s, cell %s, map %s: %s', (level, cell, map, view) => {
        expect(cellViewFor(layer, map === 'read' ? read : unread, level)(cell)).toBe(view);
    });

    it('draws every cell of a layer that names none', () => {
        expect(cellViewFor({}, read, 'found')('tower')).toBe('shown');
        expect(layerHidesCells({}, 'found')).toBe(false);
        expect(layerHidesCells(layer, 'left')).toBe(true);
        expect(layerHidesCells(layer, 'all')).toBe(false);
    });
});
