import { describe, expect, it } from 'vitest';
import { freshRun, noteCounts, notePins } from '../tools/ui-check-demo-pickups.mjs';
import type { Seen } from '../tools/ui-check-demo-pickups.mjs';

/* what DEMO-42's page check reads from a reel, judged without a browser */
const nothingSeen = (): Seen => ({
    turned: null,
    massTurn: null,
    killsRose: null,
    itemsRose: null,
    killsOnly: null,
});
const pins = (open: string[], done: string[] = []) => [
    ...open.map(key => ({ key, done: false })),
    ...done.map(key => ({ key, done: true })),
];
const counts = (kills: number, items: number) => ({
    kills: { n: kills, of: 192 },
    items: { n: items, of: 60 },
});

describe('DEMO-42: item pins during a reel', () => {
    it('counts a pin seen there that then reads done, with the others still there', () => {
        const run = freshRun('freedoom1.e1m6');
        const seen = nothingSeen();
        notePins(run, pins(['Minigun@1', 'Stimpack@2', 'Shells@3']), seen);
        notePins(run, pins(['Stimpack@2', 'Shells@3'], ['Minigun@1']), seen);
        expect(seen.turned).toBe('Minigun@1 on freedoom1.e1m6');
        expect(seen.massTurn).toBeNull();
    });

    it('never counts a pin drawn done from the first (a reader that reads every item taken)', () => {
        const run = freshRun('freedoom1.e1m6');
        const seen = nothingSeen();
        notePins(run, pins([], ['Minigun@1', 'Stimpack@2']), seen);
        notePins(run, pins([], ['Minigun@1', 'Stimpack@2']), seen);
        expect(seen.turned).toBeNull();
    });

    it('takes every pin turning at once as a reader that lost the things, not pickups', () => {
        const run = freshRun('freedoom1.e1m6');
        const seen = nothingSeen();
        notePins(run, pins(['Minigun@1', 'Stimpack@2']), seen);
        notePins(run, pins([], ['Minigun@1', 'Stimpack@2']), seen);
        expect(seen.turned).toBeNull();
        expect(seen.massTurn).toMatch(/^2 turned at once, 0 left/);
    });

    it('takes more than three turning in one poll as the same, even with others left', () => {
        const run = freshRun('freedoom1.e1m6');
        const seen = nothingSeen();
        const many = ['a@1', 'b@2', 'c@3', 'd@4'];
        notePins(run, pins([...many, 'e@5']), seen);
        notePins(run, pins(['e@5'], many), seen);
        expect(seen.massTurn).toMatch(/^4 turned at once, 1 left/);
    });

    it('a pin that turns done and back open does not count twice', () => {
        const run = freshRun('freedoom1.e1m6');
        const seen = nothingSeen();
        notePins(run, pins(['a@1', 'b@2']), seen);
        notePins(run, pins(['b@2'], ['a@1']), seen);
        seen.turned = null;
        notePins(run, pins(['b@2'], ['a@1']), seen);
        expect(seen.turned).toBeNull();
    });
});

describe('DEMO-42: the level counts during a reel', () => {
    it("a rise is above the run's first reading", () => {
        const run = freshRun('freedoom1.e1m6');
        const seen = nothingSeen();
        noteCounts(run, counts(18, 7), seen);
        expect(seen.killsRose).toBeNull();
        noteCounts(run, counts(19, 7), seen);
        expect(seen.killsRose).toBe('18 -> 19 of 192');
        expect(seen.itemsRose).toBeNull();
        expect(seen.killsOnly).toBe('kills 18 -> 19, items 7');
        noteCounts(run, counts(19, 11), seen);
        expect(seen.itemsRose).toBe('7 -> 11 of 60');
    });

    it('counts that only ever rise together never pass as kills apart from items', () => {
        const run = freshRun('freedoom1.e1m6');
        const seen = nothingSeen();
        for (const n of [3, 4, 6, 9]) noteCounts(run, counts(n, n), seen);
        expect(seen.killsRose).not.toBeNull();
        expect(seen.killsOnly).toBeNull();
    });

    it('a count past its total is no rise', () => {
        const run = freshRun('freedoom1.e1m6');
        const seen = nothingSeen();
        noteCounts(run, counts(5, 1), seen);
        noteCounts(run, { kills: { n: 500, of: 192 }, items: { n: 1, of: 60 } }, seen);
        expect(seen.killsRose).toBeNull();
    });

    it('a frozen count never rises', () => {
        const run = freshRun('freedoom1.e1m6');
        const seen = nothingSeen();
        for (let i = 0; i < 5; i++) noteCounts(run, counts(0, 3), seen);
        expect(seen.killsRose).toBeNull();
        expect(seen.itemsRose).toBeNull();
    });
});
