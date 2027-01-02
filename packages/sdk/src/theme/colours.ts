/* eslint-disable mabel/no-manual-guard -- tools/ui-check-bar.mjs loads this file with Node alone, which can't resolve the sdk index (code-quality.md, "Guards") */
import type { PackTheme, ThemeColour } from './theme.js';

/*
 * Measuring a pack's theme as the app draws it (docs/game-skins.md in the core, the UI checklist):
 * WCAG contrast for text on what it sits on, and CIELAB distance so two games never share a look.
 * Plugins hold their themes to these in a test (the template's plugin/theme.test.ts). Why: in
 * mabelguide-n64 nine games first failed the 4.5:1 page lettering, Body Harvest and Star Fox 64 were
 * 8.4 apart (both navy with a blue accent), and Star Fox's green accent made a selected tab read
 * as done (2026-12-10, 11).
 */

/** WCAG AA for body text. */
export const MIN_TEXT_CONTRAST = 4.5;
/** The app is dark only: a base brighter than this reads as a light theme. */
export const MAX_BASE_LUMINANCE = 0.03;
/** Below this mean CIELAB distance over the seed colours, two games' shells read as one. */
export const MIN_THEME_DELTA_E = 12;

/** Text on what it sits on, as the app draws it. */
export const THEME_TEXT_PAIRS: ReadonlyArray<readonly [ThemeColour, ThemeColour]> = [
    ['ink', 'appBg'],
    ['ink', 'surface'],
    ['ink', 'surfaceSubtle'],
    ['muted', 'appBg'],
    ['muted', 'surface'],
    ['accent', 'appBg'],
    ['accent', 'surface'],
    ['activeInk', 'activeBg'],
    ['highlight', 'appBg'],
    ['pageInk', 'pageTop'],
    ['pageInk', 'pageBottom'],
];

/** The colours a game's look is seeded from, which two games must not share. */
export const THEME_SEED_COLOURS: readonly ThemeColour[] = [
    'appBg',
    'accent',
    'pageTop',
    'pageBottom',
];

/**
 * The current tab's plate (SHELL-16 in the core's docs/specs/shell.md): this share of the frame's
 * colour (a 'page' frame's top, any other frame's trim) mixed into the base, as styles.css's
 * `.fm-tab.active` draws it.
 */
export const TAB_PLATE_TINT = 0.13;
/** The plate against the bar (panelBg), as a contrast ratio: enough to find, too little to outshine
 * a gold icon. The core's offline UI check (tools/ui-check-bar.mjs) holds the drawn bar to these. */
export const TAB_PLATE_LIFT = { min: 1.08, max: 1.35 } as const;

/**
 * A missing item's name on its slot (ITEMS-03, greyed): this share of the way from the slot's ink
 * to its fill, as the web app sets `--slot-muted` for a theme with its own slot colours.
 */
export const SLOT_MUTED_SHARE = 0.3;
/** An item's picture against its slot (THEME-08): WCAG's 3:1 for what isn't text. */
export const MIN_ICON_CONTRAST = 3;
/** The rim round the item in use against the slot and the card behind it (THEME-11): 3:1, as for a picture. */
export const MIN_RIM_CONTRAST = 3;

/* the app's done greens sit at a CIELAB hue of 139-143; yellows (Mario Party's pale one, 101) don't */
const DONE_GREEN_HUE = { min: 115, max: 170 } as const;
const DONE_GREEN_MIN_CHROMA = 25;

export type Lab = readonly [l: number, a: number, b: number];

function channels(hex: string): [number, number, number] {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (m === null) throw new Error(`${hex} isn't a #rrggbb colour`);
    return [parseInt(m[1] ?? '', 16), parseInt(m[2] ?? '', 16), parseInt(m[3] ?? '', 16)];
}

