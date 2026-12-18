/* Offline check of a pairing link that pairs nothing (docs/specs/pairing.md, PAIRING-42), in
 * the real app at phone and iPad sizes: the refusal is said at the top of the page in the PC's
 * words, outlasts a passing message, stays when another page is opened, has a × a finger can
 * hit, and goes when it's tapped. The demo's daemon is plain http on loopback, so it refuses
 * every code (PAIRING-12): a real refusal, from the real route. The unit tests
 * (usePairingLink.test.tsx) hold the hook; this holds its wiring into the shell and its layout.
 * Screenshots land in `.harness/demo-pairing-refused-*.png`. */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* where ui-check-demo.mjs keeps its screenshots */
const OUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.harness');

const WINDOWS = [
    /* the narrowest phone in use (iPhone SE): the PC's sentence wraps here */
    { name: 'phone', width: 320, height: 568 },
    { name: 'ipad', width: 820, height: 1180 },
];
/* the PC's refusal of a code over plain http (pairing.ts) */
const REFUSAL = 'A pairing code is taken only over the secure address.';
/* longer than the 2.2 s a passing message lasts (useToast.ts) */
const OUTLAST_TOAST_MS = 3000;
const MIN_TOUCH_PX = 44;

export async function checkPairingRefused(engines, port, expect) {
    const url = `http://localhost:${port}/#pair=${'A'.repeat(22)}`;
    for (const [engine, browser] of Object.entries(engines))
        for (const win of WINDOWS) {
            const label = `pairing refusal, ${engine}, ${win.name}`;
            try {
                await checkInWindow(browser, { win, url, label, engine, expect });
            } catch (err) {
                expect(label, false, err.message);
            }
        }
}

async function checkInWindow(browser, { win, url, label, engine, expect }) {
    const ctx = await browser.newContext({ viewport: { width: win.width, height: win.height } });
    try {
        const page = await ctx.newPage();
        await page.goto(url);
        const banner = page.locator('.pairing-refused[role="alert"]');
        await banner.waitFor({ timeout: 5000 });
        expect(label, (await banner.locator('p').textContent()) === REFUSAL, 'not the PC’s words');
        expect(label, new URL(page.url()).hash === '', 'the code stayed in the address bar');
        await page.waitForTimeout(OUTLAST_TOAST_MS);
        expect(label, await banner.isVisible(), 'gone with the passing message');
        await page.locator('[data-panel-tab="settings"]').first().click();
        await page.locator('.settings-card').first().waitFor();
        expect(label, await banner.isVisible(), 'gone when another page opened');
        const close = banner.getByRole('button', { name: 'Dismiss' });
        const box = await close.boundingBox();
        expect(
            label,
            box !== null && box.width >= MIN_TOUCH_PX && box.height >= MIN_TOUCH_PX,
            `the × is ${box?.width ?? 0}×${box?.height ?? 0} px, under ${MIN_TOUCH_PX}`,
        );
        /* the sentence wraps beside the ×, which stays on screen */
        const fits = await banner.evaluate(el => {
            const text = el.querySelector('p')?.getBoundingClientRect();
            const x = el.querySelector('button')?.getBoundingClientRect();
            if (!text || !x) return false;
            return text.left >= 0 && text.right <= x.left + 0.5 && x.right <= window.innerWidth;
        });
        expect(label, fits, 'the sentence runs under the × or the × off the screen');
        await page.screenshot({
            path: path.join(OUT_DIR, `demo-pairing-refused-${engine}-${win.name}.png`),
        });
        await close.click();
        expect(label, (await banner.count()) === 0, 'still there after ×');
    } finally {
        await ctx.close();
    }
}
