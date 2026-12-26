import type { SpoilerLevel } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { hasArt, mayShowArt } from './step-art.js';

describe('SPOILERS-53: which steps may have a picture', () => {
    const later = { done: false, next: false };
    it.each<[SpoilerLevel, { done: boolean; next: boolean }, boolean, boolean]>([
        ['all', later, false, true],
        ['left', later, false, false],
        ['found', later, true, false],
        ['left', { done: true, next: false }, false, true],
        ['found', { done: true, next: false }, false, true],
        ['left', { done: false, next: true }, false, true],
        ['found', { done: false, next: true }, false, false],
        ['found', { done: false, next: true }, true, true],
    ])('SPOILERS-53: %s, %j, hinted %s -> %s', (level, step, hinted, shown) => {
        expect(mayShowArt(level, step, hinted)).toBe(shown);
    });
});

describe('MISSIONS-50: art with nothing in it is none', () => {
    it('MISSIONS-50: a step with a place or a subject has art, otherwise it is drawn as before', () => {
        expect(hasArt(null)).toBe(false);
        expect(hasArt({ place: null, subjects: [] })).toBe(false);
        expect(hasArt({ place: null, subjects: ['/a.png'] })).toBe(true);
        expect(hasArt({ place: { url: '/p', at: null }, subjects: [] })).toBe(true);
    });
});
