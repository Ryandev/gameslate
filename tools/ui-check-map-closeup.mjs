/*
 * The Map's close pictures of rooms (docs/specs/map.md, MAP-614 to MAP-620), in Chromium and WebKit
 * on a phone and an iPad: the demo's Woodfall Temple "Close Rooms" floor has made-up rooms with two
 * generated pictures each (tools/make-demo-closeups.mjs). The Map is zoomed in past the layer's
 * `from`, panned to the far side and back, zoomed out, and put in Outline. A sampler in the page
 * looks at every frame. It fails when a close picture is asked for before the zoom, for the room
 * held back by the spoiler level or the one the build has not listed, when no room is ever drawn
 * (a check that never met its subject fails and says so), when a frame has a room with neither
 * drawing, when the pictures drawn pass the budget, when they are not all gone a second after the
 * zoom out, or when Outline draws or asks for one. A full run in which an engine at a size met no
 * picture fails too (`mapCloseUpUnreached`). The judging is pure: tests/ui-check-map-closeup.test.ts
 * runs it on made-up samples. Run alone: `node tools/ui-check-map-closeup.mjs` after `yarn build`.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { MODE_BUTTON } from './ui-check-map-tools.mjs';
import { settledWidth, viewportWidth, zoomByKeys } from './ui-check-map-zoom.mjs';
import { openPanel } from './ui-check-nav.mjs';

export const SIZES = [
    ['iPad', { width: 1180, height: 820 }],
    ['phone', { width: 390, height: 844 }],
];
export const CLOSEUP_GAME = '2ship2harkinian';
const FLOOR_NAME = 'Close Rooms';
/* the layer's `from` is 2, and a zoom under 0.9 x from is "back out" (MAP-606) */
const ZOOMED_IN = 3.2;
const ZOOMED_OUT = 1.05;
export const BUDGET_BYTES = 64 * 1024 * 1024;
/* MAP-611: dropped within a second of the zoom out */
export const DROP_WITHIN_MS = 1000;
const PICTURE_WAIT_MS = 15_000;
/* the rooms the spoiler level shows whole and the build lists, and the two it never asks for */
const SHOWN_CELLS = ['hall_nw', 'hall_ne', 'hall_sw', 'hall_se', 'hall_mid', 'hall_unbuilt'];
const NEVER_ASKED = ['hall_held', 'hall_unbuilt'];
const ENGINES = ['chrome', 'webkit'];
const where = (engine, size) => `${engine}, ${size}`;
const reachedAt = new Set();

/** The run's failures when, in a full run, an engine at a size met no close picture (MAP-620). */
export function mapCloseUpUnreached(onlyGames, reached = reachedAt) {
    if (onlyGames) return [];
    return ENGINES.flatMap(engine => SIZES.map(([size]) => where(engine, size)))
        .filter(at => !reached.has(at))
        .map(at => `ui-check-map-closeup met no close picture, ${at} (MAP-620)`);
}

/** The room a close picture's file name is of: `close-hall-nw-s` is `hall_nw`. */
export const roomOfPicture = id =>
    id
        .replace(/^close-/, '')
        .replace(/-[sl]$/, '')
        .replace('-', '_');

/**
 * The verdicts of one run. `r`: `requests` (picture ids asked for, in order), `requestsBeforeZoom`,
 * `drawnAtZoom` and `drawnFar` (rooms with a picture on the page), `neither` (rooms a frame had no
 * drawing of), `maxBytes`, `droppedMs` (null: never), `outline` ({ drawn, requests }).
 */
export function judgeCloseUp(at, r, expect) {
    /* MAP-620: a run that met no picture measured nothing, which is a failure, not a pass */
    expect(
        r.drawnAtZoom.length > 0,
        `${at}: the floor drew no close picture, so nothing was measured (MAP-620)`,
    );
    if (r.drawnAtZoom.length === 0) return;
    expect(
        r.requestsBeforeZoom === 0,
        `${at}: ${r.requestsBeforeZoom} close pictures were asked for before the zoom reached the layer's from (MAP-615)`,
    );
    const asked = r.requests.map(roomOfPicture).filter(room => NEVER_ASKED.includes(room));
    const shown = [...r.drawnAtZoom, ...r.drawnFar].filter(room => NEVER_ASKED.includes(room));
    expect(
        asked.length === 0 && shown.length === 0,
        `${at}: the room held back by the spoiler level or the one the build has not listed was asked for or drawn: ${[...new Set([...asked, ...shown])].join(', ')} (MAP-615)`,
    );
    expect(
        r.drawnAtZoom.includes('hall_mid'),
        `${at}: the room in the middle of the screen had no close picture once zoomed in (MAP-614)`,
    );
    expect(
        r.drawnFar.includes('hall_se'),
        `${at}: panning to the far side drew no close picture there (MAP-608)`,
    );
    expect(
        r.neither.length === 0,
        `${at}: a frame had a room with neither drawing: ${r.neither.join(', ')} (MAP-614)`,
    );
    expect(
        r.maxBytes <= BUDGET_BYTES,
        `${at}: the pictures drawn held ${r.maxBytes} bytes, over the budget of ${BUDGET_BYTES} (MAP-610)`,
    );
    expect(
        r.droppedMs !== null && r.droppedMs <= DROP_WITHIN_MS,
        `${at}: the pictures were ${r.droppedMs === null ? 'never' : `${r.droppedMs} ms`} gone after the zoom out, not within ${DROP_WITHIN_MS} ms (MAP-611, MAP-616)`,
    );
    expect(
        r.outline.drawn === 0 && r.outline.requests === 0,
        `${at}: Outline drew ${r.outline.drawn} close pictures and asked for ${r.outline.requests} (MAP-618)`,
    );
}