const toHex = (rgb: readonly number[]) =>
    `#${rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** A blend of two colours, `t` of the way from `a` to `b`. */
export function mixColours(a: string, b: string, t: number): string {
    const cb = channels(b);
    return toHex(channels(a).map((v, i) => v + ((cb[i] ?? v) - v) * t));
}

/** WCAG 2 relative luminance. */
export function luminance(hex: string): number {
    return luminanceOf(channels(hex));
}

/* of unrounded 0-255 channels, as the browser measures a color-mix() */
function luminanceOf(rgb: readonly number[]): number {
    const [r, g, b] = rgb.map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** WCAG 2 contrast ratio, 1 to 21, either way round. */
export function contrast(a: string, b: string): number {
    return contrastOf(luminance(a), luminance(b));
}

function contrastOf(a: number, b: number): number {
    const [hi, lo] = [a, b].sort((x, y) => y - x);
    return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** How far the current tab's plate stands off the bar, as a contrast ratio (TAB_PLATE_LIFT). */
export function tabPlateLift(base: string, tint: string, bar: string): number {
    const cb = channels(tint);
    const plate = channels(base).map((v, i) => v + ((cb[i] ?? v) - v) * TAB_PLATE_TINT);
    return contrastOf(luminanceOf(plate), luminance(bar));
}

/** sRGB → CIELAB (D65), where distance matches how different two colours look. */
export function cielab(hex: string): Lab {
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const [r = 0, g = 0, b = 0] = channels(hex).map(v => lin(v / 255));
    const f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** CIE76 colour difference: about 2.3 is just noticeable, 100 is black to white. */
export function deltaE(a: string, b: string): number {
    const la = cielab(a);
    const lb = cielab(b);
    return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
}

/** Whether a colour reads as the app's "done" green (a saturated hue between yellow and cyan). */
export function isDoneGreen(hex: string): boolean {
    const [, a, b] = cielab(hex);
    const hue = (Math.atan2(b, a) * 180) / Math.PI;
    return (
        Math.hypot(a, b) > DONE_GREEN_MIN_CHROMA &&
        hue > DONE_GREEN_HUE.min &&
        hue < DONE_GREEN_HUE.max
    );
}

/* a pair's colour, or a problem naming it: an unset colour falls back to the app's default, which
 * the plugin can't see, so a theme that is checked sets every colour a pair names */
function colourOf(theme: PackTheme, role: ThemeColour, problems: string[]): string | undefined {
    const value = theme.colors?.[role];
    if (value === undefined) problems.push(`${role} isn't set`);
    return value;
}

/** A missing item's name on a slot of the theme's own colours (SLOT_MUTED_SHARE). */
export function slotMutedInk(slotInk: string, slotBg: string): string {
    return mixColours(slotInk, slotBg, SLOT_MUTED_SHARE);
}

/**
 * How far a game's pictures stand off the slot they sit on (THEME-08), as a contrast ratio, and a
 * tab icon off its chip in the bar (the same colour): the
 * slot (slotBg, else the surface) against the pictures' mean luminance, which only the plugin can
 * measure, from the pictures its asset code builds. Throws when the theme sets neither colour.
 */
export function slotIconContrast(theme: PackTheme, iconLuminance: number): number {
    const slot = theme.colors?.slotBg ?? theme.colors?.surface;
    if (slot === undefined)
        throw new Error('a theme measured for its slots sets slotBg or surface');
    return contrastOf(luminance(slot), iconLuminance);
}

/* THEME-08: a theme with its own slot colours sets both, and its names read on the slot, a missing
 * one's greyed name too. Unset, a slot is the surface with the ink, which the text pairs check */
function slotProblems(theme: PackTheme, problems: string[]): void {
    const { slotBg, slotInk } = theme.colors ?? {};
    if (slotBg === undefined && slotInk === undefined) return;
    const bg = colourOf(theme, 'slotBg', problems);
    const ink = colourOf(theme, 'slotInk', problems);
    if (bg === undefined || ink === undefined) return;
    const pairs: Array<[string, string]> = [
        ['slotInk', ink],
        ['a missing name (slotMutedInk)', slotMutedInk(ink, bg)],
    ];
    for (const [name, fg] of pairs) {
        const ratio = contrast(fg, bg);
        if (ratio < MIN_TEXT_CONTRAST) problems.push(`${name} on slotBg: ${ratio.toFixed(2)}:1`);
    }
}

