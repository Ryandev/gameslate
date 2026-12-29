import { describe, expect, it } from 'vitest';
import { pairCodeProblems } from '../tools/ui-check-pair-code.mjs';

/* STEAMENTRY-15: the judge of tools/ui-check-pair-code.mjs fails, on made-up measurements, a code
 * that runs off the screen, one clipped by a box, a Done not in focus and one with no ring. */

const part = (name: string, top: number, height: number, shownShare = 1) => ({
    name,
    box: { top, bottom: top + height, width: 100, height },
    shown: 100 * height * shownShare,
});
const good = {
    viewHeight: 800,
    parts: [part('the QR', 300, 280), part('the typed code', 340, 30), part('Done', 420, 44)],
    doneFocused: true,
    ring: { style: 'solid', width: 3 },
};

describe('ui-check-pair-code: the code on the screen', () => {
    it('passes a code wholly on screen with Done ringed', () => {
        expect(pairCodeProblems('1280x800', good)).toEqual([]);
    });
    it('fails Done flush on the bottom edge of the window, as the Thinkpad measured it (780.09 of 780, 800.00 of 800)', () => {
        for (const [bottom, view] of [
            [780.09, 780],
            [800, 800],
            [792.5, 800],
        ] as const) {
            const m = {
                ...good,
                viewHeight: view,
                parts: [...good.parts.slice(0, 2), part('Done', bottom - 44, 44)],
            };
            const out = pairCodeProblems('x', m);
            expect(out).toHaveLength(1);
            expect(out[0]).toContain('Done');
            expect(out[0]).toContain('clear of the bottom');
        }
        const ok = { ...good, parts: [...good.parts.slice(0, 2), part('Done', 748, 44)] };
        expect(pairCodeProblems('x', { ...ok, viewHeight: 800 })).toEqual([]);
    });
    it('fails the QR running off the bottom, saying how much and where', () => {
        const m = { ...good, parts: [part('the QR', 600, 320, 0.62), ...good.parts.slice(1)] };
        const out = pairCodeProblems('1280x800', m);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain('the QR is 38% off screen');
    });
    it('fails a part that is missing, one with no size, Done not focused and no ring', () => {
        expect(pairCodeProblems('x', { ...good, parts: [] })).toHaveLength(3);
        expect(
            pairCodeProblems('x', {
                ...good,
                parts: [part('the QR', 0, 0), ...good.parts.slice(1)],
            })[0],
        ).toContain('has no size');
        expect(pairCodeProblems('x', { ...good, doneFocused: false })[0]).toContain('not in focus');
        expect(pairCodeProblems('x', { ...good, ring: { style: 'none', width: 0 } })[0]).toContain(
            'no ring',
        );
    });
});
