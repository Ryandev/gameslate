import { describe, expect, it } from 'vitest';
import { qrSheetProblems } from '../tools/ui-check-steam-qr.mjs';

/* STEAMENTRY-21: the judge of tools/ui-check-steam-qr.mjs fails, on made-up measurements, the pop-up
 * on the left side only, off centre, a code too small to scan across a room, a part off the screen,
 * a pop-up that scrolls and a close button not in focus. */

const size = { name: '1920x1080', width: 1920, height: 1080, minQr: 380 };
const part = (name: string, [left, top, right, bottom]: [number, number, number, number]) => ({
    name,
    left,
    top,
    right,
    bottom,
});
const good = {
    view: { width: 1920, height: 1080 },
    backdrop: { left: 0, top: 0, right: 1920, bottom: 1080 },
    sheet: { left: 620, top: 90, right: 1300, bottom: 990, scrollHeight: 900, clientHeight: 900 },
    qr: { width: 450, height: 450 },
    parts: [
        part('the title', [650, 110, 1000, 150]),
        part('the close button', [1240, 110, 1280, 150]),
        part('the code', [735, 170, 1185, 620]),
        part('Copy link', [860, 900, 1060, 940]),
    ],
    closeFocused: true,
};

describe('ui-check-steam-qr: the QR pop-up on a TV', () => {
    it('passes a pop-up centred on the whole screen with a large code, everything on it', () => {
        expect(qrSheetProblems(size, good)).toEqual([]);
    });
    it('fails an overlay on the left side only (the page column, 560 px)', () => {
        const m = {
            ...good,
            backdrop: { ...good.backdrop, right: 560 },
        };
        expect(qrSheetProblems(size, m)).toEqual([
            '1920x1080: the dim overlay covers 0,0 to 560,1080 of 1920x1080, not all of it',
        ]);
    });
    it('fails a pop-up off the centre', () => {
        const m = { ...good, sheet: { ...good.sheet, left: 0, right: 500 } };
        expect(qrSheetProblems(size, m)[0]).toContain('from the centre');
    });
    it('fails a code too small to scan across a room', () => {
        expect(qrSheetProblems(size, { ...good, qr: { width: 304, height: 304 } })).toEqual([
            '1920x1080: the code is 304 px, under 380 px',
        ]);
    });
    it('fails a part off the screen, and a pop-up that scrolls', () => {
        const m = {
            ...good,
            sheet: { ...good.sheet, scrollHeight: 1200, clientHeight: 900 },
            parts: [...good.parts.slice(0, 3), part('Copy link', [860, 1060, 1060, 1100])],
        };
        const out = qrSheetProblems(size, m);
        expect(out).toHaveLength(2);
        expect(out.join(' ')).toContain('Copy link is not wholly on the screen');
        expect(out.join(' ')).toContain('the pop-up scrolls');
    });
    it('fails a close button not in focus, and a run that never met its subject', () => {
        expect(qrSheetProblems(size, { ...good, closeFocused: false })).toEqual([
            '1920x1080: the close button is not in focus',
        ]);
        expect(qrSheetProblems(size, { ...good, parts: good.parts.slice(0, 1) })[0]).toContain(
            'never met its subject',
        );
    });
});
