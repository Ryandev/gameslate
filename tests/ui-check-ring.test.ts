import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { effectiveBackground, ringColours, ringProblems } from '../tools/ui-check-ring-judge.mjs';

/* STEAMENTRY-03: the judge of tools/ui-check-ring.mjs fails, on made-up measurements, a ring that
 * does not keep 3:1 against what is behind it; the numbers are those the lead read off the PC. */

const PALE = 'rgb(242, 242, 242)';
const DARK = 'rgb(31, 32, 28)';
const control = (name: string, ring: string[], behind: string[][]) => ({ name, ring, behind });

describe('ui-check-ring: the ring against what is behind it', () => {
    it('STEAMENTRY-03: fails the white ring on the pale card (1.1:1), as the PC showed it', () => {
        const out = ringProblems([
            control('Add a phone or tablet', ['rgb(255, 255, 255)'], [['rgba(0, 0, 0, 0)', PALE]]),
        ]);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain('Add a phone or tablet');
        expect(out[0]).toContain('1.1');
    });
    it('STEAMENTRY-03: passes a dark outline on a white band, on the pale card and on a dark one', () => {
        const ring = ['rgb(13, 13, 12)', 'rgb(255, 255, 255)'];
        expect(ringProblems([control('A', ring, [[PALE]]), control('B', ring, [[DARK]])])).toEqual(
            [],
        );
    });
    it('STEAMENTRY-03: passes the white ring on a dark card, fails the dark one there', () => {
        expect(ringProblems([control('A', ['rgb(255, 255, 255)'], [[DARK]])])).toEqual([]);
        expect(ringProblems([control('A', ['rgb(13, 13, 12)'], [[DARK]])])).toHaveLength(1);
    });
    it('STEAMENTRY-03: every place the ring is drawn is held to it: outside on a dark page, inside on a pale row', () => {
        const out = ringProblems([
            control('Row', ['rgb(255, 255, 255)'], [[DARK], ['rgba(0, 0, 0, 0)', PALE]]),
        ]);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain('rgb(242, 242, 242)');
    });
    it('STEAMENTRY-03: fails when no control was measured, and says so', () => {
        expect(ringProblems([])).toEqual(['ring contrast: no control was measured']);
    });
    it('STEAMENTRY-03: fails a control with no ring at all, and one with nothing opaque behind it', () => {
        expect(ringProblems([control('A', [], [[DARK]])])[0]).toContain('has no ring');
        expect(ringProblems([control('A', ['rgb(0, 0, 0)'], [['rgba(0, 0, 0, 0)']])])[0]).toContain(
            'no opaque background',
        );
    });
});

describe('ui-check-ring: reading the page', () => {
    it('STEAMENTRY-03: lays translucent backgrounds over the first opaque one', () => {
        expect(effectiveBackground(['rgba(255, 255, 255, 0.5)', 'rgb(0, 0, 0)'])).toBe(
            'rgb(128, 128, 128)',
        );
        expect(effectiveBackground(['rgba(0, 0, 0, 0)', PALE])).toBe(PALE);
        expect(effectiveBackground(['rgba(0, 0, 0, 0)'])).toBeNull();
        /* what lies under an opaque layer is not behind the control */
        expect(effectiveBackground(['rgb(0, 0, 0)', 'rgb(255, 255, 255)'])).toBe('rgb(0, 0, 0)');
        expect(effectiveBackground(['color(srgb 1 1 1 / 0.5)', 'rgb(0, 0, 0)'])).toBe(
            'rgb(128, 128, 128)',
        );
    });
    it('STEAMENTRY-03: reads an outline and the shadows with a spread from the computed style', () => {
        expect(
            ringColours({
                outlineStyle: 'solid',
                outlineWidth: '3px',
                outlineColor: 'rgb(13, 13, 12)',
                boxShadow: 'rgb(255, 255, 255) 0px 0px 0px 9px, rgba(0, 0, 0, 0.3) 0px 2px 4px 0px',
            }),
        ).toEqual(['rgb(13, 13, 12)', 'rgb(255, 255, 255)']);
        expect(
            ringColours({
                outlineStyle: 'none',
                outlineWidth: '3px',
                outlineColor: 'rgb(0, 0, 0)',
                boxShadow: 'none',
            }),
        ).toEqual([]);
    });
});

describe('ui-check-ring: the colours Settings draws the ring in', () => {
    it('STEAMENTRY-03: the dark outline and the light band of settings-shell.css keep 3:1 on the pale card, the dark card and the page', () => {
        const css = readFileSync('packages/web/src/panels/settings-shell.css', 'utf8');
        const colour = (name: string) =>
            css.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];
        const ring = [colour('--ring-dark'), colour('--ring-light')].filter(
            (c): c is string => c !== undefined,
        );
        expect(ring).toHaveLength(2);
        const surfaces = [PALE, DARK, 'rgb(18, 19, 17)', 'rgb(200, 162, 74)'];
        expect(ringProblems(surfaces.map((s, i) => control(`surface ${i}`, ring, [[s]])))).toEqual(
            [],
        );
        /* the old white ring alone would not have */
        expect(ringProblems([control('old', ['#ffffff'], [[PALE]])])).toHaveLength(1);
    });
});
