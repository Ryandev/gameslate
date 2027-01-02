import { describe, expect, it } from 'vitest';
import { PackThemeSchema, type PackTheme } from './theme.js';
import {
    cielab,
    equippedRimColour,
    contrast,
    deltaE,
    isDoneGreen,
    luminance,
    MIN_ICON_CONTRAST,
    mixColours,
    slotIconContrast,
    STOCK_COLOURS,
    slotMutedInk,
    tabPlateLift,
    themeDistance,
    themeFromSeeds,
    themeProblems,
    themesTooClose,
} from './colours.js';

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

    it("names a current tab's plate lost on the bar, as the core's UI check measured Doom's", () => {
        /* idtech1 0.7.0's Doom: a dim page top, tinting the plate 1.04:1 off the lifted bar */
        const doom = themeFromSeeds({
            base: '#140f0d',
            accent: '#d9a441',
            page: ['#6e6252', '#433a31'],
        });
        expect(themeProblems(doom)).toEqual([
            "the current tab's plate (pageTop on appBg) stands 1.04:1 off panelBg (1.08-1.35 wanted)",
        ]);
        /* the same page with the bar flush on the base stands clear */
        expect(themeProblems({ ...doom, colors: { ...doom.colors, panelBg: '#140f0d' } })).toEqual(
            [],
        );
    });

    /* Doom 0.7.0's seeds: its page top stands 1.04:1 off the bar, its gold trim 1.16:1 */
    const doomFramed = (frame: PackTheme['frame']): PackTheme => {
        const { frame: _seeded, ...rest } = themeFromSeeds({
            base: '#140f0d',
            accent: '#d9a441',
            page: ['#6e6252', '#433a31'],
        });
        return frame === undefined ? rest : { ...rest, frame };
    };
    it.each<[string, PackTheme['frame'], string[]]>([
        [
            'unset, drawn as pages',
            undefined,
            [
                "the current tab's plate (pageTop on appBg) stands 1.04:1 off panelBg (1.08-1.35 wanted)",
            ],
        ],
        [
            'page',
            'page',
            [
                "the current tab's plate (pageTop on appBg) stands 1.04:1 off panelBg (1.08-1.35 wanted)",
            ],
        ],
        ['plain', 'plain', []],
        ['trimmed', 'trimmed', []],
    ])('tints the plate by the frame as the app draws it: %s', (_, frame, want) => {
        expect(themeProblems(doomFramed(frame))).toEqual(want);
    });

    it("tints the plate with the trim when the frame isn't a page, and names one too bright", () => {
        const trimmed: PackTheme = {
            ...NAVY,
            frame: 'trimmed',
            /* a bar darker than the base, so the white tint stands out too far */
            colors: { ...NAVY.colors, trim: '#ffffff', panelBg: '#000000' },
        };
        expect(themeProblems(trimmed)).toEqual([
            expect.stringMatching(
                /^the current tab's plate \(trim on appBg\) stands 1\.(3[6-9]|[4-9]\d):1 off panelBg/,
            ),
        ]);
    });

    it('measures the plate unrounded, as the browser draws a color-mix()', () => {
        /* 13% of white over black is 33.15 a channel, not the #212121 a hex mix rounds it to */
        expect(tabPlateLift('#000000', '#ffffff', '#000000')).toBeCloseTo(1.3065, 4);
        expect(contrast(mixColours('#000000', '#ffffff', 0.13), '#000000')).toBeCloseTo(1.3042, 4);
    });

    it('names each colour a pair needs that the theme leaves unset, once', () => {
        const partial: PackTheme = { colors: { appBg: '#000000', accent: '#ffd23f' } };
        const problems = themeProblems(partial);
        expect(problems).toContain("ink isn't set");
        expect(problems.filter(p => p === "ink isn't set")).toHaveLength(1);
        expect(problems).not.toContain("appBg isn't set");
    });
});

describe("THEME-08: an item's slot and the picture on it", () => {
    /* Doom 64's seeds (mabelguide-n64): its weapon and key sprites average a luminance of 0.022,
     * measured from the ROM's pictures, and sat on its surface at 1.1:1 (the maintainer,
     * 2026-12-12: "the iconography is dark against a dark theme") */
    const seeded = themeFromSeeds({
        base: '#120605',
        accent: '#d98a3a',
        page: ['#6a5a4e', '#3e3028'],
    });
    /* its bar flush on the base, as SHELL-16 needs of so dim a page */
    const doom64: PackTheme = { ...seeded, colors: { ...seeded.colors, panelBg: '#120605' } };
    const DARK_ICONS = 0.022;
    const lightSlots: PackTheme = {
        ...doom64,
        colors: { ...doom64.colors, slotBg: '#b5aca7', slotInk: '#120605' },
    };

    it('measures dark pictures lost on the surface, and standing off a lighter slot', () => {
        expect(slotIconContrast(doom64, DARK_ICONS)).toBeLessThan(MIN_ICON_CONTRAST);
        expect(slotIconContrast(lightSlots, DARK_ICONS)).toBeGreaterThanOrEqual(MIN_ICON_CONTRAST);
        expect(() => slotIconContrast({}, DARK_ICONS)).toThrow(/slotBg or surface/);
    });

    it('passes a light slot with dark lettering, its greyed name included', () => {
        expect(themeProblems(lightSlots)).toEqual([]);
        expect(contrast(slotMutedInk('#120605', '#b5aca7'), '#b5aca7')).toBeGreaterThanOrEqual(4.5);
    });

    it.each<[string, Partial<Record<'slotBg' | 'slotInk', string>>, string[]]>([
        ['a slot with no ink of its own', { slotBg: '#b5aca7' }, ["slotInk isn't set"]],
        ['a slot ink with no slot', { slotInk: '#120605' }, ["slotBg isn't set"]],
        [
            'the ink on a light slot',
            { slotBg: '#b5aca7', slotInk: '#f4f1e6' },
            ['slotInk on slotBg: 1.97:1', 'a missing name (slotMutedInk) on slotBg: 1.63:1'],
        ],
        [
            'a name readable only at full ink',
            { slotBg: '#8a7f78', slotInk: '#000000' },
            ['a missing name (slotMutedInk) on slotBg: 3.86:1'],
        ],
    ])('names %s', (_, slot, problems) => {
        expect(themeProblems({ ...doom64, colors: { ...doom64.colors, ...slot } })).toEqual(
            problems,
        );
    });
});

