#!/usr/bin/env node
/*
 * Offline check of the Map turned while it is zoomed in (docs/specs/map.md, MAP-650): the real MapPanel
 * over a made-up floor, flat and in 3D, in the real built CSS, at a phone's and an iPad's size, in
 * Chromium and WebKit. At 8 times and dragged off its middle, two fingers turn it 45 degrees: the pin
 * between them stays where it is, at every step of the turn and not only at its end. North (flat) then
 * turns it back about the middle of the page. The player's arrow stands in a corner of the floor, on a pin
 * of its own: it is on that pin at every step, with Follow off and on. No screenshot is kept. Run `yarn build:web` first, then
 * `node tools/ui-check-map-turn-spot.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { mapScript, sheetScript } from './ui-check-flat-sheet-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const ORIGIN = 'http://map.test';
const SIZES = [
    ['phone', 390, 844],
    ['iPad', 1180, 820],
];
/* a mark raised off the paper makes it a 3D floor: a flat sheet has none (MAP-598) */
const FLOORS = [
    ['a flat floor', 0],
    ['a 3D floor', 20],
];
const TURN_DEG = 45;
/* a pin's place is a percentage with two decimals of a drawing some 9,000 px wide */
const NEAR_PX = 2;
/* the pins: one in a part of the floor far from its middle, one in its very corner */
const PINS = [
    ['spot', 60, 110],
    ['corner', 6, 6],
    ['under the player', 6, 140],
];
const PLAYER = { x: 6, y: 0, z: 140, headingDeg: 0 };
const ATLAS =
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="170"><rect width="200" height="170" fill="rgb(200,180,120)"/></svg>';
const PLAN =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 150"><g fill="#5b6466" stroke="none"><path data-cell="paper" d="M0 0H200V150H0Z"/></g></svg>';
const mark = kind => (id, x, z) => ({ id, label: id, world: [x, 0, z], kind });
const calibration = mark('calibration');
const UNDER = PINS[2][0];
const MAP = {
    gameId: 'floor3d',
    state: { flags: { found: true, crossed: true, later: false }, position: PLAYER },
    mapConfig: {
        viewBox: [200, 150],
        hysteresisMs: 0,
        layers: [
            {
                id: 'floor',
                name: 'School',
                priority: 0,
                rooms: [],
                svg: 'maps/floor.svg',
                affine: [1, 0, 0, 0, 1, 0],
                headingOffsetDeg: 0,
                headingSign: 1,
                drawnWhen: { paper: { flag: 'found' }, cross: { flag: 'crossed' } },
                landmarks: [
                    calibration('a', 0, 0),
                    calibration('b', 200, 0),
                    calibration('c', 0, 150),
                    ...PINS.map(([id, x, z]) => mark('chest')(id, x, z)),
                ],
            },
        ],
    },
};

async function openMap(browser, pages, { size: [width, height], mesh }) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.route(`${ORIGIN}/**`, route => {
        const { pathname } = new URL(route.request().url());
        const file = (contentType, body) => route.fulfill({ contentType, body });
        if (pathname === '/') return file('text/html', pages.html);
        if (pathname.endsWith('/meshes/floor.bin')) return file('application/octet-stream', mesh);
        if (pathname.endsWith('/meshes/floor.webp')) return file('image/svg+xml', ATLAS);
        if (pathname.endsWith('/maps/floor.svg')) return file('image/svg+xml', PLAN);
        return route.fulfill({ status: 404, body: '' });
    });
    await page.goto(`${ORIGIN}/`);
    await page.addScriptTag({ content: pages.script });
    await page.evaluate(map => window.mountMap(map), MAP);
    await page.waitForTimeout(600);
    return page;
}

const pinAt = (page, id) =>
    page.evaluate(name => {
        const pin = [...document.querySelectorAll('.map-landmark')].find(el =>
            (el.getAttribute('aria-label') ?? el.textContent ?? '').includes(name),
        );
        if (!pin) return null;
        const r = pin.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
    }, id);

