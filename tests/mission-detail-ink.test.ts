import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const here = import.meta.dirname;
const css = fs.readFileSync(path.resolve(here, '../packages/web/src/styles.css'), 'utf8');
const pictures = fs.readFileSync(
    path.resolve(here, '../packages/web/src/widgets/step-pictures.css'),
    'utf8',
);

/* sRGB #rrggbb <-> linear channels, WCAG luminance, and OKLab, to push the ink as the CSS does */
const channel = (hex: string, i: number): number => {
    const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
type Rgb = [number, number, number];
const linearOf = (hex: string): Rgb => [channel(hex, 0), channel(hex, 1), channel(hex, 2)];
const lumOf = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

function toOklab([r, g, b]: Rgb): Rgb {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}
function fromOklab([L, a, b]: Rgb): Rgb {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
        clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ];
}
/** `oklch(from ink calc(l + (l - 0.5) * 0.4) c h)`: the lightness pushed away from the middle. */
const pushed = (ink: string): Rgb => {
    const [L, a, b] = toOklab(linearOf(ink));
    return fromOklab([L + (L - 0.5) * 0.4, a, b]);
};
/** the weaker of the ink's contrasts at the page's two ends (a title can sit anywhere down it) */
const weakest = (ink: Rgb, top: string, bottom: string): number =>
    Math.min(ratio(lumOf(ink), lumOf(linearOf(top))), ratio(lumOf(ink), lumOf(linearOf(bottom))));

describe('THEME-02: a stop of the step trail on the gold page (a stop has no panel)', () => {
    it('pushes the page ink on, as the stop’s words below it are', () => {
        const rule =
            /\[data-frame='page'\] \.step-trail \.step-stop \.guide-entry-title\s*\{([^}]*)\}/.exec(
                pictures,
            );
        expect(rule?.[1]).toMatch(
            /oklch\(from var\(--page-ink\) calc\(l \+ \(l - 0\.5\) \* 0\.4\) c h\)/,
        );
    });

    it('the ink as it is reads 4.4:1 on the gold’s deepest part, and pushed on 4.5 or more', () => {
        const ink = /--page-ink:\s*(#[0-9a-f]{6})/i.exec(css)?.[1];
        if (ink === undefined) throw new Error('no --page-ink');
        /* Zelda's page: --page-top to --page-bottom; past the first 240 px the bottom holds */
        expect(ratio(lumOf(linearOf(ink)), lumOf(linearOf('#947b43')))).toBeLessThan(4.5);
        expect(weakest(pushed(ink), '#dcc88c', '#947b43')).toBeGreaterThanOrEqual(4.5);
    });

    /* [top, bottom, ink] of the five themes the push has least room on, out of the 42 the plugin
     * builds draw (their page seeds, with pageInkFor's choice of ink); the worst of all 42 is the
     * first, and no theme gets less than it had */
    const themes: ReadonlyArray<readonly [string, string, string]> = [
        ['#dcc88c', '#947b43', '#1a1712'],
        ['#8ec2ff', '#4a7fe0', '#0d1728'],
        ['#c4b4ff', '#8a70e8', '#19142a'],
        ['#d8d2c4', '#8f877a', '#1a1816'],
        ['#8a5a2a', '#5a3410', '#fff8e6'],
    ];
    it.each(themes)(
        '%s to %s with %s: the push never reads worse, and reads 4.5 or more',
        (top, bottom, ink) => {
            const before = weakest(linearOf(ink), top, bottom);
            const after = weakest(pushed(ink), top, bottom);
            expect(after).toBeGreaterThanOrEqual(before - 0.001);
            expect(after).toBeGreaterThanOrEqual(4.5);
        },
    );
});
