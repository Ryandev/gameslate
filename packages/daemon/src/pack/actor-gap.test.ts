import type { GameState } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { holdActorGap, type ActorField } from './actor-gap.js';

const guard = { id: 'e1', label: 'Guard', x: 0, y: 0, z: 0, roomId: 1 };
const moved = { ...guard, x: 5 };
const base: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'a',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};
type Actors = GameState['enemies'];

describe('holdActorGap', () => {
    interface Row {
        name: string;
        prev: Actors;
        next: Actors;
        heldBefore: boolean;
        shown: Actors;
        heldAfter: boolean;
    }
    it.each<Row>([
        {
            name: 'present → absent: held',
            prev: [guard],
            next: undefined,
            heldBefore: false,
            shown: [guard],
            heldAfter: true,
        },
        {
            name: 'held → absent again: removed',
            prev: [guard],
            next: undefined,
            heldBefore: true,
            shown: undefined,
            heldAfter: false,
        },
        {
            name: 'absent → absent, with no hold',
            prev: undefined,
            next: undefined,
            heldBefore: false,
            shown: undefined,
            heldAfter: false,
        },
        {
            name: 'held → present: shown, the hold clears',
            prev: [guard],
            next: [moved],
            heldBefore: true,
            shown: [moved],
            heldAfter: false,
        },
        {
            name: 'present → []: a real reading',
            prev: [guard],
            next: [],
            heldBefore: false,
            shown: [],
            heldAfter: false,
        },
        {
            name: 'present → present',
            prev: [guard],
            next: [moved],
            heldBefore: false,
            shown: [moved],
            heldAfter: false,
        },
    ])('$name', ({ prev, next, heldBefore, shown, heldAfter }) => {
        const held = new Set<ActorField>(heldBefore ? ['enemies'] : []);
        const state = holdActorGap({ ...base, enemies: prev }, { ...base, enemies: next }, held);
        expect(state.enemies).toEqual(shown);
        expect(held.has('enemies')).toBe(heldAfter);
    });

    it('holds only the list that went absent', () => {
        const held = new Set<ActorField>();
        const npcs = [{ ...guard, id: 'n1' }];
        const state = holdActorGap(
            { ...base, enemies: [guard], npcs },
            { ...base, enemies: [moved] },
            held,
        );
        expect(state).toEqual({ ...base, enemies: [moved], npcs });
        expect([...held]).toEqual(['npcs']);
    });
});