const isWellOn = (stage, [x, y]) =>
    x > stage.x + stage.width * 0.1 &&
    y > stage.y + stage.height * 0.1 &&
    x < stage.x + stage.width * 0.9 &&
    y < stage.y + stage.height * 0.9;

/** As close as the button goes, then the pin dragged to a place off the page's middle, or as near
 * it as the floor's edge lets it. */
async function lookAtPin(page, id) {
    const button = page.locator('.map-zoom');
    for (let i = 0; i < 6; i++) {
        if ((await button.getAttribute('aria-label'))?.includes('5 of 5')) break;
        await button.click();
        await page.waitForTimeout(100);
    }
    const stage = await page.locator('.map-stage').boundingBox();
    const to = [stage.x + stage.width * 0.38, stage.y + stage.height * 0.4];
    let before = null;
    for (let i = 0; i < 60; i++) {
        const at = await pinAt(page, id);
        if (!at) return null;
        const held = before !== null && Math.hypot(at[0] - before[0], at[1] - before[1]) < 1;
        if (held) return isWellOn(stage, at) ? { at, stage } : null;
        before = at;
        const left = [to[0] - at[0], to[1] - at[1]];
        if (Math.hypot(...left) < 3) return { at, stage };
        /* drags of no more than a hand's width, from a bare part of the page */
        const by = left.map(px => Math.max(-150, Math.min(150, px)));
        const from = [stage.x + stage.width / 2, stage.y + stage.height / 2];
        await page.mouse.move(...from);
        await page.mouse.down();
        await page.mouse.move(from[0] + by[0], from[1] + by[1], { steps: 3 });
        await page.mouse.up();
    }
    return null;
}

/* Runs in the page: two fingers either side of `at` turn by `deg`, a step a frame. Answers the pin's furthest
 * place from where it was, and the arrow's from the pin under it, as each frame draws them. WebKit has no
 * Touch to make. */
async function twist([name, under, at, deg]) {
    const stage = document.querySelector('.map-stage');
    const middleOf = el => {
        const r = el.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
    };
    const placeOf = label =>
        middleOf(
            [...document.querySelectorAll('.map-landmark')].find(el =>
                (el.getAttribute('aria-label') ?? el.textContent ?? '').includes(label),
            ),
        );
    const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const nextFrame = () => new Promise(done => window.requestAnimationFrame(done));
    const fire = (type, touches) => {
        const e = new window.Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'touches', { value: touches });
        Object.defineProperty(e, 'changedTouches', { value: touches });
        stage.dispatchEvent(e);
    };
    const fingers = now => {
        const rad = (now * Math.PI) / 180;
        const [dx, dy] = [70 * Math.cos(rad), 70 * Math.sin(rad)];
        return [-1, 1].map((side, identifier) => ({
            identifier,
            target: stage,
            clientX: at[0] + side * dx,
            clientY: at[1] + side * dy,
        }));
    };
    const most = { moved: 0, offPin: 0 };
    fire('touchstart', fingers(0));
    for (let now = 5; now <= deg; now += 5) {
        fire('touchmove', fingers(now));
        await nextFrame();
        /* after every callback of that frame, the arrow's own among them */
        await new Promise(done => window.setTimeout(done));
        const arrow = middleOf(document.querySelector('.player-pin'));
        most.moved = Math.max(most.moved, apart(placeOf(name), at));
        most.offPin = Math.max(most.offPin, apart(arrow, placeOf(under)));
    }
    fire('touchend', []);
    return most;
}

const isTurned = page => page.locator('button:has-text("North")').count();

/* Followed: turned back the other way, the arrow is still on its spot, and no further from the middle */
async function checkFollowed(page, where, { at, need }) {
    await page.click('button:has-text("Follow")');
    await page.waitForTimeout(1200);
    const most = await page.evaluate(twist, [UNDER, UNDER, at, TURN_DEG]);
    need(
        most.offPin <= NEAR_PX,
        `${where}, followed: the player's arrow stood ${most.offPin.toFixed(0)} px off its place on the turned map`,
    );
    await page.waitForTimeout(1200);
    const stage = await page.locator('.map-stage').boundingBox();
    const now = await pinAt(page, UNDER);
    need(
        now !== null && isWellOn(stage, now),
        `${where}, followed: the player is not on the page after the turn`,
    );
}