/* what the rim on a slot is seen against (THEME-11): the slot, and the card behind it, which is a
 * page frame's gradient (unset is a page, as plateProblem reads it) or the surface. A colour the
 * theme doesn't set isn't measured: the app's stock one is out of the plugin's sight. */
function rimGrounds(theme: PackTheme): Array<[string, string]> {
    const colors = theme.colors ?? {};
    const slot: Array<[string, string | undefined]> =
        colors.slotBg === undefined ? [['surface', colors.surface]] : [['slotBg', colors.slotBg]];
    const card: Array<[string, string | undefined]> =
        (theme.frame ?? 'page') === 'page'
            ? [
                  ['pageTop', colors.pageTop],
                  ['pageBottom', colors.pageBottom],
              ]
            : [['surface', colors.surface]];
    return [...slot, ...card].flatMap(([name, value]) =>
        value === undefined ? [] : [[name, value] satisfies [string, string]],
    );
}

function rimSeen(rim: string, grounds: ReadonlyArray<readonly [string, string]>): boolean {
    return grounds.every(([, ground]) => contrast(rim, ground) >= MIN_RIM_CONTRAST);
}

/**
 * The colour the app draws the rim round the item in use in (THEME-10, THEME-11): the theme's
 * `equippedRim`, else its accent, while that is seen (3:1) against the slot and the card behind it,
 * else the theme's own text colour (the slot's ink when the theme has its own slot colours).
 * Undefined when the theme sets no colour to choose from, and the app's stock accent is drawn.
 */
export function equippedRimColour(theme: PackTheme): string | undefined {
    const colors = theme.colors ?? {};
    const wanted = colors.equippedRim ?? colors.accent;
    if (wanted === undefined) return undefined;
    if (rimSeen(wanted, rimGrounds(theme))) return wanted;
    return colors.slotBg === undefined ? colors.ink : colors.slotInk;
}

/* THEME-11: a rim a theme sets itself is seen, or named; the accent that fails is no fault, the app
 * draws the text colour instead */
function rimProblems(theme: PackTheme, problems: string[]): void {
    const rim = theme.colors?.equippedRim;
    if (rim === undefined) return;
    for (const [name, ground] of rimGrounds(theme)) {
        const ratio = contrast(rim, ground);
        if (ratio < MIN_RIM_CONTRAST)
            problems.push(`equippedRim ${rim} on ${name}: ${ratio.toFixed(2)}:1 (3:1 wanted)`);
    }
}

/* SHELL-16: the current tab's plate, neither lost on the bar nor brighter than its icon. Why: Doom's
 * first theme (idtech1 0.7.0, 2026-12-12) passed every rule here and failed the core's UI check at
 * 1.04:1, a dim page's top tinting the plate barely off a bar 3% lighter than the base */
function plateProblem(theme: PackTheme, problems: string[]): void {
    /* unset is a page, as the web app draws it (theme.ts: a game without a frame gets the pages) */
    const tintRole = (theme.frame ?? 'page') === 'page' ? 'pageTop' : 'trim';
    const base = colourOf(theme, 'appBg', problems);
    const tint = colourOf(theme, tintRole, problems);
    const bar = colourOf(theme, 'panelBg', problems);
    if (base === undefined || tint === undefined || bar === undefined) return;
    const lift = tabPlateLift(base, tint, bar);
    if (lift < TAB_PLATE_LIFT.min || lift > TAB_PLATE_LIFT.max)
        problems.push(
            `the current tab's plate (${tintRole} on appBg) stands ${lift.toFixed(2)}:1 off panelBg (${TAB_PLATE_LIFT.min}-${TAB_PLATE_LIFT.max} wanted)`,
        );
}

/**
 * Everything wrong with one theme: text below 4.5:1 on what it sits on (an item's slot of the
 * theme's own colours included), a base too light for the dark app, an accent in the done green, a
 * current-tab plate lost on the bar or too bright. Empty when it passes.
 */
