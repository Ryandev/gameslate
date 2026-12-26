import { describe, expect, it } from 'vitest';
import type { MapLayer, NextGoal } from '@gameslate/sdk';
import { nextExitPinId, nextFloorId } from './nextWhere.js';
import { oneLayerMap, pin } from '../testing/fixtures.js';

/* MAP-460 and MAP-462: which floor holds Next's pin, and which way out leads to Next's place. */

const [base] = oneLayerMap([]).layers;
if (!base) throw new Error('no layer');

/* a place of four floors, five pins on each: every one is tried as the goal */
const FLOORS: MapLayer[] = ['b1', 'g', 'f1', 'f2'].map(id => ({
    ...base,
    id,
    landmarks: [1, 2, 3, 4, 5].map(n => pin(`${id}_${n}`, { world: [n * 10, 0, n * 7] })),
}));

describe('MAP-460: the floor that holds Next’s pin', () => {
    const goalOf = (pinId: string, locationId = 'castle'): NextGoal => ({ locationId, pinId });

    it('names the floor of every pin of the place, whichever pin is the goal', () => {
        const named = FLOORS.flatMap(floor =>
            floor.landmarks.map(lm => ({
                floor: floor.id,
                named: nextFloorId(goalOf(lm.id), 'castle', FLOORS),
            })),
        );
        expect(named).toHaveLength(20);
        for (const row of named) expect(row.named).toBe(row.floor);
    });

    it('names none for no goal, a goal in another place, or a pin no floor holds', () => {
        expect(nextFloorId(null, 'castle', FLOORS)).toBeUndefined();
        expect(nextFloorId(undefined, 'castle', FLOORS)).toBeUndefined();
        expect(nextFloorId(goalOf('f1_2', 'field'), 'castle', FLOORS)).toBeUndefined();
        expect(nextFloorId(goalOf('nowhere'), 'castle', FLOORS)).toBeUndefined();
    });
});

describe('MAP-462: the way out that leads straight to Next’s place', () => {
    const exits = [
        pin('gate_n', { kind: 'exit', area: 'grounds', world: [0, 0, 90] }),
        pin('gate_s', { kind: 'exit', area: 'grounds', world: [0, 0, -90] }),
        pin('gate_e', { kind: 'exit', area: 'forest', world: [5, 0, 0] }),
        pin('chest', { kind: 'poi', area: 'grounds', world: [0, 0, 1] }),
    ];
    const goal: NextGoal = { locationId: 'grounds', pinId: 'egg' };
    const ask = (over: Partial<Parameters<typeof nextExitPinId>[0]> = {}) =>
        nextExitPinId({
            goal,
            shownLocationId: 'field',
            landmarks: exits,
            from: [0, 0, 80],
            ...over,
        });

    it('is the nearest of several exits to the place, to the player', () => {
        expect(ask()).toBe('gate_n');
        expect(ask({ from: [0, 0, -50] })).toBe('gate_s');
        expect(ask({ from: [0, 0, -4] })).toBe('gate_s');
        expect(ask({ from: [0, 0, 4] })).toBe('gate_n');
    });

    it('is the only exit with no position, and none of several then', () => {
        expect(ask({ landmarks: [exits[0]!], from: null })).toBe('gate_n');
        expect(ask({ from: null })).toBeUndefined();
    });

    it('ignores other kinds, exits to places further on, and a goal in the place shown', () => {
        expect(ask({ landmarks: [exits[2]!, exits[3]!] })).toBeUndefined();
        expect(ask({ goal: { locationId: 'field', pinId: 'egg' } })).toBeUndefined();
        expect(ask({ goal: null })).toBeUndefined();
        expect(ask({ goal: { locationId: 'tower', pinId: 'egg' } })).toBeUndefined();
    });

    it('measures the distance in every axis, not only the height', () => {
        const sides = [
            pin('gate_w', { kind: 'exit', area: 'grounds', world: [-90, 0, 0] }),
            pin('gate_e', { kind: 'exit', area: 'grounds', world: [90, 0, 0] }),
            pin('gate_up', { kind: 'exit', area: 'grounds', world: [0, 90, 0] }),
        ];
        expect(ask({ landmarks: sides, from: [80, 0, 0] })).toBe('gate_e');
        expect(ask({ landmarks: sides, from: [-80, 0, 0] })).toBe('gate_w');
        expect(ask({ landmarks: sides, from: [0, 80, 0] })).toBe('gate_up');
    });
});
