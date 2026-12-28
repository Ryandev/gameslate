import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(
    path.resolve(import.meta.dirname, '../packages/web/src/styles.css'),
    'utf8',
);

describe('THEME-02: a main mission’s detail, drawn at once on the gold page (SPOILERS-83)', () => {
    it('is in the page’s ink there, not the muted grey that read 4.4:1', () => {
        const rule =
            /\[data-frame='page'\] \.goal-item-detail\.sq-fairy-reward,\s*\[data-frame='page'\] \.goal-facts \.sq-fairy-reward\s*\{([^}]*)\}/.exec(
                css,
            );
        expect(rule?.[1]).toMatch(/color:\s*var\(--page-ink\)/);
    });
});

const pictures = fs.readFileSync(
    path.resolve(import.meta.dirname, '../packages/web/src/widgets/step-pictures.css'),
    'utf8',
);

/* sRGB #rrggbb to its relative luminance, and OKLab's L, to push the ink as the CSS does */
const channel = (hex: string, i: number): number => {
    const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string): number =>
    0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
const oklabL = (hex: string): number => {
    const [r, g, b] = [0, 1, 2].map(i => channel(hex, i)) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
};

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
        const deepest = '#947b43'; // Zelda's --page-bottom, held past the first 240 px
        if (ink === undefined) throw new Error('no --page-ink');
        const ratio = (fg: number) => (luminance(deepest) + 0.05) / (fg + 0.05);
        expect(ratio(luminance(ink))).toBeLessThan(4.5);
        const l = oklabL(ink);
        const pushed = l + (l - 0.5) * 0.4;
        /* lightness to luminance: for a near-black grey, L^3 is its luminance */
        expect(ratio(Math.max(0, pushed) ** 3)).toBeGreaterThanOrEqual(4.5);
    });
});