export function themeProblems(theme: PackTheme): string[] {
    const problems: string[] = [];
    const base = colourOf(theme, 'appBg', problems);
    if (base !== undefined && luminance(base) >= MAX_BASE_LUMINANCE)
        problems.push(
            `appBg ${base} is too light for the dark app (luminance ${luminance(base).toFixed(3)})`,
        );
    const accent = colourOf(theme, 'accent', problems);
    if (accent !== undefined && isDoneGreen(accent))
        problems.push(`accent ${accent} reads as the done green: pick another hue`);
    for (const [text, under] of THEME_TEXT_PAIRS) {
        const fg = colourOf(theme, text, problems);
        const bg = colourOf(theme, under, problems);
        if (fg === undefined || bg === undefined) continue;
        const ratio = contrast(fg, bg);
        if (ratio < MIN_TEXT_CONTRAST) problems.push(`${text} on ${under}: ${ratio.toFixed(2)}:1`);
    }
    plateProblem(theme, problems);
    slotProblems(theme, problems);
    rimProblems(theme, problems);
    return [...new Set(problems)];
}

/** The mean CIELAB distance between two themes' seed colours. Throws on an unset seed. */
export function themeDistance(a: PackTheme, b: PackTheme): number {
    const seed = (t: PackTheme, role: ThemeColour) => {
        const value = t.colors?.[role];
        if (value === undefined) throw new Error(`a theme compared by its seeds sets ${role}`);
        return value;
    };
    const total = THEME_SEED_COLOURS.reduce(
        (sum, role) => sum + deltaE(seed(a, role), seed(b, role)),
        0,
    );
    return total / THEME_SEED_COLOURS.length;
}

/** Every two themes closer than MIN_THEME_DELTA_E, as `a / b: distance`. */
export function themesTooClose(themes: ReadonlyArray<{ id: string; theme: PackTheme }>): string[] {
    return themes.flatMap((a, i) =>
        themes.slice(i + 1).flatMap(b => {
            const distance = themeDistance(a.theme, b.theme);
            return distance < MIN_THEME_DELTA_E
                ? [`${a.id} / ${b.id}: ${distance.toFixed(1)}`]
                : [];
        }),
    );
}

export interface ThemeSeeds {
    /** the page behind everything: a dark colour from the game's own screens */
    base: string;
    /** what is picked: the current tab, links, the cursor. Never red (danger) or green (done). */
    accent: string;
    /** a section's page, top to bottom; keep both ends in one tone range, or no lettering reads
     * at both */
    page: readonly [string, string];
}

const INK = '#f4f1e6';
const WHITE = '#ffffff';
const BLACK = '#000000';
const LIGHT_PAGE_INK = '#fff8e6';

/* the page's lettering, dark or light: whichever reads worse at its weaker end loses, as a title
 * can sit anywhere down a long page */
function pageInkFor(top: string, bottom: string): string {
    const dark = mixColours(bottom, BLACK, 0.82);
    const weakest = (ink: string) => Math.min(contrast(ink, top), contrast(ink, bottom));
    return weakest(dark) >= weakest(LIGHT_PAGE_INK) ? dark : LIGHT_PAGE_INK;
}

/**
 * A whole theme from four seeds (mabelguide-n64's 28 games use this design): surfaces, borders,
 * muted text, the page's rim and its lettering are worked out, not picked per game, so no game
 * pairs two colours that don't read. `themeProblems` still checks the result.
 */
export function themeFromSeeds({ base, accent, page }: ThemeSeeds): PackTheme {
    const [pageTop, pageBottom] = page;
    return {
        colors: {
            appBg: base,
            panelBg: mixColours(base, WHITE, 0.03),
            mapBg: mixColours(base, WHITE, 0.05),
            surface: mixColours(base, WHITE, 0.09),
            surfaceSubtle: mixColours(base, WHITE, 0.14),
            border: mixColours(base, WHITE, 0.2),
            borderStrong: mixColours(base, accent, 0.45),
            ink: INK,
            muted: mixColours(INK, base, 0.3),
            accent,
            activeBg: accent,
            activeInk: mixColours(base, BLACK, 0.4),
            trim: accent,
            pageTop,
            pageBottom,
            pageRim: mixColours(pageBottom, BLACK, 0.35),
            pageInk: pageInkFor(pageTop, pageBottom),
            cursor: mixColours(accent, WHITE, 0.35),
            highlight: mixColours(accent, WHITE, 0.2),
        },
        frame: 'page',
    };
}
