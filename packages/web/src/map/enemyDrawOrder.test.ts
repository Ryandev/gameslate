import type { EnemyActor } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { drawRank, inDrawOrder } from './enemyHealth.js';

const en = (id: string, over: Partial<EnemyActor> = {}): EnemyActor => ({
    id,
    label: id,
    x: 0,
    y: 0,
    z: 0,
    ...over,
});
const hurt = { health: { left: 3, full: 10 } };

describe('MAP-200: the order enemies are drawn in', () => {
    it('ranks unhurt 0, hurt 1 and a boss in its fight 2', () => {
        expect(drawRank(en('a'))).toBe(0);
        expect(drawRank(en('a', { health: { left: 10, full: 10 } }))).toBe(0);
        expect(drawRank(en('a', { health: { left: 3 } }))).toBe(0);
        expect(drawRank(en('a', hurt))).toBe(1);
        expect(drawRank(en('a', { boss: true }))).toBe(0);
        expect(drawRank(en('a', { boss: true, health: { left: 10, full: 10 } }))).toBe(2);
        expect(drawRank(en('a', { boss: true, ...hurt }))).toBe(2);
    });

    it('draws hurt above unhurt and a boss above both, keeping each rank in its order', () => {
        const list = [
            en('boss', { boss: true, ...hurt }),
            en('u1'),
            en('h1', hurt),
            en('u2'),
            en('h2', hurt),
        ];
        expect(inDrawOrder(list).map(e => e.id)).toEqual(['u1', 'u2', 'h1', 'h2', 'boss']);
    });

    it('does not change its input', () => {
        const list = [en('h', hurt), en('u')];
        inDrawOrder(list);
        expect(list.map(e => e.id)).toEqual(['h', 'u']);
    });
});
