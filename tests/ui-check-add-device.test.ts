import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    addPageProblems,
    focusProblems,
    helpLinkProblems,
    MIN_QR_PX,
    qrProblems,
    renameProblems,
} from '../tools/ui-check-add-device-judge.mjs';

/* The judges of tools/ui-check-add-device.mjs fail, on made-up measurements, each thing they are
 * there to see (STEAMENTRY-15, 27, SETTINGS-834, 845, 847). */

const ALL = ['the QR code', 'the digits', 'Done'];
const good = {
    viewHeight: 800,
    qr: { width: 200, height: 200 },
    parts: [
        { name: 'the QR code', bottom: 420, shown: 1 },
        { name: 'the digits', bottom: 400, shown: 1 },
        { name: 'Done', bottom: 620, shown: 1 },
    ],
    boxes: 8,
    wide: 0,
    spills: [],
};
const without = (name: string) => good.parts.filter(p => p.name !== name);

describe('SETTINGS-834: a code that scans', () => {
    it('passes a square at the floor and above', () => {
        expect(qrProblems({ width: MIN_QR_PX, height: MIN_QR_PX })).toEqual([]);
        expect(qrProblems({ width: 280, height: 280 })).toEqual([]);
    });
    it('fails a code 0 px high, as a phone on its side drew it, one too small, one not square and none', () => {
        expect(qrProblems({ width: 320, height: 0 })[0]).toContain('smaller than the 180 px');
        expect(qrProblems({ width: 179, height: 179 })[0]).toContain('smaller than the 180 px');
        expect(qrProblems({ width: 320, height: 200 })).toEqual([
            'the code is not square (320 x 200 px)',
        ]);
        expect(qrProblems(null)[0]).toContain('never met its subject');
    });
    it('SETTINGS-834: the style never lets the code shrink: it is no shrinking flex item, is square, has a floor', () => {
        const css = readFileSync('packages/web/src/styles.css', 'utf8').replace(
            /\/\*[\s\S]*?\*\//g,
            '',
        );
        const rule = /\n\.share-qr \{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(rule).toContain('flex: none');
        expect(rule).toContain('aspect-ratio: 1');
        expect(rule).toMatch(/width:\s*max\(180px/);
    });
});

describe('STEAMENTRY-15: Add a device as it opened', () => {
    it('passes a page wholly on screen', () => {
        expect(addPageProblems(good, ALL)).toEqual([]);
    });
    it('fails a part off the screen or missing, but only one that must be there', () => {
        const cut = [...without('Done'), { name: 'Done', bottom: 700, shown: 0.4 }];
        expect(addPageProblems({ ...good, parts: cut }, ALL)).toEqual(['Done is 60% off screen']);
        expect(addPageProblems({ ...good, parts: cut }, ['the QR code'])).toEqual([]);
        expect(addPageProblems({ ...good, parts: without('the digits') }, ALL)).toEqual([
            'the digits was not found',
        ]);
    });
    it('fails Done flush on the bottom edge of the window', () => {
        for (const bottom of [800, 792.5]) {
            const parts = [...without('Done'), { name: 'Done', bottom, shown: 1 }];
            expect(addPageProblems({ ...good, parts }, ALL)[0]).toContain('clear of the bottom');
        }
        const parts = [...without('Done'), { name: 'Done', bottom: 792, shown: 1 }];
        expect(addPageProblems({ ...good, parts }, ALL)).toEqual([]);
    });
    it('fails digits missing, and a page that runs off the side', () => {
        expect(addPageProblems({ ...good, boxes: 7 }, ALL)).toEqual(['7 digits are drawn, not 8']);
        expect(addPageProblems({ ...good, wide: 12 }, ALL)[0]).toContain('12 px off the side');
        expect(addPageProblems({ ...good, spills: ['code-box'] }, ALL)).toEqual([
            'outgrown by what is in it: code-box',
        ]);
    });
});

describe('STEAMENTRY-27: where the focus is', () => {
    const at = (name: string, style = 'solid', width = 3) => ({ name, ring: { style, width } });
    it('fails another control, none, and one with no ring', () => {
        expect(focusProblems('opened', 'Done', at('Done'))).toEqual([]);
        expect(focusProblems('opened', 'Done', at('BODY'))[0]).toContain('not "Done"');
        expect(focusProblems('opened', 'Done', at('Done', 'none', 0))[0]).toContain('no ring');
        expect(focusProblems('opened', 'Done', at('Done', 'solid', 1))[0]).toContain('no ring');
    });
});

describe('SETTINGS-847, SETTINGS-845: the i and the name field', () => {
    const i = { width: 44, height: 44, corners: ['the i', 'the i', 'the i', 'the i'] };
    it('fails an i too small, one the switch covers, and none', () => {
        expect(helpLinkProblems(i)).toEqual([]);
        expect(helpLinkProblems({ ...i, height: 24 })[0]).toContain('under 44');
        const covered = { ...i, corners: ['the switch', 'the i', 'the i', 'the i'] };
        expect(helpLinkProblems(covered)[0]).toContain('meets the switch');
        expect(helpLinkProblems(null)[0]).toContain('never met its subject');
    });
    it('fails a low field, text iOS zooms to, and no field', () => {
        const m = { textPx: 16, controls: [{ name: 'Save', height: 44 }] };
        expect(renameProblems(m)).toEqual([]);
        expect(renameProblems({ ...m, textPx: 15 })[0]).toContain('under 16');
        expect(renameProblems({ ...m, controls: [{ name: 'Save', height: 40 }] })[0]).toContain(
            'Save is 40 px high',
        );
        expect(renameProblems(null)[0]).toContain('never met its subject');
    });
});
