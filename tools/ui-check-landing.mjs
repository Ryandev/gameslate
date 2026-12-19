/*
 * Offline check of the landing page's first moments (docs/specs/pairing.md, PAIRING-46) in Chrome
 * and WebKit at phone size: from the first frame it's dark and says only "Checking this device…";
 * a try that loads goes on to https with the steps never drawn; a try that fails or never answers
 * shows the steps; with scripts off, or the script blocked, the steps show. The page is the
 * daemon's own (landing-page.ts, bundled here) with its own policy as the header; the network is
 * Playwright's routes, so no PC and no daemon. The unit tests (landing-page.test.ts) hold the
 * timings on a fake clock; this holds what a real browser paints, which jsdom can't.
 * Screenshots land in `.harness/demo-landing-*.png`.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { channels } from './css-colour.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'chimeraos.local:4310';
const LANDING = `http://${HOST}/`;
const SECURE = `https://${HOST}/`;
const PROBE = `${SECURE}tls-probe.png`;
/* 1×1 PNG, as the daemon's probe */
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
);
const PHONE = { width: 390, height: 844 };
const IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
/* room for a loaded machine past the page's own bound */
const ROOM_MS = 20_000;

/** The daemon's landing-page module, bundled from its source. */
async function landingModule() {
    const out = await esbuild.build({
        entryPoints: [path.join(ROOT, 'packages/daemon/src/tls/landing-page.ts')],
        bundle: true,
        platform: 'node',
        format: 'esm',
        write: false,
    });
    const code = out.outputFiles[0]?.text;
    if (code === undefined) throw new Error('esbuild gave no landing page');
    return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

/* Records, before each frame is painted, what the page shows: from the very first frame. */
function recordFrames() {
    const look = () => {
        if (window.location.protocol !== 'http:') return;
        const shows = sel => {
            const el = document.querySelector(sel);
            return el !== null && window.getComputedStyle(el).display !== 'none';
        };
        const bg = window.getComputedStyle(document.documentElement).backgroundColor;
        window.landingFrame({ checking: shows('.check'), steps: shows('main'), bg });
        window.requestAnimationFrame(look);
    };
    window.requestAnimationFrame(look);
}

/**
 * Opens the landing page in a fresh context, its probe answered by `probe` ('load', once a frame
 * is drawn; 'fail'; or 'hang'), and returns the page, its frames and where it went.
 */
async function openLanding(browser, { html, csp, probe, javaScriptEnabled = true, userAgent }) {
    const ctx = await browser.newContext({ viewport: PHONE, javaScriptEnabled, userAgent });
    const frames = [];
    const went = [];
    const held = [];
    await ctx.exposeBinding('landingFrame', (_source, frame) => void frames.push(frame));
    if (javaScriptEnabled) await ctx.addInitScript(recordFrames);
    await ctx.route('**/*', async route => {
        const url = route.request().url();
        if (url === LANDING)
            return route.fulfill({
                contentType: 'text/html; charset=utf-8',
                headers: { 'Content-Security-Policy': csp },
                body: html,
            });
        if (url.startsWith(PROBE)) {
            if (probe === 'fail') return route.abort('connectionrefused');
            if (probe === 'hang') return void held.push(route); /* answered when let go */
            /* load, but only once a frame is drawn, so the check sees what the page drew */
            for (let waited = 0; frames.length === 0 && waited < ROOM_MS; waited += 50)
                await new Promise(r => setTimeout(r, 50));
            return route.fulfill({ contentType: 'image/png', body: PNG });
        }
        if (url.startsWith(SECURE)) {
            went.push(url);
            return route.fulfill({ contentType: 'text/html', body: '<p>the secure app</p>' });
        }
        return route.abort();
    });
    const page = await ctx.newPage();
    await page.goto(LANDING, { waitUntil: 'commit' });
    const release = () => Promise.all(held.splice(0).map(r => r.abort('timedout')));
    return { ctx, page, frames, went, release };
}

async function shows(page) {
    return {
        checking: await page.locator('.check').isVisible(),
        steps: await page.locator('main').isVisible(),
    };
}

/** The colour a screenshot painted at its top left corner, as `rgb()`: read back through the
 * engine's own canvas, as the computed style says what was asked, not what was painted. */
async function paintedCorner(browser, png) {
    const ctx = await browser.newContext();
    try {
        const page = await ctx.newPage();
        return await page.evaluate(async b64 => {
            const img = new window.Image();
            img.src = `data:image/png;base64,${b64}`;
            await img.decode();
            const canvas = window.document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            const g = canvas.getContext('2d');
            g.drawImage(img, 0, 0);
            const [r, gr, b] = g.getImageData(2, 2, 1, 1).data;
            return `rgb(${r}, ${gr}, ${b})`;
        }, png.toString('base64'));
    } finally {
        await ctx.close();
    }
}

/* each drawn part's colours, as the stock theme names them, and the pairs read at AA (PAIRING-46) */
const DRAWN = [
    ['text', 'main', 'color', '--ink'],
    ['notes', '.note', 'color', '--muted'],
    ['link', 'a.download', 'color', '--accent'],
    ['Continue', 'main a.continue', 'color', '--ink-on-accent'],
    ['Continue', 'main a.continue', 'backgroundColor', '--accent'],
    ['device button', '.pick button[aria-pressed="false"]', 'color', '--ink'],
    ['device button', '.pick button[aria-pressed="false"]', 'backgroundColor', '--surface'],
    ['device button', '.pick button[aria-pressed="false"]', 'borderTopColor', '--muted'],
    ['picked device', '.pick button[aria-pressed="true"]', 'color', '--ink-on-accent'],
    ['picked device', '.pick button[aria-pressed="true"]', 'backgroundColor', '--accent'],
];

async function checkColours(page, mod, expect, label) {
    for (const [what, selector, property, name] of DRAWN) {
        const got = await page
            .locator(selector)
            .first()
            .evaluate((el, prop) => window.getComputedStyle(el)[prop], property);
        const want = mod.LANDING_COLOURS[name];
        expect(
            label(`${what}'s ${property}`),
            channels(got).join() === channels(want).join(),
            `was ${got}, not the theme's ${name} ${want}`,
        );
    }
}

/* the try never answers: checking first, dark from the first frame, then the steps */
async function checkHang(browser, engine, { mod, html, expect, outDir, label, isDark }) {
    const hang = await openLanding(browser, { html, csp: mod.LANDING_CSP, probe: 'hang' });
    const { ctx, page, frames } = hang;
    try {
        await page.locator('.check').waitFor({ timeout: ROOM_MS });
        /* WebKit's screenshot waits for the page to finish loading, which the held try stops */
        if (engine === 'chrome')
            await page.screenshot({
                path: path.join(outDir, `demo-landing-${engine}-checking.png`),
            });
        await page.locator('main').waitFor({ timeout: mod.CHECK_FOR_MS + ROOM_MS });
        const first = frames[0];
        expect(label('hang'), first !== undefined, 'no frame recorded');
        if (first !== undefined) {
            expect(label('hang'), isDark(first.bg), `first frame's background was ${first.bg}`);
            expect(
                label('hang'),
                first.checking && !first.steps,
                `first frame showed ${JSON.stringify(first)}`,
            );
        }
        const why = await page.locator('html').getAttribute('data-checked');
        expect(label('hang'), why === 'timed out', `steps shown because "${why}"`);
        expect(label('hang'), !(await shows(page)).checking, 'checking line stayed');
        await hang.release();
        const shot = await page.screenshot({
            path: path.join(outDir, `demo-landing-${engine}-steps.png`),
        });
        const corner = await paintedCorner(browser, shot);
        expect(label('hang'), isDark(corner), `painted ${corner} behind the steps`);
    } finally {
        await ctx.close();
    }
}

/* the try loads: on to https, the steps never drawn */
async function checkLoad(browser, { mod, html, expect, label, isDark }) {
    const { ctx, page, frames, went } = await openLanding(browser, {
        html,
        csp: mod.LANDING_CSP,
        probe: 'load',
    });
    try {
        await page.waitForURL(url => url.protocol === 'https:', { timeout: ROOM_MS });
        expect(label('load'), went[0] === SECURE, `went to ${went[0]}`);
        expect(label('load'), frames.length > 0, 'no frame recorded before it went on');
        const drawn = frames.filter(f => f.steps || !f.checking || !isDark(f.bg));
        expect(label('load'), drawn.length === 0, `drew ${JSON.stringify(drawn[0])}`);
    } finally {
        await ctx.close();
    }
}

/* the try fails: the steps, well before the bound, in the theme's colours; and the steps for an
 * iPhone, by name and by address, for the screenshots */
async function checkFail(browser, engine, { mod, html, htmlByAddress, expect, outDir, label }) {
    for (const [what, page_, userAgent] of [
        ['fail', html, undefined],
        ['iphone', html, IPHONE],
        ['iphone by address', htmlByAddress, IPHONE],
    ]) {
        const { ctx, page } = await openLanding(browser, {
            html: page_,
            csp: mod.LANDING_CSP,
            probe: 'fail',
            userAgent,
        });
        try {
            await page.locator('main').waitFor({ timeout: ROOM_MS });
            const why = await page.locator('html').getAttribute('data-checked');
            expect(label(what), why === 'failed', `steps shown because "${why}"`);
            if (what === 'fail') await checkColours(page, mod, expect, label);
            const name = what.replace(/ /g, '-');
            await page.screenshot({
                path: path.join(outDir, `demo-landing-${engine}-${name}.png`),
                fullPage: true,
            });
        } finally {
            await ctx.close();
        }
    }
}

/* scripts off, and the script refused by a policy that doesn't allow it: the steps, dark */
async function checkWithoutScript(browser, { mod, html, expect, label, isDark }) {
    const csp = mod.LANDING_CSP;
    const blocked = csp.replace(/script-src [^;]+/, "script-src 'none'");
    expect(label('script blocked'), blocked !== csp, 'the policy names no script-src to block');
    for (const [what, opts] of [
        ['scripts off', { javaScriptEnabled: false, csp }],
        ['script blocked', { csp: blocked }],
    ]) {
        const { ctx, page } = await openLanding(browser, { html, probe: 'hang', ...opts });
        try {
            await page.waitForLoadState('load');
            const now = await shows(page);
            expect(label(what), now.steps && !now.checking, `showed ${JSON.stringify(now)}`);
            const bg = await page
                .locator('html')
                .evaluate(el => window.getComputedStyle(el).backgroundColor);
            expect(label(what), isDark(bg), `background was ${bg}`);
        } finally {
            await ctx.close();
        }
    }
}

/** Checks the landing page in each engine (`{ chrome, webkit }`). */
export async function checkLanding(engines, { expect, outDir }) {
    const mod = await landingModule();
    const facts = {
        authorityName: 'GameSlate on chimeraos 2026-12-18',
        host: HOST,
        hostname: 'chimeraos.local',
        namedHost: null,
    };
    const html = mod.landingPage(facts);
    /* the same page as opened by address: its iPhone note names the name (PAIRING-36) */
    const htmlByAddress = mod.landingPage({ ...facts, hostname: '192.168.1.250', namedHost: HOST });
    /* the stock theme's background exactly: a transparent one reads as black, so dark alone
     * wouldn't tell the page set it */
    const stock = channels(mod.LANDING_COLOURS['--app-bg']).join();
    const isDark = css => channels(css).join() === stock;
    for (const [engine, browser] of Object.entries(engines)) {
        const label = what => `landing page, ${engine}, ${what}`;
        const opts = { mod, html, htmlByAddress, expect, outDir, label, isDark };
        try {
            await checkHang(browser, engine, opts);
            await checkLoad(browser, opts);
            await checkFail(browser, engine, opts);
            await checkWithoutScript(browser, opts);
        } catch (err) {
            expect(`landing page, ${engine}`, false, err.message);
        }
    }
}
