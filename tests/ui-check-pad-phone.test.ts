import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { boxProblems, type BoxMeasure } from '../tools/ui-check-pad-box.mjs';
import { bundle } from '../tools/ui-check-pad-phone-entry.mjs';

const TOOLS = path.resolve(import.meta.dirname, '../tools');

const ink = { px: 14, fg: 'rgb(240, 240, 235)', bg: 'rgb(31, 32, 28)' };
const clean: BoxMeasure = {
    chips: [{ text: 'Leap Stone', ...ink }],
    words: [ink],
    arrows: 2,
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
