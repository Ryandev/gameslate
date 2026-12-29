/* Offline check of the stopped line (docs/specs/reports.md, REPORTS-25) in the real app at a
 * phone's width: the PC's word that a plugin failed a read is put on the demo's live socket (the
 * demo's plugins don't fail), and the line must sit under the tabs on every page in the danger red,
 * readable, with a Details a finger can hit that opens Settings → Report a problem at the problem, and go
 * when the PC says reading works again. The unit tests hold when the daemon sets and clears it
 * (reading-stopped.test.ts) and the page's handling (ReadingStoppedLine.test.tsx); this holds its
 * wiring and its layout. The phone's screenshots (the line, and where Details lands) are `<outDir>/demo-reading-stopped-*.png`. */

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { idOf } from './ui-check-nav.mjs';
import {
    LANDING_WAIT_MS,
    describeLanding,
    landed,
    measureLanding,
} from './ui-check-reading-landing.mjs';

const MIN_TOUCH_PX = 44;
/* WCAG AA for body text */
const MIN_CONTRAST = 4.5;
const PROBLEM_ID = 3;
/* how long the bar has to offer every page: a busy laptop's WebKit is slow, not broken */
const PAGES_LIMIT_MS = 60_000;
const PAGES_POLL_MS = 100;
/* and the line to go, once the PC says reading works again */
const GONE_MS = 30_000;

/* the problem the line points at, as the PC lists it: plain objects, as in ui-check-reports.mjs */
const problemsFor = (pluginId, gameId) => ({
    coreVersion: 'dev',
    os: 'linux x64',
    problems: [
        {
            id: PROBLEM_ID + 1,
            status: 'new',
            record: {
                source: 'plugin',
                plugin: { id: pluginId, version: '1.0.0', sdkApi: 5 },
                problem: { kind: 'over-time', gameId },
            },
        },
        {
            id: PROBLEM_ID,
            status: 'new',
            record: {
                source: 'plugin',
                plugin: { id: pluginId, version: '1.0.0', sdkApi: 5 },
                problem: { kind: 'threw', gameId, line: 12 },
            },
        },
    ],
});

/** The plugin that lists `game`, and the names its listing gives: the line's own words. */
function listingOf(root, game) {
    const dir = path.join(root, 'dist/plugins');
    for (const id of fs.readdirSync(dir)) {
        const file = path.join(dir, id, 'manifest.json');
        if (!fs.existsSync(file)) continue;
        const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
        const listed = manifest.games.find(g => g.id === game);
        if (listed) return { pluginId: manifest.id, plugin: manifest.name, title: listed.title };
    }
    throw new Error(`no built plugin lists ${game}`);
}

