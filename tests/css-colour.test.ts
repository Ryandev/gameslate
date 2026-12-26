import { describe, expect, it } from 'vitest';
import { channels, contrast, luminance } from '../tools/css-colour.mjs';

describe('the UI checks read a colour however the browser reports it', () => {
    it.each([
        ['#c8a24a', [200, 162, 74]],
        ['rgb(200, 162, 74)', [200, 162, 74]],
        ['rgba(200, 162, 74, 0.5)', [200, 162, 74]],
        ['rgb(200 162 74 / 0.5)', [200, 162, 74]],
        /* a color-mix(), on a 0-1 scale */
        ['color(srgb 0.784314 0.635294 0.290196)', [200, 162, 74]],
        /* a colour made with relative colour syntax (the pad's halo), grey and white */
        ['oklch(1 0 0)', [255, 255, 255]],
        ['oklch(0.793701 0 0)', [188, 188, 188]],
    ])('%s', (css, rgb) => {
        expect(channels(css).map(Math.round)).toEqual(rgb);
    });

    it('measures a mixed colour as bright as its rgb() twin', () => {
        expect(luminance('color(srgb 1 1 1)')).toBeCloseTo(1);
        expect(contrast('color(srgb 0.256157 0.211608 0.110275)', 'rgb(18, 16, 12)')).toBeCloseTo(
            contrast('rgb(65, 54, 28)', 'rgb(18, 16, 12)'),
            1,
        );
        expect(contrast('#ffffff', '#000000')).toBeCloseTo(21);
    });

    it("refuses a colour it can't read rather than calling it black", () => {
        expect(() => channels('lab(50 20 30)')).toThrow(/can't read/);
    });
});
