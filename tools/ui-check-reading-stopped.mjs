/* Offline check of what a stopped reading shows (docs/specs/reports.md, REPORTS-25, 58 to 60) in the
 * real app: the PC's word that a plugin failed a read is put on the demo's live socket (the demo's
 * plugins don't fail). On a phone the line must sit under the tabs on every page, with a Details that
 * opens Settings → Report a problem at the problem, and go when the PC says reading works again. On a
 * phone and an iPad it must say its words in the bar's colour while Mabel tries again and in the danger
 * red once the game has to be started again, and a game never read must have a page that says so, all
 * readable, inside the screen and with a Details a finger can hit. The unit tests hold when the daemon sets and clears it
 * (reading-stopped.test.ts) and the page's handling (ReadingStoppedLine.test.tsx); this holds its
 * wiring and its layout. The screenshots (each line, each page, and where Details lands) are `<outDir>/demo-reading-stopped-*.png`. */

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
const SIZES = { phone: { width: 360, height: 780 }, ipad: { width: 820, height: 1180 } };
const FOUR_MINUTES_MS = 4 * 60_000;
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

/* an element's text colour against what shows behind it, which of the theme's two it is, and whether the
 * words stay inside the screen, all read from the page */
function lookOf(el) {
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
    const isThemed = name => {
        const probe = document.createElement('span');
        probe.style.color = `var(${name})`;
        el.append(probe);
        const colour = window.getComputedStyle(probe).color;
        probe.remove();
        return colour === window.getComputedStyle(el).color;
    };
    const r = el.getBoundingClientRect();
    return {
        ratio: (hi + 0.05) / (lo + 0.05),
        isDanger: isThemed('--danger-text'),
        isOrdinary: isThemed('--accent-text'),
        isInside: r.left >= 0 && r.right <= window.innerWidth && el.scrollWidth <= el.clientWidth,
    };
}

const textOf = locator => locator.textContent().catch(() => null);

function expectReadable(look, { game, at, expect }) {
    expect(game, look.ratio >= MIN_CONTRAST, `${at} its text reads at ${look.ratio.toFixed(2)}:1`);
    expect(game, look.isInside, `${at} its text leaves the screen`);
}

async function expectTouchable(button, { game, at, expect }) {
    const box = await button.boundingBox();
    expect(
        game,
        box !== null && box.width >= MIN_TOUCH_PX && box.height >= MIN_TOUCH_PX,
        `${at} Details is ${box?.width ?? 0}×${box?.height ?? 0} px, under ${MIN_TOUCH_PX}`,
    );
}

const again = (title, end) =>
    `Mabel lost track of ${title}. Your game isn't affected, and Mabel ${end}`;
const startAgain = title => `Your game isn't affected. To try again, save and restart ${title}.`;

/* REPORTS-58, 59: the line over the game's page; REPORTS-60: the title and words of a game never read */
const STATES = [
    {
        name: 'again',
        retryInMs: 0,
        line: title => again(title, 'is trying again.'),
        page: title => [
            `${title} is running`,
            "Mabel can't read it yet, and is trying again. It'll appear here by itself.",
        ],
    },
    {
        name: 'minutes',
        retryInMs: FOUR_MINUTES_MS,
        line: title => again(title, 'tries again in 4 minutes.'),
        page: title => [
            `${title} is running`,
            "Mabel can't read it yet, and tries again in 4 minutes. It'll appear here by itself.",
        ],
    },
    {
        name: 'over',
        retryInMs: null,
        line: title => `Mabel can't read ${title} any more. ${startAgain(title)}`,
        page: title => [`Mabel can't read ${title}`, startAgain(title)],
    },
];

/* a page on the demo's socket, told `stopped` in the PC's greeting. `neverRead`: the greeting names no
 * game that streams, and nothing of one comes after it */
async function openTold(ctx, { url, stopped, neverRead }) {
    const page = await ctx.newPage();
    await page.routeWebSocket('**/ws', ws => {
        const server = ws.connectToServer();
        server.onMessage(m => {
            const msg = typeof m === 'string' ? JSON.parse(m) : null;
            if (msg?.type !== 'hello') return neverRead ? undefined : ws.send(m);
            const greeting = neverRead ? { ...msg, activeGameId: null, lastSession: null } : msg;
            ws.send(JSON.stringify({ ...greeting, readingStopped: stopped }));
        });
        ws.onMessage(m => server.send(m));
    });
    await page.goto(url);
    await page.waitForSelector('[data-panel-tab]');
    return page;
}