describe('THEME-10, THEME-11: the rim round the item in use', () => {
    /* NAVY's gold accent stands clear of its dark surface, and is the same gold as its pages */
    const plain: PackTheme = { ...NAVY, frame: 'plain' };
    const withColours = (
        theme: PackTheme,
        colors: NonNullable<PackTheme['colors']>,
    ): PackTheme => ({
        ...theme,
        colors: { ...theme.colors, ...colors },
    });

    it('THEME-10: takes the theme’s own rim colour, else its accent', () => {
        expect(equippedRimColour(withColours(plain, { equippedRim: '#ff5a5a' }))).toBe('#ff5a5a');
        expect(equippedRimColour(plain)).toBe('#ffd23f');
    });

    it('THEME-10: a theme that sets nothing is drawn with the app’s stock accent, measured like any other', () => {
        expect(equippedRimColour({})).toBe(STOCK_COLOURS.accent);
        expect(equippedRimColour({ colors: { ink: '#ffffff' } })).toBe(STOCK_COLOURS.accent);
        /* a light slot of its own: the stock accent is lost on it, so the slot's ink is drawn */
        expect(equippedRimColour({ colors: { slotBg: '#c8a24a', slotInk: '#1a1408' } })).toBe(
            '#1a1408',
        );
        /* and with no slot colours, a stock ink when the theme sets none */
        expect(equippedRimColour({ colors: { accent: STOCK_COLOURS.surface } })).toBe(
            STOCK_COLOURS.ink,
        );
    });

    it('THEME-10: the field is a #rrggbb colour of a theme', () => {
        expect(PackThemeSchema.safeParse({ colors: { equippedRim: '#ff5a5a' } }).success).toBe(
            true,
        );
        expect(PackThemeSchema.safeParse({ colors: { equippedRim: 'gold' } }).success).toBe(false);
    });

    it('THEME-11: an accent that stands clear of the slot is drawn, whatever the page is', () => {
        /* NAVY's gold is the same gold as its pages, but the rim is seen against the slot alone */
        expect(equippedRimColour(NAVY)).toBe(NAVY.colors?.accent);
    });

    it('THEME-11: a set rim that fails against the slot falls to the text colour, as the app draws it', () => {
        expect(equippedRimColour(withColours(NAVY, { equippedRim: '#3a3a3a' }))).toBe(
            NAVY.colors?.ink,
        );
    });

    it('THEME-11: a theme with its own slots measures against them and falls to their ink', () => {
        /* a light slot: the gold accent is 1.5:1 on it */
        const light = withColours(plain, { slotBg: '#f3e9c8', slotInk: '#2a2416' });
        expect(equippedRimColour(light)).toBe('#2a2416');
        /* a light card round a dark slot does not matter: the rim is inside the slot */
        const lightCard = withColours(plain, {
            surface: '#f3e9c8',
            slotBg: '#1b1b2a',
            slotInk: '#fff',
        });
        expect(equippedRimColour(lightCard)).toBe('#ffd23f');
    });

    it('THEME-11: a set rim that is lost on the slot is refused, and one that stands clear is not', () => {
        const goldSlot = withColours(NAVY, { slotBg: '#ffd23f', slotInk: '#2a2416' });
        expect(themeProblems(withColours(goldSlot, { equippedRim: '#ffd23f' }))).toEqual([
            'equippedRim #ffd23f on slotBg: 1.00:1 (3:1 wanted)',
        ]);
        expect(themeProblems(withColours(plain, { equippedRim: '#ff5a5a' }))).toEqual([]);
    });

    it('THEME-11: without slot colours, the rim is seen on the empty slot too (the subtle surface)', () => {
        const sameAsEmpty = withColours(plain, {
            surface: '#000000',
            surfaceSubtle: '#ff5a5a',
            equippedRim: '#ff5a5a',
        });
        expect(themeProblems(sameAsEmpty)).toContain(
            'equippedRim #ff5a5a on surfaceSubtle: 1.00:1 (3:1 wanted)',
        );
    });

    it('THEME-11: an accent that fails, with no rim set, is drawn in text, not refused', () => {
        expect(themeProblems(NAVY)).toEqual([]);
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
