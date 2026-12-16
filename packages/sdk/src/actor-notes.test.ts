import { describe, expect, it } from 'vitest';
import { ActorNotesFileSchema } from './actor-notes.js';

describe('actor notes', () => {
    it('MAP-20: take an actor’s HP, stats, weaknesses and drops', () => {
        const file = {
            actors: {
                axe_knight: {
                    hp: 32,
                    stats: [{ label: 'EXP', value: '12' }],
                    weakTo: ['Holy'],
                    resists: ['Cut'],
                    drops: [{ item: 'Potion', chance: 0.03125 }, { item: 'Heart' }],
                },
            },
        };
        expect(ActorNotesFileSchema.parse(file)).toEqual(file);
    });

    it.each([
        ['a field the core draws nowhere', { name: 'Axe Knight' }],
        ['a drop chance above one', { drops: [{ item: 'Potion', chance: 2 }] }],
        ['a drop chance of nothing', { drops: [{ item: 'Potion', chance: 0 }] }],
        ['an empty weakness list', { weakTo: [] }],
        ['negative HP', { hp: -1 }],
    ])('MAP-20: refuse %s', (_what, facts) => {
        expect(ActorNotesFileSchema.safeParse({ actors: { x: facts } }).success).toBe(false);
    });
});
