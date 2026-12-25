import { describe, expect, it } from 'vitest';
import {
    cellViewFor,
    layerHidesCells,
    mapCellMarks,
    pinCellProblems,
    type MapCellRow,
} from './cells.js';
import type { GameManifest } from '../registry.js';
import type { SpoilerLevel } from '../spoilers.js';
import type { GameState } from '../types.js';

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

describe('MAP-170, MAP-171: a layer’s secret cells', () => {
    const layer = {
        secretWhen: { nook: { flag: 'wallBroken' } },
        exploredWhen: { nook: { flag: 'seen' }, hall: { flag: 'seen' } },
    };
    const withFlags = (flags: Record<string, boolean>): GameState => ({ ...unread, flags });

    it.each<[SpoilerLevel, 'shown' | 'masked' | 'withheld']>([
        ['found', 'withheld'],
        /* never the fog level 2 draws for a room not yet explored */
        ['left', 'withheld'],
        ['all', 'shown'],
    ])('level %s: a shut cell is %s', (level, view) => {
        expect(cellViewFor(layer, withFlags({ wallBroken: false }), level)('nook')).toBe(view);
    });

    it('stays out while the condition is not read, at every level but Everything', () => {
        expect(cellViewFor(layer, unread, 'left')('nook')).toBe('withheld');
        expect(cellViewFor(layer, null, 'found')('nook')).toBe('withheld');
    });

    it('opens once its condition holds, then follows exploredWhen', () => {
        const open = withFlags({ wallBroken: true, seen: false });
        expect(cellViewFor(layer, open, 'left')('nook')).toBe('masked');
        expect(
            cellViewFor(layer, withFlags({ wallBroken: true, seen: true }), 'left')('nook'),
        ).toBe('shown');
    });

    it('leaves a cell it does not name as it was, with no exploredWhen at all', () => {
        const only = { secretWhen: layer.secretWhen };
        expect(cellViewFor(only, unread, 'left')('hall')).toBe('shown');
        expect(cellViewFor(only, unread, 'left')(undefined)).toBe('shown');
        expect(cellViewFor(only, unread, 'left')('nook')).toBe('withheld');
    });

    it('hides cells below Everything, so a picture holding the ground is not drawn', () => {
        expect(layerHidesCells(only(), 'left')).toBe(true);
        expect(layerHidesCells(only(), 'all')).toBe(false);
    });
    function only() {
        return { secretWhen: layer.secretWhen };
    }
});

/* MAP-29: which cells Map Options' "<list> left" marks, by the row's state and the level */
describe('mapCellMarks', () => {
    const row = (
        status: MapCellRow['status'],
        view: MapCellRow['view'],
        cell = true,
    ): MapCellRow => ({
        entry: cell ? { mapCell: 'c' } : {},
        status,
        view,
    });
    it.each<[string, MapCellRow, SpoilerLevel, 'left' | 'untracked' | 'kept back' | 'none']>([
        ['a missing row named', row('missing', 'shown'), 'found', 'left'],
        ['a missing row kept back at level 1', row('missing', 'withheld'), 'found', 'kept back'],
        ['a missing row as a "?" at level 2', row('missing', 'masked'), 'left', 'left'],
        ['a missing row at level 3', row('missing', 'shown'), 'all', 'left'],
        ['a found row', row('collected', 'shown'), 'all', 'none'],
        ['a row not read', row('untracked', 'shown'), 'all', 'untracked'],
        ['a row not read, kept back at level 1', row('untracked', 'withheld'), 'found', 'none'],
        ['a row out of the list', row(null, 'shown'), 'all', 'none'],
        ['a row naming no cell', row('missing', 'shown', false), 'all', 'none'],
    ])('MAP-29: %s at %s', (_what, r, level, mark) => {
        const m = mapCellMarks([r], level);
        const got = m.left.has('c')
            ? 'left'
            : m.untracked.has('c')
              ? 'untracked'
              : m.keptBack > 0
                ? 'kept back'
                : 'none';
        expect(got).toBe(mark);
    });
});

/* MAP-124: a pin's cell that its layer's exploredWhen doesn't name is a pack problem */
describe('pinCellProblems', () => {
    const pin = (id: string, cell?: string) => ({
        id,
        label: id.toUpperCase(),
        world: [0, 0, 0],
        ...(cell === undefined ? {} : { cell }),
    });
    const locations = (exploredWhen: object | undefined, landmarks: object[]) =>
        ({
            room: {
                name: 'Room',
                objectives: [],
                map: { layers: [{ id: 'l', exploredWhen, landmarks }] },
            },
        }) as unknown as GameManifest['locations'];
    const WHEN = { hall: { flag: 'a' }, tower: { flag: 'b' } };

    it('passes pins naming a declared cell, or none', () => {
        const all = [pin('a', 'hall'), pin('b', 'tower'), pin('c')];
        expect(pinCellProblems('g', locations(WHEN, all))).toEqual([]);
    });

    it('names a mistyped cell: how many pins, and the first', () => {
        const all = [pin('a', 'hall'), pin('b', 'towr'), pin('c', 'hal')];
        const problems = pinCellProblems('g', locations(WHEN, all));
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch('g: 2 pin(s)');
        expect(problems[0]).toMatch('"B" (b) names cell "towr" in room/l');
    });

    it('does not take an inherited property for a declared cell', () => {
        expect(pinCellProblems('g', locations({}, [pin('a', 'toString')]))).toHaveLength(1);
    });

    it('reports a cell named on a layer with no exploredWhen', () => {
        const problems = pinCellProblems('g', locations(undefined, [pin('a', 'hall')]));
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch('"A" (a) names cell "hall"');
    });
});