/* in the page: looks at every frame, from now until `closeUpSampler.stop` */
function installSampler({ shown }) {
    const state = { neither: {}, maxBytes: 0, stopped: false };
    const tick = () => {
        const svg = document.querySelector('.map-ground > svg.map-rendered-cells');
        if (svg) {
            const flat = new Set(
                [...svg.querySelectorAll('clipPath [data-cell]')].map(el =>
                    el.getAttribute('data-cell'),
                ),
            );
            const done = new Set();
            let bytes = 0;
            for (const room of document.querySelectorAll(
                '.map-ground > .map-closeup [data-close-cell]',
            )) {
                const img = room.querySelector('img');
                if (img && img.complete && img.naturalWidth > 0) {
                    done.add(room.getAttribute('data-close-cell'));
                    bytes += img.naturalWidth * img.naturalHeight * 4;
                }
            }
            state.maxBytes = Math.max(state.maxBytes, bytes);
            for (const cell of shown)
                if (!flat.has(cell) && !done.has(cell)) state.neither[cell] = true;
        }
        if (!state.stopped) window.requestAnimationFrame(tick);
    };
    window.closeUpSampler = state;
    window.requestAnimationFrame(tick);
    return null;
}

const drawnRooms = page =>
    page.evaluate(() =>
        [...document.querySelectorAll('.map-ground > .map-closeup [data-close-cell]')]
            .filter(room => room.querySelector('img')?.complete)
            .map(room => room.getAttribute('data-close-cell')),
    );

const imagesOnPage = page => page.locator('.map-ground img.map-closeup-img').count();

async function waitFor(page, ok, timeoutMs = PICTURE_WAIT_MS) {
    const until = globalThis.performance.now() + timeoutMs;
    while (globalThis.performance.now() < until) {
        if (await ok()) return true;
        await page.waitForTimeout(100);
    }
    return false;
}

async function showCloseRooms(page) {
    const select = page.locator('.map-floors select.fl-select');
    if (await select.count()) {
        const label = await select
            .locator('option', { hasText: FLOOR_NAME })
            .first()
            .getAttribute('value');
        await select.selectOption(label);
    } else {
        await page.locator('.map-floors button.fl-btn', { hasText: FLOOR_NAME }).first().click();
    }
    await page.waitForSelector('.map-ground > svg.map-rendered-cells', {
        timeout: PICTURE_WAIT_MS,
    });
}

/** Zooms with the keys until the drawn map is `times` as wide as the whole map was. */
async function zoomTo(page, fitted, times) {
    for (let i = 0; i < 30 && (await viewportWidth(page)) < fitted * times; i++)
        await zoomByKeys(page, '+', 1);
    return settledWidth(page);
}

async function dragMap(page, dx, dy) {
    const box = await page.locator('.map-stage').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(100);
}

