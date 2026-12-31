/*
 * Offline check of the .local name the unpaired page recommends (docs/specs/only-paired.md,
 * shell.md), at two phones' widths and an iPad's, in Chromium and WebKit. The page is opened as a
 * device the PC doesn't know, over https at a LAN IP address, under the page's own policy:
 *   - PAIRING-100: while it looks only "Connecting to your PC…" is drawn; a name found is above the
 *     code field, its button first (`ui-check-host-switch-layout.mjs` judges the numbers); a name
 *     that can't be opened is not mentioned; a reload with no answer asks again
 *   - PAIRING-101: the try carries no cookie, and Open goes to the name with the path alone
 *   - SHELL-11: staying takes the offer away, puts the focus on the code, and is remembered
 *   - THEME-09: in the app (the demo's own page, as the PC), the browser's bar is the page's
 *     background, the game's theme's included
 * A check that never meets the offer fails, and says so. The demo's daemon is on loopback and
 * the offer is made only at a LAN IP address: the browser is pointed at a made-up one whose
 * requests are carried to the demo's daemon, /api/pairing answers "unpaired", and /api/hostnames
 * answers a made-up name. Screenshots land in `.harness/demo-name-offer-*.png`.
 */

import path from 'node:path';
import { closeRouted } from './close-routed.mjs';
import {
    LOOK_LIMIT_MS,
    judgeBar,
    judgeMet,
    judgeOffer,
    measureBar,
    measureOffer,
} from './ui-check-host-switch-layout.mjs';

/* an address on no network here: only this check's routes answer for it */
const LAN_IP = '192.168.250.7';
/* long, as a PC's name can be: it must wrap inside its button (SHELL-21) */
const PC_NAME = 'mabel-living-room-gaming-pc.local';
const OTHER_PC = 'other-pc.local';
const SIZES = [
    { width: 360, height: 640 },
    { width: 390, height: 844 },
    { width: 820, height: 1180 },
];

export async function checkHostSwitch(engines, { game, port, expect, outDir }) {
    for (const [engine, browser] of Object.entries(engines))
        for (const size of SIZES) {
            const { width } = size;
            const label = `${game}, .local offer, ${engine}, ${width} px`;
            const shot = (page, what) =>
                page.screenshot({
                    path: path.join(outDir, `demo-name-offer-${engine}-${width}-${what}.png`),
                });
            const at = { size, port, label, shot, expect };
            try {
                await checkFound(browser, at);
                await checkNotFound(browser, at);
                await checkBar(browser, { width, port, label, expect });
            } catch (err) {
                expect(label, false, err.message);
            }
        }
}

/** The page at `host`, served by the demo's daemon on loopback: its requests are fetched from
 * there, but `pairing(route)` answers /api/pairing, and `httpsName` is the PC's own name. The
 * context is closed with `closeRouted`. */
export async function serveAtHost(ctx, { host, port, pairing, httpsName }) {
    const local = `127.0.0.1:${port}`;
    await ctx.route(
        url => new URL(url).hostname === host,
        async route => {
            const url = new URL(route.request().url());
            if (url.pathname === '/api/pairing') return pairing(route);
            if (url.pathname === '/api/hostnames')
                return route.fulfill({ json: { names: [OTHER_PC], httpsName } });
            url.protocol = 'http:';
            url.host = local;
            await route.fulfill({ response: await route.fetch({ url: url.href }) });
        },
    );
}

/* In the page: that limit never runs out, so a loaded machine can't end a look this check holds open. */
const withoutLimit = limitMs => {
    const real = window.setTimeout.bind(window);
    window.setTimeout = (run, ms, ...rest) => (ms === limitMs ? 0 : real(run, ms, ...rest));
};

