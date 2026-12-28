import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    boxProblems,
    centreCountProblems,
    centreProblems,
    labelProblems,
    lineEndProblems,
    linesProblems,
    glyphProblems,
    shoulderProblems,
    type BoxMeasure,
} from '../tools/ui-check-pad-box.mjs';
import { outlineProblems } from '../tools/ui-check-pad-outlines.mjs';
import { CONSOLE, ENTRY, bundle, onConsole } from '../tools/ui-check-pad-phone-entry.mjs';

const TOOLS = path.resolve(import.meta.dirname, '../tools');

const ink = { px: 14, fg: 'rgb(240, 240, 235)', bg: 'rgb(31, 32, 28)' };
const clean: BoxMeasure = {
    chips: [{ text: 'Leap Stone', ...ink }],
    words: [ink],
    arrows: 2,
    cells: ['single tap'],
    columns: [],
    shoulders: [],
    right: 380,
    viewport: 390,
    scrolls: false,
    html: '<div>Cross</div>',
};

describe('PADREF-98: every outline of the controller is in one ink', () => {
    const body = { stroke: 'rgb(42, 35, 22)', fill: 'rgb(232, 222, 197)' };
    const L2 = { id: 'L2', unused: true, stroke: body.stroke, width: 2, opacity: 1 };
    const decor = [{ stroke: body.stroke, opacity: 0.65 }];

    it('passes an unused button outlined as the body is', () => {
        expect(outlineProblems({ body, outlines: [L2], decor })).toEqual([]);
    });

    it('names a paler outline, one with no stroke and one seen through', () => {
        for (const bad of [{ stroke: 'rgb(87, 76, 55)' }, { width: 0 }, { opacity: 0.6 }])
            expect(outlineProblems({ body, outlines: [{ ...L2, ...bad }], decor })).toEqual([
                expect.stringContaining("L2's outline is not drawn"),
            ]);
    });

    it('names a part under 3:1, and a run that saw no pad or no unused button', () => {
        const pale = [{ stroke: body.stroke, opacity: 0.4 }];
        expect(outlineProblems({ body, outlines: [L2], decor: pale }).join()).toContain(':1');
        expect(outlineProblems({ body, outlines: [], decor }).join()).toContain('no unused button');
        expect(outlineProblems(null)).toHaveLength(1);
    });
});