/* the line's text colour against what shows behind it, both read from the page */
function lineContrast(el) {
    const parse = c => {
        const m = c.match(/[\d.]+/g)?.map(Number) ?? [];
        if (c.startsWith('color(')) return [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1];
        return [m[0], m[1], m[2], m[3] ?? 1];
    };
    /* the backgrounds from the page's root up to the line, laid one over the other */
    const layers = [];
    for (let n = el; n; n = n.parentElement)
        layers.unshift(window.getComputedStyle(n).backgroundColor);
    let bg = [0, 0, 0];
    for (const layer of layers) {
        const [r, g, b, a] = parse(layer);
        bg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
    }
    const lum = ([r, g, b]) => {
        const lin = v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const fg = parse(window.getComputedStyle(el).color);
    const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const danger = window
        .getComputedStyle(document.documentElement)
        .getPropertyValue('--danger-text')
        .trim();
    const probe = document.createElement('span');
    probe.style.color = danger;
    document.body.append(probe);
    const dangerColour = window.getComputedStyle(probe).color;
    probe.remove();
    return {
        ratio: (hi + 0.05) / (lo + 0.05),
        isDanger: window.getComputedStyle(el).color === dangerColour,
    };
}

/** REPORTS-25, in Chrome and WebKit at a phone's width. */
export async function checkReadingStopped({
    browser,
    engine,
    game,
    tabs,
    url,
    root,
    expect,
    outDir,
}) {
    const at = `${engine}, the stopped line:`;
    const { pluginId, plugin, title } = listingOf(root, game);
    const stopped = { gameId: game, plugin, game: title, problemId: PROBLEM_ID };
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
    try {
        const page = await ctx.newPage();
        let socket = null;
        await page.routeWebSocket('**/ws', ws => {
            socket = ws;
            const server = ws.connectToServer();
            server.onMessage(m => {
                ws.send(m);
                if (typeof m === 'string' && JSON.parse(m).type === 'hello')
                    ws.send(JSON.stringify({ type: 'game:reading', stopped }));
            });
            ws.onMessage(m => server.send(m));
        });
        const body = JSON.stringify(problemsFor(pluginId, game));
        await page.route('**/api/problems', r =>
            r.fulfill({ contentType: 'application/json', body }),
        );
        await page.goto(url);
        await page.waitForSelector('[data-panel-tab]');
        const line = page.locator('.reading-stopped[role="alert"]');
        await line.waitFor().catch(() => {});
        const said = await line
            .locator('p')
            .textContent()
            .catch(() => null);
        expect(
            game,
            said === `${plugin} stopped reading ${title}.`,
            `${at} it says ${JSON.stringify(said)}`,
        );
        if (said === null) return;
        await checkOnEveryPage(page, { game, tabs, at, expect });
        const look = await line.evaluate(lineContrast);
        expect(game, look.isDanger, `${at} its text isn't the theme's danger colour`);
        expect(
            game,
            look.ratio >= MIN_CONTRAST,
            `${at} its text reads at ${look.ratio.toFixed(2)}:1`,
        );
        const details = line.getByRole('button', { name: 'Details' });
        const box = await details.boundingBox();
        expect(
            game,
            box !== null && box.width >= MIN_TOUCH_PX && box.height >= MIN_TOUCH_PX,
            `${at} Details is ${box?.width ?? 0}×${box?.height ?? 0} px, under ${MIN_TOUCH_PX}`,
        );
        /* the picture on the first page, the Map where a game has one */
        await page.locator('[data-panel-tab]:not([aria-disabled="true"]):visible').first().click();
        await page.waitForTimeout(150);
        await page.screenshot({
            path: path.join(outDir, `demo-reading-stopped-${engine}-phone.png`),
        });
        await growAboveOnceInView(page);
        await details.click();
        const grown = await waitForGrowth(page);
        expect(game, grown, `${at} Details never brought the problem on screen to test it`);
        await checkLanded(page, { game, at, expect });
        await page.screenshot({
            path: path.join(outDir, `demo-reading-stopped-${engine}-about.png`),
        });
        socket?.send(JSON.stringify({ type: 'game:reading', stopped: null }));
        await line.waitFor({ state: 'detached', timeout: GONE_MS }).catch(() => {});
        expect(game, (await line.count()) === 0, `${at} still there once reading works again`);
    } finally {
        await ctx.close();
    }
}

/* Settings' sections above the list can grow after the app has scrolled to the row (they did in
 * WebKit, leaving it thousands of pixels down): grow the page above it on purpose, in the first
 * frame the row is on screen, with the browser's scroll anchoring off */
async function growAboveOnceInView(page) {
    await page.evaluate(id => {
        const until = window.performance.now() + 10_000;
        const watch = () => {
            const row = document.getElementById(`problem-${id}`);
            const r = row?.getBoundingClientRect();
            const scroller = row?.closest('.settings-page');
            const onScreen = r && r.top >= 0 && r.bottom <= window.innerHeight;
            if (onScreen && scroller instanceof window.HTMLElement) {
                scroller.style.overflowAnchor = 'none';
                const above = document.createElement('div');
                /* flex: none, or a flex column squeezes it to nothing */
                above.style.cssText = 'flex: none; height: 6000px';
                scroller.prepend(above);
                window.__gsGrownAbove = true;
                return;
            }
            if (window.performance.now() < until) window.requestAnimationFrame(watch);
        };
        window.requestAnimationFrame(watch);
    }, PROBLEM_ID);
}

async function waitForGrowth(page) {
    return page
        .waitForFunction(() => window.__gsGrownAbove === true, null, { timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
}

/* the ids of the tabs a player could tap now */
const liveTabs = page =>
    page
        .locator('[data-panel-tab]:not([aria-disabled="true"]):visible')
        .evaluateAll(els => [...new Set(els.map(e => e.getAttribute('data-panel-tab')))]);

/** The pages the bar offers, once they are the `want`ed ones, or as they stand `limitMs` on: until
 * the game streams all but Settings are disabled, and until its pack loads there's no Ref, so a
 * list read as the line showed left Ref unchecked, in some runs only (#914). */
export async function pagesOnceAll(page, want, limitMs = PAGES_LIMIT_MS) {
    const same = ids => [...ids].sort().join() === [...want].sort().join();
    const end = performance.now() + limitMs;
    let ids = await liveTabs(page);
    while (!same(ids) && performance.now() < end) {
        await page.waitForTimeout(PAGES_POLL_MS);
        ids = await liveTabs(page);
    }
    return { ids, all: same(ids) };
}

/* under the tabs on every page the bar offers, Settings too */
async function checkOnEveryPage(page, { game, tabs, at, expect }) {
    const want = [...tabs.map(idOf), 'settings'];
    const { ids, all } = await pagesOnceAll(page, want);
    expect(game, all, `${at} the bar offers ${ids.join(', ')}, not ${want.join(', ')}`);
    for (const name of ids) {
        await page.locator(`[data-panel-tab="${name}"]`).first().click();
        await page.waitForTimeout(150);
        const placed = await page.evaluate(() => {
            const line = document.querySelector('.reading-stopped')?.getBoundingClientRect();
            const bar = document
                .querySelector('.fm-panel-tabs')
                ?.closest('header')
                ?.getBoundingClientRect();
            return line && bar ? { gap: line.top - bar.bottom, right: line.right } : null;
        });
        expect(
            game,
            placed !== null && placed.gap >= -0.5 && placed.gap <= 1 && placed.right <= 360.5,
            `${at} on ${name} it isn't under the tabs within the screen (${JSON.stringify(placed)})`,
        );
    }
}

/* Details: Settings, Report a problem open, the problem's row marked, focused and on screen. The app keeps the
 * row in view while the page settles (up to SETTLE_LIMIT_MS), so one wait in the page, longer than
 * that, reads everything in the frame it ends on; a failure prints the numbers (REPORTS-52). */
async function checkLanded(page, { game, at, expect }) {
    await page
        .locator(`#problem-${PROBLEM_ID}`)
        .waitFor()
        .catch(() => {});
    const m = await page.evaluate(measureLanding, { id: PROBLEM_ID, waitMs: LANDING_WAIT_MS });
    expect(
        game,
        m.reportOpen,
        `${at} Details didn't open Settings → Report a problem (${describeLanding(m)})`,
    );
    expect(game, landed(m), `${at} Details didn't land on the problem (${describeLanding(m)})`);
}