/* The unpaired page at the LAN address, where the PC's name answers as `ping` says. */
async function atAddress(browser, { size, port, label, expect }, ping, look) {
    const otherTried = [];
    const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2 });
    try {
        const pairing = route => route.fulfill({ json: { asker: 'unpaired', hasMain: true } });
        for (const host of [LAN_IP, PC_NAME])
            await serveAtHost(ctx, { host, port, pairing, httpsName: PC_NAME });
        /* another PC's, which this one's host name points at: never to be tried */
        await ctx.route(`https://${OTHER_PC}:${port}/**`, route => {
            otherTried.push(route.request().url());
            return route.fulfill({ json: { ok: true } });
        });
        await ctx.route(`https://${PC_NAME}:${port}/api/ping`, ping);
        await ctx.addInitScript(withoutLimit, LOOK_LIMIT_MS);
        const page = await ctx.newPage();
        await page.goto(`https://${LAN_IP}:${port}/`);
        await look(page);
        expect(label, otherTried.length === 0, `it tried another PC: ${otherTried.join(', ')}`);
    } finally {
        await closeRouted(ctx);
    }
}

async function checkFound(browser, at) {
    const { port, label, shot, expect } = at;
    let answer;
    const held = new Promise(resolve => (answer = resolve));
    const asked = [];
    /* the daemon's own answer (host-names.ts), held until the look has been looked at */
    const ping = async route => {
        asked.push(await route.request().allHeaders());
        await held;
        await route.fulfill({
            json: { ok: true },
            headers: { 'Access-Control-Allow-Origin': '*' },
        });
    };
    await atAddress(browser, at, ping, async page => {
        const offer = page.locator('.name-offer');
        const field = page.locator('.code-entry input');
        await page.getByText('Connecting to your PC…').waitFor();
        await page.waitForTimeout(300);
        expect(label, (await field.count()) === 0, 'the code can be typed while the page looks');
        expect(label, asked.length === 1, `the name was tried ${asked.length} times, not once`);
        await shot(page, 'looking');
        answer();
        await offer.waitFor().catch(() => undefined);
        const measured = await page.evaluate(measureOffer);
        /* a check that never met the offer fails, and says so */
        if (!judgeMet(label, measured, expect)) return;
        judgeOffer(label, { ...measured, name: PC_NAME }, expect);
        await shot(page, 'found');
        expect(label, !('cookie' in asked[0]), 'the try carried a cookie');

        await page.reload();
        await offer.waitFor().catch(() => undefined);
        expect(label, (await offer.count()) === 1, 'not offered again after a reload, unanswered');
        await offer.getByRole('button', { name: 'Open' }).click();
        await page.waitForURL(url => new URL(url).hostname === PC_NAME);
        expect(label, page.url() === `https://${PC_NAME}:${port}/`, `Open went to ${page.url()}`);
        await field.waitFor();
        expect(label, (await offer.count()) === 0, 'offered at the name itself');

        await page.goto(`https://${LAN_IP}:${port}/`);
        await field.waitFor();
        await offer.getByRole('button', { name: 'Stay here and pair' }).click();
        expect(label, (await offer.count()) === 0, 'still there after staying');
        const focused = await field.evaluate(el => el === document.activeElement);
        expect(label, focused, 'staying did not put the focus on the code');
        await page.reload();
        await field.waitFor();
        expect(label, (await offer.count()) === 0, 'offered again after staying');
    });
}

async function checkNotFound(browser, at) {
    const { label, shot, expect } = at;
    let tried = 0;
    const ping = route => {
        tried++;
        return route.abort();
    };
    await atAddress(browser, at, ping, async page => {
        await page.locator('.code-entry input').waitFor();
        expect(label, tried === 1, `a name out of reach was tried ${tried} times, not once`);
        const said = await page.locator('main').textContent();
        expect(label, !said.includes('.local'), 'a name that cannot be opened is mentioned');
        await shot(page, 'not-found');
    });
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
            .waitFor()
            .catch(() => {
                throw new Error('the app never showed its tabs: the browser bar was not checked');
            });
        await page
            .waitForFunction(() => {
                const bar = document.querySelector('meta[name="theme-color"]')?.content;
                const bg = window
                    .getComputedStyle(document.documentElement)
                    .getPropertyValue('--app-bg')
                    .trim();
                return bar !== undefined && bg !== '' && bar.toLowerCase() === bg.toLowerCase();
            })
            .catch(() => undefined);
        judgeBar(label, await page.evaluate(measureBar), expect);
    } finally {
        await closeRouted(ctx);
    }
}