describe('PADREF-48: the box on a phone (the offline check on the built page)', () => {
    it('passes a box with 14 px chips at 4.5:1 inside the screen', () => {
        expect(boxProblems(clean)).toEqual([]);
    });

    it('names text under 14 px, an ink under 4.5:1, a box off the screen and a sideways page', () => {
        const small = { ...clean, chips: [{ text: 'MP', ...ink, px: 11 }] };
        expect(boxProblems(small).join('|')).toContain('11.0 px');
        const faint = { ...clean, words: [{ ...ink, fg: 'rgb(68, 68, 68)' }] };
        expect(boxProblems(faint).join('|')).toContain(':1 (under 4.5)');
        expect(boxProblems({ ...clean, right: 500 }).join('|')).toContain('off the screen');
        expect(boxProblems({ ...clean, scrolls: true }).join('|')).toContain('sideways');
    });

    it('PADREF-50: names a row picture whose shapes lie outside its frame', () => {
        expect(glyphProblems([{ vb: [0, 0, 50, 40], bb: [2, 2, 40, 30] }])).toEqual([]);
        expect(glyphProblems([{ vb: [88, -26, 68, 68], bb: [66, 2, 58, 32] }])[0]).toContain(
            'cut off',
        );
    });

    it('PADREF-63: names a left column that runs under its words', () => {
        const col = { name: 'Wing Smash', gap: -40, spills: false, over: true };
        expect(boxProblems({ ...clean, columns: [col] }).join('|')).toContain('runs under');
        expect(boxProblems({ ...clean, columns: [{ ...col, over: false, gap: 8 }] })).toEqual([]);
    });

    it('PADREF-68: names an icon alone on a line in a long motion, and a line that starts with "+"', () => {
        const l = {
            name: 'Wing Smash',
            long: true,
            alone: 1,
            count: 9,
            plusFirst: false,
            plusLast: false,
        };
        expect(linesProblems([l]).join('|')).toContain('alone on its line');
        expect(linesProblems([{ ...l, plusFirst: true }]).join('|')).toContain('starts with "+"');
        expect(linesProblems([{ ...l, alone: 0 }])).toEqual([]);
    });

    it('PADREF-72, PADREF-73: names a faded label, a lost pill, and a frame round the whole box', () => {
        const ok = { lit: false, weight: 700, pill: true, outerFrame: false, innerFrame: false };
        expect(labelProblems([ok, { ...ok, lit: true, innerFrame: true }])).toEqual([]);
        expect(labelProblems([{ ...ok, weight: 400 }]).join('|')).toContain('bold');
        expect(labelProblems([{ ...ok, pill: false }]).join('|')).toContain('pill');
        expect(
            labelProblems([{ ...ok, lit: true, outerFrame: true, innerFrame: true }]).join('|'),
        ).toContain('whole box');
        expect(labelProblems([{ ...ok, lit: true }]).join('|')).toContain('no frame');
    });

    it('PADREF-76: names Start or Select more than a pixel off the middle of the band', () => {
        expect(
            centreProblems([
                { id: 'select', off: 0.6 },
                { id: 'start', off: -1 },
            ]),
        ).toEqual([]);
        expect(centreProblems([{ id: 'start', off: 57 }]).join('|')).toContain(
            'start is 57.0 px above',
        );
        expect(centreProblems([{ id: 'select', off: -2 }]).join('|')).toContain('below');
    });

    it("PADREF-79: a set titled for a console draws that console's pad", () => {
        expect(onConsole('ps')).toBe('On the PlayStation');
        expect(onConsole('n64')).toBe('On the N64');
        /* a pad with no console name is a mistake in the fixture, not "On the undefined" */
        expect(() => onConsole('xbox')).toThrow(/no console name for pad xbox/);
        const sets = [...ENTRY.matchAll(/title: "(On the [^"]+)",\s*pad: '(\w+)'/g)];
        expect(sets.length).toBeGreaterThan(0);
        for (const [, title, pad] of sets)
            expect(title, `the ${pad} set`).toBe(`On the ${CONSOLE[pad ?? '']}`);
        expect(Object.keys(CONSOLE).sort()).toEqual(['n64', 'ps']);
    });

    it('PADREF-76: a PlayStation pad with fewer than two centres measured is a failure', () => {
        const one = [{ id: 'select', off: 0 }];
        expect(centreCountProblems(true, one).join('|')).toContain('only 1 of Start and Select');
        expect(centreCountProblems(true, [])).toHaveLength(1);
        expect(centreCountProblems(true, [...one, { id: 'start', off: 0 }])).toEqual([]);
        expect(centreCountProblems(false, [])).toEqual([]);
    });

    it('PADREF-85: names a line that ends with "+", its picture on the next', () => {
        const l = {
            name: 'Throw',
            long: false,
            alone: 0,
            count: 4,
            plusFirst: false,
            plusLast: true,
        };
        expect(linesProblems([l]).join('|')).toContain('ends with "+"');
        expect(linesProblems([{ ...l, plusLast: false }])).toEqual([]);
    });

    it('PADREF-84: names a line that ends more than 4 px from its words', () => {
        expect(lineEndProblems([{ key: 'A', gap: 3.9 }])).toEqual([]);
        expect(lineEndProblems([{ key: 'Cross', gap: 17.2 }]).join('|')).toContain(
            '"Cross" ends 17 px short',
        );
    });

    it('PADREF-65: names a letter that sticks out of its outline', () => {
        const g = { vb: [0, 0, 80, 60], bb: [2, 2, 70, 50] };
        expect(
            glyphProblems([{ ...g, letter: [20, 10, 30, 20], outline: [4, 8, 60, 40] }]),
        ).toEqual([]);
        expect(
            glyphProblems([{ ...g, letter: [20, 2, 30, 24], outline: [4, 8, 60, 40] }]).join('|'),
        ).toContain('sticks out');
    });

    it("PADREF-89: names a shoulder picture's letter that is not in the middle of its shape", () => {
        const g = { vb: [0, 0, 80, 60], bb: [2, 2, 70, 50], outline: [4, 8, 60, 40] };
        const middle = { ...g, shoulder: true, letter: [24, 18, 20, 20], capitals: 28 };
        expect(glyphProblems([middle])).toEqual([]);
        expect(glyphProblems([{ ...middle, capitals: 20 }]).join('|')).toContain(
            'not in the middle',
        );
        expect(glyphProblems([{ ...middle, letter: [28, 18, 20, 20] }]).join('|')).toContain(
            'not in the middle',
        );
    });

    it('PADREF-56: names a button written out in the box', () => {
        expect(boxProblems({ ...clean, cells: ['Cross + D-pad'] }).join('|')).toContain('in words');
    });

    it('PADREF-59: names a shoulder drawn over the one in front, see-through or with its bottom stroked', () => {
        const ok = [
            { id: 'L2', index: 0, opacity: 1, edgeFill: 'none', fillStroke: 'none' },
            { id: 'L1', index: 2, opacity: 1, edgeFill: 'none', fillStroke: 'none' },
        ];
        expect(shoulderProblems(ok)).toEqual([]);
        expect(shoulderProblems([{ ...ok[0], index: 3 }, ok[1]]).join('|')).toContain('over L1');
        expect(shoulderProblems([{ ...ok[0], opacity: 0.45 }, ok[1]]).join('|')).toContain(
            'see-through',
        );
        expect(
            shoulderProblems([{ ...ok[0], fillStroke: 'rgb(1, 1, 1)' }, ok[1]]).join('|'),
        ).toContain('stroked');
    });

    it('PADREF-39: names a hidden relic printed as its id', () => {
        expect(boxProblems({ ...clean, html: '<span>wolf</span>' }).join('|')).toContain('its id');
    });

    it('bundles the real PadPanel for a browser, and the script takes breakage appended to the built CSS', async () => {
        const js = await bundle();
        expect(js).toContain('mountPad');
        expect(js).toContain('pad-switch-btn');
        const script = fs.readFileSync(path.join(TOOLS, 'ui-check-pad-phone.mjs'), 'utf8');
        expect(script).toContain('GAMESLATE_PAD_PHONE_CSS');
    }, 60_000);
});
