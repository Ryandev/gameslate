/*
 * Offline check of the offer to open GameSlate by its .local name (docs/specs/shell.md), in the
 * real app with a game streaming, at phone widths in Chromium and WebKit:
 *   - SHELL-22: on a first visit it never shows while the spoiler question is open (the names
 *     are answered while it is), and shows once Continue closes it; it goes while a guide is
 *     being added and comes back after
 *   - SHELL-21: it sits at the top, over the bar's tabs (a tap at a tab's centre lands on it), its
 *     × on screen and reachable; it is drawn on the theme's surface, its text readable, its
 *     Check and × 44 px or more
 *   - SHELL-11: Check on a name this device can't reach says so and stays; × takes it away
 *   - THEME-09: the browser's bar is the page's background, the game's theme's included
 * The offer is made only to a page opened by a LAN IP address, and the demo's daemon is on
 * loopback: the browser is pointed at a made-up LAN address whose requests and WebSocket are
 * carried to the demo's daemon, and /api/hostnames answers a name that never resolves.
 * Screenshots land in `.harness/demo-host-switch-*.png`.
 */

import path from 'node:path';
import { closeRouted } from './close-routed.mjs';
import { contrast, channels } from './css-colour.mjs';

/* an address on no network here: only this check's routes answer for it */
const LAN_IP = '192.168.250.7';
/* long, as a PC's name can be: it must wrap and leave the × on screen (SHELL-21) */
const PC_NAME = 'gameslate-living-room-gaming-pc.local';
const UNREACHABLE = `${PC_NAME} isn't reachable from this device. Staying on the IP address.`;
const WIDTHS = [360, 390];
const MIN_TOUCH_PX = 44;
const WCAG_AA_TEXT = 4.5;

export async function checkHostSwitch(engines, { game, port, expect, outDir }) {
    for (const [engine, browser] of Object.entries(engines))
        for (const width of WIDTHS) {
            const label = `${game}, .local offer, ${engine}, ${width} px`;
            try {
                await checkAt(browser, { width, port, label, outDir, engine, expect });
            } catch (err) {
                expect(label, false, err.message);
            }
        }
}

/* The page at LAN_IP, served by the demo's daemon on loopback: its HTTP requests are fetched
 * from there, and its WebSocket is bridged to there, message for message. */
async function serveFromLanIp(ctx, port, namesHeld) {
    const local = `127.0.0.1:${port}`;
    const onLanIp = url => new URL(url).hostname === LAN_IP;
    await ctx.route(onLanIp, async route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/hostnames') {
            await namesHeld;
            return route.fulfill({ json: { names: [PC_NAME] } });
        }
        url.host = local;
        await route.fulfill({ response: await route.fetch({ url: url.href }) });
    });
    await ctx.route(
        url => new URL(url).hostname === PC_NAME,
        route => route.abort(),
    );
    await ctx.routeWebSocket(onLanIp, page => {
        const url = new URL(page.url());
        url.host = local;
        const daemon = new globalThis.WebSocket(url.href);
        daemon.binaryType = 'arraybuffer';
        const queued = [];
        daemon.onopen = () => queued.splice(0).forEach(m => daemon.send(m));
        daemon.onmessage = e =>
            page.send(typeof e.data === 'string' ? e.data : Buffer.from(e.data));
        daemon.onclose = () => page.close().catch(() => undefined);
        page.onMessage(m =>
            daemon.readyState === globalThis.WebSocket.OPEN ? daemon.send(m) : queued.push(m),
        );
        page.onClose(() => daemon.close());
    });
}

/* In the page: whether the offer was ever in it at the same time as a pop-up, however briefly. */
function watchForOverlap() {
    window.__offerOverPopUp = false;
    new window.MutationObserver(() => {
        if (
            document.querySelector('.host-switch-toast') &&
            document.querySelector('[role="dialog"].spoiler-ask, [role="dialog"].guide-add')
        )
            window.__offerOverPopUp = true;
    }).observe(document, { childList: true, subtree: true });
}

async function checkAt(browser, { width, port, label, outDir, engine, expect }) {
    const ctx = await browser.newContext({
        viewport: { width, height: 800 },
        deviceScaleFactor: 2,
    });
    try {
        let releaseNames;
        await serveFromLanIp(ctx, port, new Promise(r => (releaseNames = r)));
        await ctx.addInitScript(watchForOverlap);
        const page = await ctx.newPage();
        const named = page.waitForResponse(r => new URL(r.url()).pathname === '/api/hostnames');
        /* Recovered: awaited below; when a step before that fails, that step is the news, and this
         * one's rejection as the page closes must not end the whole run (#914) */
        named.catch(() => undefined);
        await page.goto(`http://${LAN_IP}:${port}/`);
        const offer = page.locator('.host-switch-toast');
        const question = page.locator('[role="dialog"].spoiler-ask');
        await question.waitFor().catch(() => {
            throw new Error(
                'no first-visit spoiler question: this check needs a game that asks it',
            );
        });
        /* the names arrive while the question is open, so the offer is due behind it */
        releaseNames();
        await named;
        await question.getByRole('button', { name: 'Continue' }).click();
        await offer.waitFor();
        /* SHELL-22 */
        expect(label, !(await overlapped(page)), 'the offer showed over the spoiler question');
        expectLayout(label, await offerLayout(page), expect);
        await page.screenshot({
            path: path.join(outDir, `demo-host-switch-${engine}-${width}.png`),
        });
        await checkAddGuide(page, offer, label, expect);
        /* SHELL-11: the behaviour around it is unchanged */
        await offer.getByRole('button', { name: 'Check' }).click();
        await page.getByText(UNREACHABLE).waitFor();
        await offer.getByRole('button', { name: 'Dismiss' }).click();
        expect(label, (await offer.count()) === 0, 'still there after ×'); /* SHELL-11 */
    } finally {
        await closeRouted(ctx);
    }
}

