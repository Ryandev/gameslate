import { describe, expect, it } from 'vitest';
import { diffGameState } from './state/state-diff-schema.js';
import { isPlaced } from './types.js';
import { EnemyActorSchema, NpcActorSchema, type GameState } from './types-schema.js';

const placed = { id: 'e1', label: 'Boss', x: 1, y: 2, z: 3 };
const floating = { id: 'b1', label: 'Boss' };

describe('MAP-230: a boss may be sent without a position', () => {
    it('reads a boss with none, and one with all three', () => {
        const none = EnemyActorSchema.safeParse({ ...floating, boss: true });
        expect(none.success).toBe(true);
        expect(none.success && isPlaced(none.data)).toBe(false);
        const all = EnemyActorSchema.parse({ ...placed, boss: true });
        expect(isPlaced(all)).toBe(true);
    });

    it('refuses an enemy that is not a boss without a position, and a part of one', () => {
        expect(EnemyActorSchema.safeParse(floating).success).toBe(false);
        expect(EnemyActorSchema.safeParse({ ...floating, x: 1 }).success).toBe(false);
        expect(EnemyActorSchema.safeParse({ ...floating, boss: true, x: 1, y: 2 }).success).toBe(
            false,
        );
        expect(EnemyActorSchema.safeParse(placed).success).toBe(true);
    });

    it('refuses an NPC without a position, a boss mark or not', () => {
        expect(NpcActorSchema.safeParse(floating).success).toBe(false);
        expect(NpcActorSchema.safeParse({ ...floating, boss: true }).success).toBe(false);
        expect(NpcActorSchema.safeParse(placed).success).toBe(true);
    });

    it('counts gaining or losing a position as a change, and a boss that stays put as none', () => {
        const at = (enemies: GameState['enemies']): GameState => ({
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: 0 },
            locationId: 'a',
            position: null,
            inventory: [],
            objectives: {},
            flags: {},
            enemies,
        });
        const noPos = EnemyActorSchema.parse({ ...floating, boss: true });
        const withPos = EnemyActorSchema.parse({ ...floating, boss: true, x: 1, y: 2, z: 3 });
        const diff = (a: GameState['enemies'], b: GameState['enemies']) =>
            diffGameState(at(a), at(b));
        expect(diff([noPos], [noPos]).discrete).toBe(false);
        expect(diff([noPos], [noPos]).live).toBe(false);
        expect(diff([noPos], [withPos]).discrete).toBe(true);
        expect(diff([withPos], [noPos]).discrete).toBe(true);
    });
});
