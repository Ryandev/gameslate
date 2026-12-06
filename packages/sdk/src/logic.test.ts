import { describe, expect, it } from 'vitest';
import { filterHintGraph, getObjectiveStatus } from './logic.js';
import type { HintGraph, HintNode } from './registry.js';
import type { GameState } from './types.js';

const held: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'cave',
    position: null,
    inventory: ['lamp'],
    objectives: {},
    flags: {},
};
const { inventory: _held, ...unread } = held;

function hint(id: string, over: Partial<HintNode> = {}): HintNode {
    return {
        id,
        locationIds: ['cave'],
        requires: {},
        excludes: {},
        reveals: [],
        isPlotSpoiler: false,
        tiers: { '1': 'look up', '2': 'climb' },
        ...over,
    };
}

const graph: HintGraph = {
    schemaVersion: 1,
    gameId: 'g',
    hints: [
        hint('plain'),
        hint('needs_lamp', { requires: { inventory: ['lamp'] } }),
        hint('until_rope', { excludes: { inventory: ['rope'] } }),
    ],
};

const hintIds = (state: GameState) =>
    filterHintGraph(graph, state, 2, { shuffled: false }).map(h => h.id);

describe('filterHintGraph and the inventory', () => {
    it.each<[string, GameState, string[]]>([
        [
            'read: requirements and exclusions hold on what is held',
            held,
            ['plain', 'needs_lamp', 'until_rope'],
        ],
        /* an unread inventory proves no item held, nor any item missing */
        ['not read: only hints that ask nothing of it', unread, ['plain']],
    ])('%s', (_name, state, expected) => {
        expect(hintIds(state)).toEqual(expected);
    });
});

describe('getObjectiveStatus by items', () => {
    const obj = { id: 'light', label: 'Light the cave', completedByItems: ['lamp'] };
    it.each<[string, GameState, string]>([
        ['held', held, 'complete'],
        ['not held', { ...held, inventory: [] }, 'incomplete'],
        ['inventory not read: items prove nothing', unread, 'incomplete'],
        [
            'not read, but the game says complete',
            { ...unread, objectives: { light: 'complete' } },
            'complete',
        ],
    ])('%s', (_name, state, expected) => {
        expect(getObjectiveStatus(obj, state, false)).toBe(expected);
    });
});