const overlapped = page => page.evaluate(() => window.__offerOverPopUp);

/* SHELL-22: adding a guide is a pop-up too; the offer is back once it's cancelled. At phone
 * widths the offer covers the bar's + (SHELL-21), so the click goes to it directly, as a tap on a
 * tablet, where the + sits clear of the offer, would */
async function checkAddGuide(page, offer, label, expect) {
    await page.locator('[data-add-guide]').dispatchEvent('click');
    const adding = page.locator('[role="dialog"].guide-add');
    await adding.waitFor();
    expect(label, !(await overlapped(page)), 'the offer showed over adding a guide'); /* SHELL-22 */
    await adding.getByRole('button', { name: 'Cancel' }).click();
    await offer.waitFor();
}

/* where the offer and the bar are, which tabs a tap at their centre finds the offer over, whether
 * its × is on screen and reached by a tap, and the browser bar's colour beside the page's */
function offerLayout(page) {
    return page.evaluate(() => {
        const offer = document.querySelector('.host-switch-toast');
        const bar = document.querySelector('.fm-topbar');
        const close = offer.querySelector('.host-switch-close');
        const style = window.getComputedStyle(offer);
        const box = el => el.getBoundingClientRect();
        const hitAtCentre = el => {
            const r = box(el);
            return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        };
        const x = close && box(close);
        return {
            offerTop: box(offer).top,
            barTop: box(bar).top,
            barBottom: box(bar).bottom,
            tabs: bar.querySelectorAll('.fm-tab').length,
            /* the tabs on screen whose centre a tap finds the offer over */
            covered: [...bar.querySelectorAll('.fm-tab')]
                .filter(el => box(el).width > 0 && box(el).right <= window.innerWidth)
                .filter(el => offer.contains(hitAtCentre(el))).length,
            hasClose: close !== null,
            closeOnScreen:
                x !== null &&
                x.left >= 0 &&
                x.top >= 0 &&
                x.right <= window.innerWidth &&
                x.bottom <= window.innerHeight,
            closeReached: close !== null && close.contains(hitAtCentre(close)),
            barColour: document.querySelector('meta[name="theme-color"]')?.content ?? 'none',
            appBg: window
                .getComputedStyle(document.documentElement)
                .getPropertyValue('--app-bg')
                .trim(),
            ground: style.backgroundColor,
            ink: window.getComputedStyle(offer.querySelector('p')).color,
            surface: window
                .getComputedStyle(document.documentElement)
                .getPropertyValue('--surface')
                .trim(),
            buttons: [...offer.querySelectorAll('button')].map(b => [box(b).width, box(b).height]),
        };
    });
}

function expectLayout(label, n, expect) {
    expect(
        label,
        n.barColour !== 'none' && channels(n.barColour).join() === channels(n.appBg).join(),
        `the browser's bar is ${n.barColour}, the page ${n.appBg}`,
    ); /* THEME-09 */
    /* SHELL-21 */
    expect(
        label,
        n.offerTop >= n.barTop && n.offerTop < n.barBottom,
        `the offer starts at ${n.offerTop}px, not over the bar (${n.barTop}-${n.barBottom}px)`,
    );
    expect(
        label,
        n.tabs > 0 && n.covered > 0,
        `a tap at a tab's centre finds the offer over ${n.covered} of ${n.tabs} tabs`,
    );
    expect(label, n.hasClose, 'it has no ×');
    expect(label, n.closeOnScreen, 'its × is off the screen');
    expect(label, n.closeReached, 'a tap at its × reaches something else');
    expect(
        label,
        channels(n.ground).join() === channels(n.surface).join(),
        `the offer is drawn on ${n.ground}, not the theme's surface ${n.surface}`,
    );
    expect(
        label,
        contrast(n.ink, n.ground) >= WCAG_AA_TEXT,
        `its text is ${contrast(n.ink, n.ground).toFixed(2)}:1 on its ground`,
    );
    expect(
        label,
        n.buttons.length === 2 &&
            n.buttons.every(([w, h]) => w >= MIN_TOUCH_PX && h >= MIN_TOUCH_PX),
        `its buttons are ${n.buttons.map(b => b.map(Math.round).join('×')).join(', ')} px`,
    );
}
