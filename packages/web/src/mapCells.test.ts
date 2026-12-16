import { describe, expect, it } from 'vitest';
import type { SpoilerLevel } from '@gameslate/sdk';
import { cellViewFor, layerHidesCells } from './mapCells.js';
import { state } from './testing/fixtures.js';

/* MAP-19: a map layer's cells at each spoiler level, by its `exploredWhen` */
describe('cellViewFor', () => {
    const layer = {
        exploredWhen: {
            hall: { bit: { set: 'castleMap', index: 0, mask: 0b11 } },
            tower: { bit: { set: 'castleMap', index: 1, mask: 0b11 } },
        },
    };
    const read = state({ flagSets: { castleMap: [0b01, 0] } });
    const { flagSets: _unread, ...unread } = read;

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
