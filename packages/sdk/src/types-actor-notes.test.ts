import { describe, expect, it } from 'vitest';
import { LandmarkSchema } from './registry-schema.js';
import { STATE_LIMITS } from './state/state-limits.js';
import { EnemyActorSchema, NpcActorSchema } from './types-schema.js';

/* MAP-457: `notes`, a key of the actor notes file, is a bounded, non-empty id on a live enemy, a
 * live NPC and a landmark alike. */

const placed = { id: 'e1', label: 'Axe Knight', x: 1, y: 2, z: 3 };
const landmark = { id: 'p1', label: 'Axe Knight', world: [1, 2, 3], kind: 'enemy' };
const long = 'k'.repeat(STATE_LIMITS.idChars + 1);
const limit = 'k'.repeat(STATE_LIMITS.idChars);

describe.each([
    ['a live enemy', (n: unknown) => EnemyActorSchema.safeParse({ ...placed, notes: n })],
    ['a live NPC', (n: unknown) => NpcActorSchema.safeParse({ ...placed, notes: n })],
    ['a landmark', (n: unknown) => LandmarkSchema.safeParse({ ...landmark, notes: n })],
])('notes on %s', (_who, parse) => {
    it('MAP-457: takes a key, up to the id bound', () => {
        expect(parse('axe_knight_2').success).toBe(true);
        expect(parse(limit).success).toBe(true);
    });
    it('MAP-457: refuses an empty key, one over the bound, and what is not text', () => {
        expect(parse('').success).toBe(false);
        expect(parse(long).success).toBe(false);
        expect(parse(7).success).toBe(false);
    });
});