async function checkPin(page, where, { id, flat, need }) {
    const looked = await lookAtPin(page, id);
    if (!need(looked !== null, `${where}: the pin could not be brought onto the page`)) return;
    const { at, stage } = looked;
    const others = PINS.map(([name]) => name).filter(name => name !== id);
    const other = () => pinAt(page, others[0]);
    const was = await other();
    const most = await page.evaluate(twist, [id, UNDER, at, TURN_DEG]);
    await page.waitForTimeout(400);
    const after = await pinAt(page, id);
    const now = await other();
    const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    /* it did turn: the other pin went round this one */
    need(
        was !== null && now !== null && apart(was, now) > apart(was, at) * 0.5,
        `${where}: the map did not turn, so it wasn't looked at`,
    );
    need(
        most.moved <= NEAR_PX && after !== null && apart(after, at) <= NEAR_PX,
        `${where}: turned ${TURN_DEG} degrees, the pin between the fingers went ${most.moved.toFixed(0)} px away on the way, and ended ${after ? apart(after, at).toFixed(0) : '?'} px away`,
    );
    need(
        most.offPin <= NEAR_PX,
        `${where}: the player's arrow stood ${most.offPin.toFixed(0)} px off its place on the turned map`,
    );
    if (id === UNDER) await checkFollowed(page, where, { at, need });
    /* in the corner the middle of the page may be past the floor's edge, which then holds the map */
    if (!flat || id !== 'spot') return;
    if (!need((await isTurned(page)) === 1, `${where}: no North on a turned flat map`)) return;
    await page.click('button:has-text("North")');
    await page.waitForTimeout(400);
    const back = await pinAt(page, id);
    const middle = [stage.x + stage.width / 2, stage.y + stage.height / 2];
    const off = back ? Math.abs(apart(back, middle) - apart(at, middle)) : Infinity;
    need(
        off <= NEAR_PX,
        `${where}: North turned the map about another spot than the page's middle`,
    );
}

async function pageFiles(browser) {
    const page = await browser.newPage();
    await page.addScriptTag({ content: await sheetScript() });
    const meshes = [];
    for (const [, by] of FLOORS)
        meshes.push(Buffer.from(await page.evaluate(up => window.sheetBytes(up), by)));
    await page.close();
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    return {
        meshes,
        script: await mapScript(),
        html: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body><div id="host" class="fm-app" style="height:100vh"></div></body></html>`,
    };
}

/* in a remote demo the laptop's WebKit takes one client, the demo's own (REMOTE-12) */
const engines = [
    ['Chromium', () => chromium.launch()],
    ...(process.env[WEBKIT_PATH_ENV] ? [] : [['WebKit', () => launchWebkit(webkit)]]),
];

async function checkEngine(browser, engine, need) {
    const pages = await pageFiles(browser);
    for (const [name, ...size] of SIZES)
        for (const [i, [floor, raisedBy]] of FLOORS.entries())
            for (const [id] of PINS) {
                const page = await openMap(browser, pages, { size, mesh: pages.meshes[i] });
                const where = `${engine}, ${name}, ${floor}, ${id}`;
                await checkPin(page, where, { id, flat: raisedBy === 0, need });
                await page.close();
            }
}

async function main() {
    const failures = [];
    const need = (ok, msg) => ok || (failures.push(msg), false);
    for (const [engine, launch] of engines) {
        const browser = await launch();
        try {
            await checkEngine(browser, engine, need);
        } finally {
            await browser.close();
        }
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-map-turn-spot: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-map-turn-spot: ${engines.map(([e]) => e).join(' and ')}, a map turned at 8 times keeps the pin between the fingers in its place and the player's arrow on its spot, flat and in 3D, on a phone and an iPad (MAP-650)`,
    );
}

await main();
