import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    boxProblems,
    labelProblems,
    linesProblems,
    glyphProblems,
    shoulderProblems,
    type BoxMeasure,
} from '../tools/ui-check-pad-box.mjs';
import { bundle } from '../tools/ui-check-pad-phone-entry.mjs';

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
        const l = { name: 'Wing Smash', long: true, alone: 1, count: 9, plusFirst: false };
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

    it('PADREF-65: names a letter that sticks out of its outline', () => {
        const g = { vb: [0, 0, 80, 60], bb: [2, 2, 70, 50] };
        expect(
            glyphProblems([{ ...g, letter: [20, 10, 30, 20], outline: [4, 8, 60, 40] }]),
        ).toEqual([]);
        expect(
            glyphProblems([{ ...g, letter: [20, 2, 30, 24], outline: [4, 8, 60, 40] }]).join('|'),
        ).toContain('sticks out');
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
        expect(script).toContain('older than pad.css');
    }, 60_000);
});
