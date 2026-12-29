/*
 * Offline check of the offer to open GameSlate by its .local name (docs/specs/shell.md,
 * only-paired.md), at phone widths in Chromium and WebKit. The offer is made on the unpaired page
 * (PAIRING-100), never inside the app, so this opens the page as a device the PC doesn't know,
 * over https at a LAN IP address:
 *   - SHELL-21: it sits at the top of the page, above the code field, with no bar to lie over; its
 *     × on screen and reachable; it is drawn on the theme's surface, its text readable, its Check
 *     and × 44 px or more (`ui-check-host-switch-layout.mjs` judges the numbers)
 *   - SHELL-11: Check on a name this device can't reach says so and stays; × takes it away
 *   - THEME-09: in the app (the demo's own page, as the PC), the browser's bar is the page's
 *     background, the game's theme's included
 * A check that never meets the offer fails, and says so. The demo's daemon is on loopback and
 * the offer is made only to a LAN IP address: the browser is pointed at a made-up one whose
 * requests are carried to the demo's daemon, /api/pairing answers "unpaired", and /api/hostnames
 * answers a name that never resolves. Screenshots land in `.harness/demo-host-switch-*.png`.
 */

import path from 'node:path';
import { closeRouted } from './close-routed.mjs';
import {
    judgeBar,
    judgeMet,
    judgeOffer,
    measureBar,
    measureOffer,
} from './ui-check-host-switch-layout.mjs';

/* an address on no network here: only this check's routes answer for it */
const LAN_IP = '192.168.250.7';
/* long, as a PC's name can be: it must wrap and leave the × on screen (SHELL-21) */
const PC_NAME = 'gameslate-living-room-gaming-pc.local';
const UNREACHABLE = `${PC_NAME} isn't reachable from this device. Staying on the IP address.`;
const WIDTHS = [360, 390];
const WAIT_MS = 15000;
const BAR_SETTLE_MS = 8000;

export async function checkHostSwitch(engines, { game, port, expect, outDir }) {
    for (const [engine, browser] of Object.entries(engines))
        for (const width of WIDTHS) {
            const label = `${game}, .local offer, ${engine}, ${width} px`;
            try {
                await checkUnpaired(browser, { width, port, label, outDir, engine, expect });
                await checkBar(browser, { width, port, label, expect });
            } catch (err) {
                expect(label, false, err.message);
            }
        }
}

/* The page at LAN_IP, over https, served by the demo's daemon on loopback: its requests are
 * fetched from there, but the PC says this device is not paired, and gives its name. */
async function serveFromLanIp(ctx, port) {
    const local = `127.0.0.1:${port}`;
    await ctx.route(
        url => new URL(url).hostname === LAN_IP,
        async route => {
            const url = new URL(route.request().url());
            if (url.pathname === '/api/pairing')
                return route.fulfill({ json: { asker: 'unpaired', hasMain: true } });
            if (url.pathname === '/api/hostnames')
                return route.fulfill({ json: { names: [PC_NAME] } });
            url.protocol = 'http:';
            url.host = local;
            await route.fulfill({ response: await route.fetch({ url: url.href }) });
        },
    );
    await ctx.route(
        url => new URL(url).hostname === PC_NAME,
        route => route.abort(),
    );
}

async function checkUnpaired(browser, { width, port, label, outDir, engine, expect }) {
    const ctx = await browser.newContext({
        viewport: { width, height: 800 },
        deviceScaleFactor: 2,
    });
    try {
        await serveFromLanIp(ctx, port);
        const page = await ctx.newPage();
        await page.goto(`https://${LAN_IP}:${port}/`);
        const offer = page.locator('.host-switch-toast');
        await offer.waitFor({ timeout: WAIT_MS }).catch(() => undefined);
        const measured = await page.evaluate(measureOffer);
        /* a check that never met the offer fails, and says so */
        if (!judgeMet(label, measured, expect)) return;
        judgeOffer(label, measured, expect);
        await page.screenshot({
            path: path.join(outDir, `demo-host-switch-${engine}-${width}.png`),
        });
        /* SHELL-11: Check on a name that can't be reached says so and stays; × takes it away */
        await offer.getByRole('button', { name: 'Check' }).click();
        await page.getByText(UNREACHABLE).waitFor({ timeout: WAIT_MS });
        await offer.getByRole('button', { name: 'Dismiss' }).click();
        expect(label, (await offer.count()) === 0, 'still there after ×');
    } finally {
        await closeRouted(ctx);
    }
}

/* THEME-09, in the app as the PC's own page: the bar takes the theme's background, once the
 * game's theme is applied */
async function checkBar(browser, { width, port, label, expect }) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    try {
        const page = await ctx.newPage();
        await page.goto(`http://127.0.0.1:${port}/`);
        await page
            .locator('.fm-topbar .fm-tab')
            .first()
            .waitFor({ timeout: WAIT_MS })
            .catch(() => {
                throw new Error('the app never showed its tabs: the browser bar was not checked');
            });
        await page
            .waitForFunction(
                () => {
                    const bar = document.querySelector('meta[name="theme-color"]')?.content;
                    const bg = window
                        .getComputedStyle(document.documentElement)
                        .getPropertyValue('--app-bg')
                        .trim();
                    return bar !== undefined && bg !== '' && bar.toLowerCase() === bg.toLowerCase();
                },
                undefined,
                { timeout: BAR_SETTLE_MS },
            )
            .catch(() => undefined);
        judgeBar(label, await page.evaluate(measureBar), expect);
    } finally {
        await closeRouted(ctx);
    }
}
