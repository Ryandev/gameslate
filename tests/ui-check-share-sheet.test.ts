import { describe, expect, it } from 'vitest';
import { MIN_PX, shareQrProblems } from '../tools/ui-check-share-sheet.mjs';

/* SETTINGS-834: the judge of tools/ui-check-share-sheet.mjs fails, on made-up measurements, a code
 * 0 px high (as a phone on its side drew it), one smaller than scans, one not square, one that cannot be
 * scrolled into the window, and a run that never found a code. */

const code = (width: number, height: number, reachable = true) => ({
    qr: { width, height },
    sheet: { scrolls: true, reachable },
});

describe('SETTINGS-834: ui-check-share-sheet: the code can be scanned', () => {
    it('passes a square at the floor and above, scrolling or not', () => {
        expect(shareQrProblems('x', code(MIN_PX, MIN_PX))).toEqual([]);
        expect(shareQrProblems('x', code(304, 304))).toEqual([]);
        expect(
            shareQrProblems('x', {
                qr: { width: 320, height: 320 },
                sheet: { scrolls: false, reachable: true },
            }),
        ).toEqual([]);
    });
    it('fails a code 0 px high, as 932 x 430 drew it', () => {
        expect(shareQrProblems('932x430', code(320, 0))).toEqual([
            '932x430: the code is 320 x 0 px, nothing to scan',
        ]);
    });
    it('fails a code smaller than the floor, and one that is not square', () => {
        expect(shareQrProblems('x', code(179, 179))[0]).toContain('smaller than the 180 px');
        expect(shareQrProblems('x', code(320, 200))).toEqual([
            'x: the code is not square (320 x 200 px)',
        ]);
    });
    it('fails a code that cannot be scrolled wholly into the window', () => {
        expect(shareQrProblems('x', code(300, 300, false))).toEqual([
            'x: the code cannot be scrolled wholly into the window',
        ]);
    });
    it('fails a run that never found a code, and says so', () => {
        expect(
            shareQrProblems('x', { qr: null, sheet: { scrolls: false, reachable: false } })[0],
        ).toContain('never met its subject');
    });
});

describe('SETTINGS-834: the style of the code, read from the sheet', () => {
    it('never lets the code shrink in the pop-up: it is not a shrinking flex item, is square, has a floor', async () => {
        const { readFileSync } = await import('node:fs');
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
