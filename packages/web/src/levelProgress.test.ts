import { describe, expect, it } from 'vitest';
import type { GameState } from '@gameslate/sdk';
import { levelProgressFor } from './levelProgress.js';
import { hurtFill, bossesInFight, fillOf } from './map/enemyHealth.js';

const state = (counters: Record<string, number>): GameState =>
    ({ counters }) as unknown as GameState;
const names = { levelProgress: { toNext: 'next', step: 'step', level: 'lv' } };

describe('levelProgressFor (MAP-123)', () => {
    it('fills by (step - left) / step and says the level to come', () => {
        expect(levelProgressFor(names, state({ next: 320, step: 400, lv: 13 }))).toEqual({
            toNext: 320,
            text: '320 to level 14',
            fill: 0.2,
        });
    });

    it('MAP-123: amounts of 1,000 or more read with a thousands separator', () => {
        expect(levelProgressFor(names, state({ next: 12345, lv: 13 }))?.text).toBe(
            '12,345 to level 14',
        );
        expect(levelProgressFor(names, state({ next: 999, lv: 13 }))?.text).toBe('999 to level 14');
    });

    it('without a step counter read, only the text', () => {
        const noStepName = { levelProgress: { toNext: 'next', level: 'lv' } };
        expect(levelProgressFor(noStepName, state({ next: 5, lv: 1 }))?.fill).toBeNull();
        expect(levelProgressFor(names, state({ next: 5, lv: 1 }))?.fill).toBeNull();
    });

    it('with no level counter, "the next level"', () => {
        const noLevel = { levelProgress: { toNext: 'next' } };
        expect(levelProgressFor(noLevel, state({ next: 9 }))?.text).toBe('9 to the next level');
    });

    it.each([
        [
            'step present: next level ready, full bar',
            names,
            { next: 0, step: 400, lv: 13 },
            { text: 'Ready for level 14', fill: 1 },
        ],
        [
            'step value 0 still counts as present',
            names,
            { next: 0, step: 0, lv: 13 },
            { text: 'Ready for level 14', fill: 1 },
        ],
        [
            'no level counter',
            { levelProgress: { toNext: 'next', step: 'step' } },
            { next: 0, step: 400 },
            { text: 'Ready for the next level', fill: 1 },
        ],
        [
            'step unread: the cap',
            names,
            { next: 0, lv: 99 },
            { text: 'Level 99, top level', fill: null },
        ],
        [
            'step not named: the cap',
            { levelProgress: { toNext: 'next', level: 'lv' } },
            { next: 0, step: 400, lv: 99 },
            { text: 'Level 99, top level', fill: null },
        ],
        [
            'cap with no level counter',
            { levelProgress: { toNext: 'next', step: 'step' } },
            { next: 0 },
            { text: 'Top level', fill: null },
        ],
    ])('MAP-123: toNext 0, %s', (_why, cat, counters, view) => {
        expect(levelProgressFor(cat, state(counters))).toEqual({ toNext: 0, ...view });
    });

    it('shows an amount past the step as read, the bar held at its ends', () => {
        const v = levelProgressFor(names, state({ next: 900, step: 400, lv: 1 }));
        expect(v?.text).toBe('900 to level 2');
        expect(v?.fill).toBe(0);
    });

    it('shows nothing when the pack names none or the game does not report the amount', () => {
        expect(levelProgressFor({}, state({ next: 3 }))).toBeNull();
        expect(levelProgressFor(names, state({ step: 400 }))).toBeNull();
        expect(levelProgressFor(names, null)).toBeNull();
    });
});

describe('enemy health (MAP-120, MAP-121)', () => {
    it('MAP-120: a bar only for a hurt enemy with a known full amount', () => {
        expect(hurtFill({ left: 25, full: 100 })).toBe(0.25);
        expect(hurtFill({ left: 0, full: 100 })).toBe(0);
        expect(hurtFill({ left: 100, full: 100 })).toBeNull();
        expect(hurtFill({ left: 40 })).toBeNull();
        expect(hurtFill(undefined)).toBeNull();
    });

    it('MAP-120: a fill never passes either end, and none without a usable full amount', () => {
        expect(fillOf(150, 100)).toBe(1);
        expect(fillOf(-5, 100)).toBe(0);
        expect(fillOf(50, 100)).toBe(0.5);
        expect(fillOf(5, 0)).toBeNull();
        expect(fillOf(5, -10)).toBeNull();
        expect(fillOf(5, undefined)).toBeNull();
    });

    it('MAP-121: a boss is in its fight once its health is read', () => {
        const base = { label: 'x', x: 0, y: 0, z: 0 };
        const list = [
            { ...base, id: 'a', boss: true as const, health: { left: 1 } },
            { ...base, id: 'b', boss: true as const },
            { ...base, id: 'c', health: { left: 1, full: 2 } },
        ];
        expect(bossesInFight(list).map(e => e.id)).toEqual(['a']);
        expect(bossesInFight(undefined)).toEqual([]);
    });
});
