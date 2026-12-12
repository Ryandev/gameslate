import { describe, expect, it } from 'vitest';
import type { PackTheme } from './theme.js';
import {
    cielab,
    contrast,
    deltaE,
    isDoneGreen,
    luminance,
    mixColours,
    themeDistance,
    themeFromSeeds,
    themeProblems,
    themesTooClose,
} from './theme-colours.js';

const NAVY = themeFromSeeds({ base: '#0b1230', accent: '#ffd23f', page: ['#ffd23f', '#c99a12'] });

describe('measuring colours', () => {
    it('mixes and measures contrast as WCAG does', () => {
        expect(mixColours('#000000', '#ffffff', 0.5)).toBe('#808080');
        expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
        expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 5);
        expect(luminance('#ffffff')).toBeCloseTo(1, 5);
        expect(() => contrast('red', '#ffffff')).toThrow(/#rrggbb/);
    });

    it('measures distance in CIELAB', () => {
        expect(cielab('#000000')[0]).toBeCloseTo(0, 5);
        expect(deltaE('#000000', '#ffffff')).toBeCloseTo(100, 0);
        expect(deltaE('#ffd23f', '#ffd23f')).toBe(0);
    });

    it.each([
        ['#3cb043', true],
        ['#2e8b57', true],
        ['#ffd23f', false],
        ['#fff3a0', false],
        ['#3a7bd5', false],
        ['#808080', false],
    ])('reads %s as the done green: %s', (hex, green) => {
        expect(isDoneGreen(hex)).toBe(green);
    });
});

describe('themeProblems', () => {
    it('passes a theme made from dark seeds', () => {
        expect(themeProblems(NAVY)).toEqual([]);
    });

    it('picks dark lettering for a light page and light lettering for a dark one', () => {
        const dark = themeFromSeeds({
            base: '#120605',
            accent: '#d98a3a',
            page: ['#5a4a3e', '#2a2018'],
        });
        expect(luminance(NAVY.colors?.pageInk ?? '#ffffff')).toBeLessThan(0.05);
        expect(luminance(dark.colors?.pageInk ?? '#000000')).toBeGreaterThan(0.8);
    });

    it('names text below 4.5:1', () => {
        const colors = { ...NAVY.colors, muted: '#30364a' };
        expect(themeProblems({ ...NAVY, colors })).toEqual([
            expect.stringMatching(/^muted on appBg: 1\.\d\d:1$/),
            expect.stringMatching(/^muted on surface: 1\.\d\d:1$/),
        ]);
    });

    it('refuses a light base', () => {
        const light = themeFromSeeds({
            base: '#d0d8f0',
            accent: '#1a2a80',
            page: ['#ffd23f', '#c99a12'],
        });
        expect(themeProblems(light)).toContain(
            'appBg #d0d8f0 is too light for the dark app (luminance 0.688)',
        );
    });

    it('refuses a done-green accent', () => {
        const green = themeFromSeeds({
            base: '#06140a',
            accent: '#3cb043',
            page: ['#ffd23f', '#c99a12'],
        });
        expect(themeProblems(green)).toContain(
            'accent #3cb043 reads as the done green: pick another hue',
        );
    });

    it('names each colour a pair needs that the theme leaves unset, once', () => {
        const partial: PackTheme = { colors: { appBg: '#000000', accent: '#ffd23f' } };
        const problems = themeProblems(partial);
        expect(problems).toContain("ink isn't set");
        expect(problems.filter(p => p === "ink isn't set")).toHaveLength(1);
        expect(problems).not.toContain("appBg isn't set");
    });
});

describe('telling games apart', () => {
    const blue = themeFromSeeds({
        base: '#0b1230',
        accent: '#3a7bd5',
        page: ['#1c2c66', '#0e1838'],
    });
    const nearBlue = themeFromSeeds({
        base: '#0c1332',
        accent: '#3c7dd8',
        page: ['#1d2e68', '#0f1a3a'],
    });

    it('measures the mean distance of the seeds', () => {
        expect(themeDistance(blue, blue)).toBe(0);
        expect(themeDistance(blue, NAVY)).toBeGreaterThan(12);
        expect(() => themeDistance(blue, { colors: { appBg: '#000000' } })).toThrow(/sets accent/);
    });

    it('lists the pairs that read as one', () => {
        const themes = [
            { id: 'a', theme: blue },
            { id: 'b', theme: NAVY },
            { id: 'c', theme: nearBlue },
        ];
        expect(themesTooClose(themes)).toEqual([expect.stringMatching(/^a \/ c: \d\.\d$/)]);
    });
});