async function checkWordsOfLine(page, state, { title, at: where, game, expect }) {
    const at = { game, expect, at: `${where} the line:` };
    const line = page.locator('.reading-stopped');
    await line.waitFor().catch(() => {});
    const said = await textOf(line.locator('p'));
    expect(game, said === state.line(title), `${at.at} it says ${JSON.stringify(said)}`);
    if (said === null) return;
    const look = await line.locator('p').evaluate(lookOf);
    const isRight = state.name === 'over' ? look.isDanger : look.isOrdinary;
    expect(game, isRight, `${at.at} its text isn't in its colour`);
    expectReadable(look, at);
    await expectTouchable(line.getByRole('button', { name: 'Details' }), at);
}

async function checkWordsOfPage(page, state, { title, at: where, game, expect }) {
    const at = { game, expect, at: `${where} a game never read:` };
    const body = page.locator('main.no-game-page');
    /* its own page, once the greeting is in: until then the page waits for a game */
    await body
        .getByRole('button', { name: 'Details' })
        .waitFor()
        .catch(() => {});
    const words = [await textOf(body.locator('h2')), await textOf(body.locator('.no-game-sub'))];
    expect(
        game,
        JSON.stringify(words) === JSON.stringify(state.page(title)),
        `${at.at} the page says ${JSON.stringify(words)}`,
    );
    const lines = await page.locator('.reading-stopped').count();
    expect(game, lines === 0, `${at.at} the line is there too`);
    if (words[0] === null) return;
    for (const part of ['h2', '.no-game-sub'])
        expectReadable(await body.locator(part).evaluate(lookOf), at);
    await expectTouchable(body.getByRole('button', { name: 'Details' }), at);
}

/* every state at every size: the line over the game's page, and the page of a game never read */
async function checkWords({ browser, engine, game, url, root, expect, outDir }) {
    const { plugin, title } = listingOf(root, game);
    for (const [size, viewport] of Object.entries(SIZES)) {
        const ctx = await browser.newContext({ viewport });
        try {
            for (const state of STATES) {
                const { retryInMs } = state;
                const stopped = {
                    gameId: game,
                    plugin,
                    game: title,
                    problemId: PROBLEM_ID,
                    retryInMs,
                };
                const at = `${engine}, a stopped reading, ${size}, ${state.name}:`;
                for (const [kind, check] of [
                    ['line', checkWordsOfLine],
                    ['page', checkWordsOfPage],
                ]) {
                    const page = await openTold(ctx, { url, stopped, neverRead: kind === 'page' });
                    await check(page, state, { title, at, game, expect });
                    const name = `demo-reading-stopped-${engine}-${size}-${kind}-${state.name}.png`;
                    await page.screenshot({ path: path.join(outDir, name) });
                    await page.close();
                }
            }
        } finally {
            await ctx.close();
        }
    }
}

/** REPORTS-25, 58 to 60, in Chrome and WebKit: the words on a phone and an iPad, and on a phone the line
 * on every page, its Details, and its going. */
export async function checkReadingStopped(opts) {
    await checkWords(opts);
    await checkLine(opts);
}

async function checkLine({ browser, engine, game, tabs, url, root, expect, outDir }) {
    const at = `${engine}, the stopped line:`;
    const { pluginId, plugin, title } = listingOf(root, game);
    const stopped = { gameId: game, plugin, game: title, problemId: PROBLEM_ID };
    const ctx = await browser.newContext({ viewport: SIZES.phone });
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
        const line = page.locator('.reading-stopped');
        await line.waitFor().catch(() => {});
        const said = await line
            .locator('p')
            .textContent()
            .catch(() => null);
        expect(
            game,
            said === again(title, 'is trying again.'),
            `${at} it says ${JSON.stringify(said)}`,
        );
        if (said === null) return;
        await checkOnEveryPage(page, { game, tabs, at, expect });
        const details = line.getByRole('button', { name: 'Details' });
        /* the picture on the first page, the Map where a game has one */
        await page.locator('[data-panel-tab]:not([aria-disabled="true"]):visible').first().click();
        await page.waitForTimeout(150);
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
