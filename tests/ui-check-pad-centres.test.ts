import fs from 'node:fs';
import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';
import { measureCentres } from '../tools/ui-check-pad-box.mjs';

/* PADREF-76: measureCentres run in a real page, on a drawing whose body sits in a scaled group like
 * the pad's (PadDrawing.tsx), where the outer svg's own scale is 1. */

const haveBrowser = fs.existsSync(chromium.executablePath());

/** A pad whose body spans y 20 to 80 (centre 50) in a group scaled by 2; Select's centre is at `y`. */
const page = (y: number, more = '') => `<!doctype html><body style="margin:0">
<div class="pad-board"><svg class="pad-svg" width="400" height="300">
<g transform="translate(10 10) scale(2)">
<path class="pad-body" d="M0 20H100V80H0Z"/>
<g data-button="select"><rect class="pad-k-outline" x="40" y="${y - 5}" width="20" height="10"/></g>${more}
</g></svg></div></body>`;

async function centres(y: number, more = '') {
    const browser = await chromium.launch();
    try {
        const p = await browser.newPage();
        await p.setContent(page(y, more));
        return await p.evaluate(measureCentres);
    } finally {
        await browser.close();
    }
}

describe.skipIf(!haveBrowser)('PADREF-76: measureCentres, in a page', () => {
    it('reports a centred Select as 0 px off', async () => {
        const [select] = await centres(50);
        expect(select?.id).toBe('select');
        expect(Math.abs(select?.off ?? 9)).toBeLessThan(0.5);
    });

    it('counts a 0.6 unit error in the screen pixels of the scaled group: 1.2 px, not 0.6', async () => {
        const [select] = await centres(49.4);
        expect(select?.off).toBeGreaterThan(1.1);
        expect(select?.off).toBeLessThan(1.3);
    });

    it('measures against Square on a pad that has one, not the middle of the band', async () => {
        const square =
            '<g data-button="Square"><circle class="pad-k-outline" cx="80" cy="40" r="8"/></g>';
        expect(await centres(40, square)).toEqual([{ id: 'select', off: 0, against: 'Square' }]);
        expect((await centres(50, square))[0]?.off).toBeCloseTo(-20, 1);
    });

    it("leaves the Super Nintendo's out: its Select is at its true place, below the middle", async () => {
        const y = '<g data-button="Y"><circle class="pad-k-outline" cx="80" cy="50" r="8"/></g>';
        expect(await centres(60, y)).toEqual([]);
        expect(await centres(60)).toHaveLength(1);
    });

    it('reports nothing for a page with no body', async () => {
        const browser = await chromium.launch();
        try {
            const p = await browser.newPage();
            await p.setContent('<div class="pad-board"><svg class="pad-svg"></svg></div>');
            expect(await p.evaluate(measureCentres)).toEqual([]);
        } finally {
            await browser.close();
        }
    });
});
