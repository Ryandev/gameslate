import { describe, expect, it } from 'vitest';
import type { GameState } from '../types.js';
import { actorNamed } from './actor-notes.js';

const state = (flags: Record<string, boolean>, phase: GameState['phase'] = 'in_stage') => ({
    phase,
    provenance: { source: 'ram' as const, asOf: 0 },
    locationId: 'keep',
    position: null,
    inventory: [],
    objectives: {},
    flags,
    counters: {},
});
const met = { seenWhen: { flag: 'met' } };
const named = { namedWhen: { flag: 'story' } };
const both = { ...met, ...named };

describe('QUEST-106: whether an actor may be named', () => {
    it.each([
        ['neither condition', {}, { met: true, story: true }, 'unknown'],
        ['met', met, { met: true }, 'met'],
        ['not met', met, { met: false }, 'unmet'],
        ['opened by the story', named, { story: true }, 'met'],
        ['not opened yet', named, { story: false }, 'unmet'],
        ['a story that is not read', named, {}, 'unknown'],
        ['both, only the story holds', both, { met: false, story: true }, 'met'],
        ['both, only the meeting holds', both, { met: true, story: false }, 'met'],
        ['both, neither holds', both, { met: false, story: false }, 'unmet'],
        ['both, one unmet and one not read', both, { met: false }, 'unknown'],
    ] as const)('%s', (_what, facts, flags, want) => {
        expect(actorNamed(facts, state(flags))).toBe(want);
    });

    it('QUEST-105: nothing is named on the title screen or before a state, whatever holds', () => {
        const flags = { met: true, story: true };
        expect(actorNamed(both, state(flags, 'title'))).toBe('unknown');
        expect(actorNamed(both, state(flags, 'menu'))).toBe('met');
        expect(actorNamed(both, null)).toBe('unknown');
    });
});
