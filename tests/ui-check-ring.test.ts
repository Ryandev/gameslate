import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    effectiveBackground,
    ringColours,
    ringOverlapProblems,
    ringProblems,
    ringReach,
    unmetSubjects,
} from '../tools/ui-check-ring-judge.mjs';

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

describe('ui-check-ring: a ring stays clear of the words beside its control', () => {
    /* a link at the end of a sentence on a phone, 156 x 16, as the Thinkpad measured it in the old
     * yellow bar: the shape the check judges, now met on the no-game page's games-list link */
    const link = { left: 100, top: 40, right: 256, bottom: 56 };
    const words = { left: 14, top: 40, right: 98, bottom: 56 };
    const wrapped = { left: 14, top: 58, right: 60, bottom: 74 };
    it('STEAMENTRY-03: fails the outside ring and its 9 px band over the words beside the link', () => {
        const reach = ringReach({ outlineOffset: 3, outlineWidth: 3, shadowSpread: 9 });
        expect(reach).toBe(9);
        const out = ringOverlapProblems([
            { name: 'the games link', box: link, reach, texts: [words, wrapped] },
        ]);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain('the games link');
    });
    it('STEAMENTRY-03: passes a ring drawn inside the box, which reaches nothing', () => {
        const reach = ringReach({ outlineOffset: -3, outlineWidth: 3, shadowSpread: 0 });
        expect(reach).toBe(0);
        expect(
            ringOverlapProblems([{ name: 'link', box: link, reach, texts: [words, wrapped] }]),
        ).toEqual([]);
    });
    it('STEAMENTRY-03: a choice row’s own words, under its ring, are not neighbours; a neighbouring sentence under it is', () => {
        const row = { left: 14, top: 100, right: 346, bottom: 150 };
        const own = { left: 50, top: 110, right: 300, bottom: 140, own: true };
        const sentence = { left: 14, top: 90, right: 346, bottom: 104 };
        expect(ringOverlapProblems([{ name: 'row', box: row, reach: 0, texts: [own] }])).toEqual(
            [],
        );
        expect(
            ringOverlapProblems([{ name: 'row', box: row, reach: 0, texts: [own, sentence] }]),
        ).toHaveLength(1);
    });
    it('STEAMENTRY-03: a pill 2 px wider than the space before it clears the full stop, 4 px does not', () => {
        const stop = { left: 14, top: 40, right: 46, bottom: 56 };
        const pill = (padding: number) => ({
            name: 'link',
            box: { left: 48 - padding, top: 38, right: 208, bottom: 58 },
            reach: 0,
            texts: [stop],
        });
        expect(ringOverlapProblems([pill(2)])).toEqual([]);
        expect(ringOverlapProblems([pill(4)])).toHaveLength(1);
    });
    it('STEAMENTRY-03: fails when no control was measured, and says so', () => {
        expect(ringOverlapProblems([])).toEqual(['ring overlap: no control was measured']);
    });
});

describe('ui-check-ring: how a banner link draws its ring', () => {
    it('STEAMENTRY-03: inside its own padded box, on white with dark words, no band', () => {
        const css = readFileSync('packages/web/src/panels/settings-shell.css', 'utf8').replace(
            /\/\*[\s\S]*?\*\//g,
            '',
        );
        const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(m =>
            /\[data-banners\] :is\(a, \.text-link-btn\):focus-visible/.test(m[1] ?? ''),
        )?.[2];
        expect(rule).toMatch(/outline:\s*3px solid var\(--ring-dark\)/);
        expect(rule).toMatch(/outline-offset:\s*-3px/);
        expect(rule).toMatch(/background:\s*var\(--ring-light\)/);
        expect(rule).toMatch(/margin:\s*-2px;/);
        expect(rule).toMatch(/box-shadow:\s*none/);
        /* dark on white, its own background, is what the ring is judged against */
        expect(
            ringProblems([control('banner link', ['rgb(13, 13, 12)'], [['rgb(255, 255, 255)']])]),
        ).toEqual([]);
    });
    it('SHELL-76: the ring rule that draws the dark ring and its band covers the no-game page for a keyboard and for the ring check', () => {
        const css = readFileSync(
            new URL('../packages/web/src/panels/settings-shell.css', import.meta.url),
            'utf8',
        );
        expect(css).toContain('html .no-game-page :focus-visible,');
        /* the ring check measures every page through the pad's data-input (tools/ui-check-ring.mjs), so the page needs the rule to be measured */
        expect(css).toContain("html[data-input='pad'] .no-game-page :focus,");
    });
});

describe('ui-check-ring: the subjects the run must have met', () => {
    const required = [
        {
            what: "the bar's Settings → Plugins button",
            fragment: 'button.text-link-btn "Settings → Plugins"',
        },
        { what: 'the games-list link', fragment: 'a.no-game-link' },
    ];
    it('STEAMENTRY-03: fails a run that measured the games link but not the bar’s button, which stands in a sentence, and names it', () => {
        const out = unmetSubjects(
            [{ name: 'the no-game page: a.no-game-link "mabelguide"' }],
            required,
        );
        expect(out).toHaveLength(1);
        expect(out[0]).toContain('Settings → Plugins');
        expect(out[0]).toContain('never met its subject');
    });
    it('STEAMENTRY-03: passes when every subject was measured, and fails when nothing was', () => {
        expect(
            unmetSubjects(
                [
                    { name: 'x: button.text-link-btn "Settings → Plugins"' },
                    { name: 'x: a.no-game-link "mabelguide"' },
                ],
                required,
            ),
        ).toEqual([]);
        expect(unmetSubjects([], required)).toHaveLength(2);
    });
    it('STEAMENTRY-03: the no-game page’s run requires the bar’s button, the games link, both sides of the switch, Copy and the two under Still stuck', () => {
        const src = readFileSync('tools/ui-check-ring.mjs', 'utf8');
        for (const fragment of [
            'button.text-link-btn "Settings → Plugins"',
            'a.no-game-link',
            'label.choice-row "Windows"',
            'label.choice-row is-chosen "Linux"',
            'no-game-copy',
            '"Ask on Discord"',
            '"Report a problem"',
        ])
            expect(src).toContain(fragment);
        /* and the plugin list is answered empty, or the bar has no button to measure */
        expect(src).toContain("page.route('**/api/plugins'");
    });
});