/** One engine at one size: the whole run, as the page saw it. */
async function runAt(page, requests) {
    await openPanel(page, 'Map');
    await showCloseRooms(page);
    await page.waitForLoadState('networkidle', { timeout: PICTURE_WAIT_MS }).catch(() => undefined);
    const fitted = await settledWidth(page);
    await page.evaluate(installSampler, { shown: SHOWN_CELLS });
    const requestsBeforeZoom = requests.length;

    await zoomTo(page, fitted, ZOOMED_IN);
    await waitFor(page, async () => (await drawnRooms(page)).includes('hall_mid'));
    const drawnAtZoom = await drawnRooms(page);

    /* the far side: the map goes up and to the left until the south-east room shows, then back */
    let drawnFar = [];
    for (let i = 0; i < 6 && !drawnFar.includes('hall_se'); i++) {
        await dragMap(page, -260, -260);
        await waitFor(page, async () => (await drawnRooms(page)).includes('hall_se'), 2500);
        drawnFar = await drawnRooms(page);
    }
    for (let i = 0; i < 6; i++) await dragMap(page, 260, 260);
    await waitFor(page, async () => (await drawnRooms(page)).includes('hall_mid'), 5000);

    const seen = await page.evaluate(() => {
        window.closeUpSampler.stopped = true;
        return window.closeUpSampler;
    });

    /* zoomed out: how long until nothing is left of them */
    for (let i = 0; i < 30 && (await viewportWidth(page)) > fitted * ZOOMED_OUT; i++)
        await zoomByKeys(page, '-', 1);
    const out = globalThis.performance.now();
    const gone = await waitFor(page, async () => (await imagesOnPage(page)) === 0, 3000);
    const droppedMs = gone ? Math.round(globalThis.performance.now() - out) : null;

    /* Outline: zoomed in again, nothing is drawn or asked for */
    const askedBefore = requests.length;
    for (
        let i = 0;
        i < 3 && (await page.locator('.map-ground > svg.map-rendered-cells').count());
        i++
    )
        await page.click(MODE_BUTTON);
    await zoomTo(page, fitted, ZOOMED_IN);
    await page.waitForTimeout(1500);
    const outline = { drawn: await imagesOnPage(page), requests: requests.length - askedBefore };

    return {
        requests: [...requests],
        requestsBeforeZoom,
        drawnAtZoom,
        drawnFar,
        neither: Object.keys(seen.neither),
        maxBytes: seen.maxBytes,
        droppedMs,
        outline,
    };
}

/** Zooms the demo's close-room floor in and out at each size and judges what the Map drew. */
export async function checkMapCloseUp({ browser, engine, game, url, expect }) {
    if (game !== CLOSEUP_GAME) return;
    for (const [size, viewport] of SIZES) {
        const ctx = await (browser.raw ?? browser).newContext({ viewport });
        try {
            /* level 2: the room the layer holds back is fog, not drawn whole (MAP-607) */
            await seedSpoilers(ctx, spoilerPrefs([game], 'found'));
            const page = await ctx.newPage();
            const requests = [];
            page.on('request', r => {
                const id = /\/maps\/(close-[\w.-]+)\.\w+/.exec(r.url())?.[1];
                if (id) requests.push(id);
            });
            await page.goto(url);
            await page.waitForFunction(g => localStorage.getItem('mabel.lastGameId') === g, game);
            const result = await runAt(page, requests);
            console.log(
                `[${game}] the Map's close pictures, ${engine}, ${size}: ${result.drawnAtZoom.length} drawn`,
            );
            if (result.drawnAtZoom.length > 0) reachedAt.add(where(engine, size));
            judgeCloseUp(
                `[${game}] the Map's close pictures, ${engine}, ${size}`,
                result,
                (ok, msg) => expect(game, ok, msg),
            );
        } finally {
            await ctx.close();
        }
    }
}

/* Run alone (not through yarn ui:demo): starts the demo game, runs both engines, exits 1 on a failure. */
async function main() {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const port = 4390 + Math.floor(Math.random() * 100);
    const demo = spawn(
        process.execPath,
        [path.join(root, 'tools/demo-session.mjs'), CLOSEUP_GAME],
        {
            cwd: root,
            env: { ...process.env, MABEL_PORT: String(port) },
            stdio: 'ignore',
        },
    );
    const { chromium, webkit } = await import('playwright');
    const failures = [];
    const expect = (game, ok, msg) => {
        if (!ok) failures.push(`[${game}] ${msg}`);
    };
    const url = `http://localhost:${port}/`;
    try {
        for (let i = 0; i < 100; i++) {
            if ((await fetch(url).catch(() => null))?.ok) break;
            await new Promise(r => setTimeout(r, 300));
        }
        /* `--channel=chrome` drives an installed Chrome (Playwright's own build may not run on this
         * machine); `--engine=chrome` or `--engine=webkit` runs one engine only */
        const channel = process.argv.find(a => a.startsWith('--channel='))?.slice(10);
        const only = process.argv.find(a => a.startsWith('--engine='))?.slice(9);
        for (const [engine, type] of [
            ['chrome', chromium],
            ['webkit', webkit],
        ].filter(([engine]) => only === undefined || only === engine)) {
            const browser = await type.launch(channel && engine === 'chrome' ? { channel } : {});
            try {
                await checkMapCloseUp({ browser, engine, game: CLOSEUP_GAME, url, expect });
            } finally {
                await browser.close();
            }
        }
    } finally {
        demo.kill('SIGTERM');
    }
    console.log(failures.length ? failures.join('\n') : 'ui-check-map-closeup: passed');
    process.exit(failures.length ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    main().catch(e => {
        console.error(e);
        process.exit(1);
    });
