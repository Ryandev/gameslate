import { describe, expect, it } from 'vitest';
import { cellViewFor, layerHidesCells, layerHoldsCellsBack } from './cells.js';
import type { SpoilerLevel } from '../spoilers-schema.js';
import type { GameState } from '../types-schema.js';

const unread: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'mapville',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};
const withFlags = (flags: Record<string, boolean>): GameState => ({ ...unread, flags });
const LEVELS: SpoilerLevel[] = ['found', 'left', 'all'];

/* Mapville's paper map: a door scribbled shut and the same door open replace each other */
const layer = {
    drawnWhen: {
        door_shut: { flag: 'doorShut' },
        door_open: { flag: 'doorOpen' },
    },
};

describe('MAP-580: a cell a layer’s drawnWhen names is drawn only while its condition is met', () => {
    it.each(LEVELS)('level %s: drawn when the flag is on, withheld when it is off', level => {
        const state = withFlags({ doorShut: true, doorOpen: false });
        expect(cellViewFor(layer, state, level)('door_shut')).toBe('shown');
        expect(cellViewFor(layer, state, level)('door_open')).toBe('withheld');
    });

    it.each(LEVELS)('level %s: the two forms replace each other as the flag changes', level => {
        const open = withFlags({ doorShut: false, doorOpen: true });
        expect(cellViewFor(layer, open, level)('door_shut')).toBe('withheld');
        expect(cellViewFor(layer, open, level)('door_open')).toBe('shown');
    });

    it.each(LEVELS)('level %s: a condition not read draws nothing', level => {
        expect(cellViewFor(layer, unread, level)('door_open')).toBe('withheld');
        expect(cellViewFor(layer, null, level)('door_open')).toBe('withheld');
    });

    it.each(LEVELS)('level %s: a cell it does not name is drawn as without it', level => {
        expect(cellViewFor(layer, unread, level)('street')).toBe('shown');
        expect(cellViewFor(layer, unread, level)(undefined)).toBe('shown');
    });

    it('still applies exploredWhen and secretWhen to a cell that passes', () => {
        const both = {
            ...layer,
            exploredWhen: { door_open: { flag: 'seen' } },
            secretWhen: { door_shut: { flag: 'wallBroken' } },
        };
        const open = withFlags({ doorOpen: true, seen: false });
        expect(cellViewFor(both, open, 'left')('door_open')).toBe('masked');
        expect(cellViewFor(both, open, 'all')('door_open')).toBe('shown');
        const shutSecret = withFlags({ doorShut: true, wallBroken: false });
        expect(cellViewFor(both, shutSecret, 'left')('door_shut')).toBe('withheld');
    });
});

describe('MAP-581: a layer with drawnWhen hides cells at every level', () => {
    it.each(LEVELS)('level %s: layerHidesCells is true', level => {
        expect(layerHidesCells(layer, level)).toBe(true);
    });

    it('layerHoldsCellsBack stays false for a layer with only drawnWhen', () => {
        for (const level of LEVELS) expect(layerHoldsCellsBack(layer, level)).toBe(false);
    });

    it('layerHoldsCellsBack is what spoilers hold back: exploredWhen or secretWhen below Everything', () => {
        const explored = { exploredWhen: { hall: { flag: 'seen' } } };
        const secret = { secretWhen: { nook: { flag: 'wallBroken' } } };
        for (const l of [explored, secret, { ...layer, ...explored }]) {
            expect(layerHoldsCellsBack(l, 'found')).toBe(true);
            expect(layerHoldsCellsBack(l, 'all')).toBe(false);
        }
        expect(layerHoldsCellsBack({}, 'found')).toBe(false);
    });
});
