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
import { reach, reachedBy } from './demo-reach.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { demoCloseUp } from './make-demo-closeups.mjs';
import { MODE_BUTTON } from './ui-check-map-tools.mjs';
import { settledWidth, viewportWidth, zoomByKeys } from './ui-check-map-zoom.mjs';
import { openPanel } from './ui-check-nav.mjs';
import { installWatch } from './ui-check-map-closeup-page.mjs';
import {
    heldNow,
    judgeFlow,
    loseFirstRequestOf,
    showOtherFloor,
} from './ui-check-map-closeup-flow.mjs';
import {
    FLOOR_NAME,
    floorShown,
    judgeFloorKept,
    judgeRunFloors,
    pickCloseRooms,
} from './ui-check-map-closeup-floor.mjs';

export const SIZES = [
    ['iPad', { width: 1180, height: 820 }],
    ['phone', { width: 390, height: 844 }],
];
export const CLOSEUP_GAME = '2ship2harkinian';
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

/** The run's failures when, in a full run, an engine at a size met no close picture (MAP-620). */
export function mapCloseUpUnreached(onlyGames, reached = reachedBy('map-closeup')) {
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
 * The verdicts of one run. `r`: `requests` (picture ids asked for, in order),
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
    const asked = r.requests.map(roomOfPicture).filter(room => NEVER_ASKED.includes(room));
    const shown = [...r.drawnAtZoom, ...r.drawnFar].filter(room => NEVER_ASKED.includes(room));
    expect(
        asked.length === 0 && shown.length === 0,
        `${at}: the room held back by the spoiler level or the one the build has not listed was asked for or drawn: ${[...new Set([...asked, ...shown])].join(', ')} (MAP-615)`,
    );
    /* "none asked" proves something only for a room that could have been: inside the ring */
    expect(
        r.ringed.includes('hall_unbuilt'),
        `${at}: the unlisted room's box was never inside the load ring, so "never asked for" proves nothing (MAP-615)`,
    );
    /* the pictures the ring names would not all fit, so the budget had to choose */
    expect(
        r.ringBytesMax > BUDGET_BYTES,
        `${at}: the ring's pictures never added up past the budget (${r.ringBytesMax} of ${BUDGET_BYTES} bytes), so the budget never had to act (MAP-610)`,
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

/**
 * The control run, at the spoiler level that shows the held-back room: that room is asked for
 * (so its absence at the other level is the level's doing, not the ring's), the unlisted one never.
 */
export function judgeControl(at, requests, expect) {
    const rooms = requests.map(roomOfPicture);
    expect(
        rooms.includes('hall_held'),
        `${at}: at the level that shows the held-back room it was never asked for, so "not asked for" at the other level proves nothing (MAP-615)`,
    );
    expect(
        !rooms.includes('hall_unbuilt'),
        `${at}: the room the build has not listed was asked for at the level that shows every room (MAP-615)`,
    );
}

/* what the demo's rooms declare: each picture's bytes by id, and the smallest picture's by room */
function declaredPictures() {
    const bytes = {};
    const smallest = {};
    const boxes = {};
    for (const [cell, { images, box }] of Object.entries(demoCloseUp().cells)) {
        boxes[cell] = box;
        for (const i of images) bytes[i.id] = i.width * i.height * 4;
        const [first] = images;
        if (first && cell !== 'hall_unbuilt' && cell !== 'hall_held')
            smallest[cell] = bytes[first.id];
    }
    return { bytes, smallest, boxes };
}

/* in the page: looks at every frame, from now until `closeUpSampler.stop` */
function installSampler({ shown, declared }) {
    const state = { neither: {}, maxBytes: 0, ringed: {}, ringBytesMax: 0, stopped: false };
    /* every picture the page makes (`installWatch`), so one still decoding is counted as held too */
    const { made } = window.closeUpWatch;
    /* the layer's load ring is the screen and half a screen round it: which rooms touch it, and
     * what the smallest pictures of those would add up to */
    const lookRing = (svg, stage) => {
        const ring = {
            left: stage.left - stage.width / 2,
            right: stage.right + stage.width / 2,
            top: stage.top - stage.height / 2,
            bottom: stage.bottom + stage.height / 2,
        };
        const touchesRing = r =>
            r !== undefined &&
            r.right >= ring.left &&
            r.left <= ring.right &&
            r.bottom >= ring.top &&
            r.top <= ring.bottom;
        let ringBytes = 0;
        /* a room's cell shape sits inside a clipPath and has no place on the screen: its declared box
         * is in the floor's own units, laid on the drawing's own rectangle by the drawing's viewBox */
        const at = svg.getBoundingClientRect();
        const vb = svg.viewBox.baseVal;
        const toScreen = ([x, y, w, h]) => ({
            left: at.left + ((x - vb.x) / vb.width) * at.width,
            right: at.left + ((x + w - vb.x) / vb.width) * at.width,
            top: at.top + ((y - vb.y) / vb.height) * at.height,
            bottom: at.top + ((y + h - vb.y) / vb.height) * at.height,
        });
        for (const cell of shown) {
            const box = declared.boxes[cell];
            if (box === undefined || vb.width === 0 || !touchesRing(toScreen(box))) continue;
            state.ringed[cell] = true;
            ringBytes += declared.smallest[cell] ?? 0;
        }
        state.ringBytesMax = Math.max(state.ringBytesMax, ringBytes);
    };
    const idOfSrc = img => /\/maps\/(close-[\w.-]+)\.\w+/.exec(img.getAttribute('src') ?? '')?.[1];
    const lookHeld = () => {
        const held = made.reduce((n, img) => n + (declared.bytes[idOfSrc(img)] ?? 0), 0);
        state.maxBytes = Math.max(state.maxBytes, held);
    };
    const lookFlat = svg => {
        const flat = new Set(
            [...svg.querySelectorAll('clipPath [data-cell]')].map(el =>
                el.getAttribute('data-cell'),
            ),
        );
        const done = new Set();
        for (const room of document.querySelectorAll(
            '.map-ground > .map-closeup [data-close-cell]',
        )) {
            const img = room.querySelector('img');
            if (img && img.complete && img.naturalWidth > 0)
                done.add(room.getAttribute('data-close-cell'));
        }
        for (const cell of shown)
            if (!flat.has(cell) && !done.has(cell)) state.neither[cell] = true;
    };
    const tick = () => {
        const svg = document.querySelector('.map-ground > svg.map-rendered-cells');
        const stage = document.querySelector('.map-stage')?.getBoundingClientRect();
        if (svg && stage) {
            lookRing(svg, stage);
            lookHeld();
            lookFlat(svg);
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
    await pickCloseRooms(page, PICTURE_WAIT_MS);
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
async function runAt(page, trace) {
    const { requests } = trace;
    await openPanel(page, 'Map');
    await showCloseRooms(page);
    await page.waitForLoadState('networkidle', { timeout: PICTURE_WAIT_MS }).catch(() => undefined);
    const fitted = await settledWidth(page);
    await page.evaluate(installWatch, { fitted });
    await page.evaluate(installSampler, { shown: SHOWN_CELLS, declared: declaredPictures() });
    const lost = await loseFirstRequestOf(page, 'hall_mid', roomOfPicture);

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

    /* zoomed out: how long until nothing is left of them; the sampler looks until the drop is judged */
    for (let i = 0; i < 30 && (await viewportWidth(page)) > fitted * ZOOMED_OUT; i++)
        await zoomByKeys(page, '-', 1);
    /* timed on the page's clock (closeUpWatch.dropMs), so a held test process or a slow socket adds
     * nothing; the wait here only gives the page time to get there and then says never */
    const gone = await waitFor(
        page,
        async () => (await page.evaluate(() => window.closeUpWatch.dropMs())) !== null,
        8000,
    );
    const droppedMs = gone ? await page.evaluate(() => window.closeUpWatch.dropMs()) : null;
    const heldAfterZoomOut = await heldNow(page);
    const seen = await page.evaluate(() => {
        window.closeUpSampler.stopped = true;
        return window.closeUpSampler;
    });

    /* a change of floor: what was drawn on the floor left is let go, one still decoding too */
    await zoomTo(page, fitted, ZOOMED_IN);
    await waitFor(page, async () => (await drawnRooms(page)).includes('hall_mid'));
    const floorKept = await floorShown(page);
    const switched = await showOtherFloor(page, FLOOR_NAME);
    await page.waitForTimeout(500);
    const heldAfterFloor = switched ? await heldNow(page) : [];
    await showCloseRooms(page);
    await zoomTo(page, fitted, ZOOMED_IN);
    const asks = await page.evaluate(() => window.closeUpWatch.asks);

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
        asks,
        heldAfterZoomOut,
        floorKept,
        floorInOutline: await floorShown(page),
        floorSwitched: switched,
        heldAfterFloor,
        lost: { ...lost, urls: [...trace.urls], neither: Object.keys(seen.neither) },
        drawnAtZoom,
        drawnFar,
        neither: Object.keys(seen.neither),
        maxBytes: seen.maxBytes,
        ringed: Object.keys(seen.ringed),
        ringBytesMax: seen.ringBytesMax,
        droppedMs,
        outline,
    };
}

/* The control: at the level that shows every room, zoomed in, the held-back room is asked for. */
async function controlRequests(browser, game, url, viewport) {
    const ctx = await (browser.raw ?? browser).newContext({ viewport });
    try {
        await seedSpoilers(ctx, spoilerPrefs([game], 'all'));
        const page = await ctx.newPage();
        const requests = [];
        page.on('request', r => {
            const id = /\/maps\/(close-[\w.-]+)\.\w+/.exec(r.url())?.[1];
            if (id) requests.push(id);
        });
        await page.goto(url);
        await page.waitForFunction(g => localStorage.getItem('mabel.lastGameId') === g, game);
        await openPanel(page, 'Map');
        await showCloseRooms(page);
        await page
            .waitForLoadState('networkidle', { timeout: PICTURE_WAIT_MS })
            .catch(() => undefined);
        await zoomTo(page, await settledWidth(page), ZOOMED_IN);
        await waitFor(page, async () => requests.map(roomOfPicture).includes('hall_held'), 8000);
        return { requests, floorKept: await floorShown(page) };
    } finally {
        await ctx.close();
    }
}

/** Zooms the demo's close-room floor in and out at each size and judges what the Map drew. */
export async function checkMapCloseUp({ browser, engine, game, url, expect }) {
    if (game !== CLOSEUP_GAME) return;
    const [[firstSize, firstViewport]] = SIZES;
    const control = await controlRequests(browser, game, url, firstViewport);
    const atControl = `[${game}] the Map's close pictures at the level that shows every room, ${engine}, ${firstSize}`;
    const reportControl = (ok, msg) => expect(game, ok, msg);
    judgeFloorKept(atControl, control.floorKept, reportControl);
    judgeControl(atControl, control.requests, reportControl);
    for (const [size, viewport] of SIZES) {
        const ctx = await (browser.raw ?? browser).newContext({ viewport });
        try {
            /* level 2: the room the layer holds back is fog, not drawn whole (MAP-607) */
            await seedSpoilers(ctx, spoilerPrefs([game], 'found'));
            const page = await ctx.newPage();
            const trace = { requests: [], urls: [] };
            page.on('request', r => {
                const id = /\/maps\/(close-[\w.-]+)\.\w+/.exec(r.url())?.[1];
                if (!id) return;
                trace.requests.push(id);
                trace.urls.push(r.url());
            });
            await page.goto(url);
            await page.waitForFunction(g => localStorage.getItem('mabel.lastGameId') === g, game);
            const result = await runAt(page, trace);
            console.log(
                `[${game}] the Map's close pictures, ${engine}, ${size}: ${result.drawnAtZoom.length} drawn`,
            );
            if (result.drawnAtZoom.length > 0) reach('map-closeup', where(engine, size));
            const at = `[${game}] the Map's close pictures, ${engine}, ${size}`;
            const report = (ok, msg) => expect(game, ok, msg);
            judgeRunFloors(at, result, report);
            judgeCloseUp(at, result, report);
            judgeFlow(at, result, demoCloseUp().from, report);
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
