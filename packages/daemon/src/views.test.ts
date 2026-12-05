import type { GameState, SessionEvent } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { committedProgressOf, emitDiscreteEvents } from './views.js';

const base: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'clock_town',
    position: { x: 0, y: 0, z: 0, headingDeg: 0, roomId: 0 },
    inventory: ['sword'],
    objectives: { mask: 'incomplete' },
    flags: {},
};

function eventsFor(next: Partial<GameState>): Pick<SessionEvent, 'kind' | 'key'>[] {
    const committed = committedProgressOf(base);
    const events: SessionEvent[] = [];
    emitDiscreteEvents(committed, { gameId: 'g', state: { ...base, ...next }, now: 1 }, e =>
        events.push(e),
    );
    return events.map(({ kind, key }) => ({ kind, key }));
}

describe('emitDiscreteEvents', () => {
    it.each<[string, Partial<GameState>, Pick<SessionEvent, 'kind' | 'key'>[]]>([
        ['nothing new', {}, []],
        ['an item gained', { inventory: ['sword', 'bow'] }, [{ kind: 'item_gained', key: 'bow' }]],
        ['an item lost', { inventory: [] }, []],
        [
            'an objective completed',
            { objectives: { mask: 'complete' } },
            [{ kind: 'objective_completed', key: 'mask' }],
        ],
        [
            'an objective failed',
            { objectives: { mask: 'failed' } },
            [{ kind: 'objective_failed', key: 'mask' }],
        ],
        [
            'an objective added, not finished',
            { objectives: { mask: 'incomplete', song: 'incomplete' } },
            [],
        ],
    ])('%s', (_name, next, expected) => {
        expect(eventsFor(next)).toEqual(expected);
    });

    it('reports each gain once: the committed progress takes it in', () => {
        const committed = committedProgressOf(base);
        const events: SessionEvent[] = [];
        const state: GameState = {
            ...base,
            inventory: ['sword', 'bow'],
            objectives: { mask: 'complete' },
        };
        const sample = { gameId: 'g', state, now: 1 };
        emitDiscreteEvents(committed, sample, e => events.push(e));
        emitDiscreteEvents(committed, sample, e => events.push(e));
        expect(events.map(e => e.kind)).toEqual(['item_gained', 'objective_completed']);
    });
});
