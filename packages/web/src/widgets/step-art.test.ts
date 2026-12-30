import type { SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { artAllowance, hasArt, isSmallArt, mayShowArt } from './step-art.js';

describe('SPOILERS-53: which steps may have a picture', () => {
    const later = { done: false, next: false };
    it.each<[SpoilerLevel, { done: boolean; next: boolean; named?: boolean }, boolean, boolean]>([
        ['left', { done: false, next: false, named: true }, false, true],
        ['found', { done: false, next: false, named: true }, false, true],
        ['found', { done: false, next: false, named: false }, false, false],
        ['all', later, false, true],
        ['left', later, false, false],
        ['found', later, true, false],
        ['left', { done: true, next: false }, false, true],
        ['found', { done: true, next: false }, false, true],
        ['left', { done: false, next: true }, false, false],
        ['left', { done: false, next: true }, true, true],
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

describe('MISSIONS-52: small icons are scaled without smoothing, large models are not', () => {
    it.each([
        [0, false],
        [16, true],
        [48, true],
        [49, false],
        [512, false],
    ])('MISSIONS-52: a picture %d px tall -> small %s', (height, small) => {
        expect(isSmallArt(height)).toBe(small);
    });

    it('MISSIONS-52: the stylesheet pixelates only a picture marked small', () => {
        const css = readFileSync(join(__dirname, 'step-pictures.css'), 'utf8');
        const rules = [...css.matchAll(/([^{}]+)\{([^{}]*image-rendering: pixelated[^{}]*)\}/g)];
        const selectors = rules.map(r => r[1]?.replace(/\/\*[\s\S]*?\*\//g, '').trim());
        expect(selectors).toContain('.step-pic-subjects img.is-small-art');
        expect(selectors.filter(s => s !== '.step-pic-subjects img.is-small-art')).toEqual([
            '.step-pic-place',
        ]);
    });
});

describe('SPOILERS-79, SPOILERS-55: how much of a picture is drawn', () => {
    const next = { done: false, next: true };
    it.each<[SpoilerLevel, boolean, boolean, string]>([
        ['found', false, true, 'place'],
        ['found', false, false, 'none'],
        ['found', true, false, 'full'],
        ['left', false, true, 'place'],
        ['left', false, false, 'none'],
        ['left', true, false, 'full'],
        ['all', false, false, 'full'],
    ])('SPOILERS-55: %s, hinted %s, place visited %s -> %s', (level, hinted, visited, drawn) => {
        expect(artAllowance(level, next, hinted, visited)).toBe(drawn);
    });

    it('SPOILERS-55: a later step is never given any, visited or not', () => {
        expect(artAllowance('found', { done: false, next: false }, true, true)).toBe('none');
        expect(artAllowance('left', { done: false, next: false }, true, true)).toBe('none');
    });
});
