#!/usr/bin/env node
/*
 * Offline check of a floor drawn in 3D and turned with two fingers (docs/specs/map.md, MAP-631): the
 * real MapPanel over a made-up mesh (a paper with a mark raised off it, so it is a 3D floor and not a
 * flat sheet), in the real built CSS, at a phone's and an iPad's size, in Chromium and WebKit. Turned
 * 45 degrees, a corner of the floor that leaves the box it filled when straight is still drawn. No
 * screenshot is kept. Run `yarn build:web` first, then `node tools/ui-check-map-3d-turn.mjs`.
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
    ['iPad', 820, 1180],
];
/* a mark raised off the paper makes it a 3D floor: a flat sheet has none (MAP-598) */
const RAISED_BY = 20;
/* shift and drag: 0.45 degrees a pixel, so this is 45 */
const TURN_PX = 100;
const YAW_DEG = 45;
/* the floor's corners, a little in from each, in its 200 x 150 view box */
const INSET = 4;
const CORNERS = [
    ['top left', INSET, INSET],
    ['top right', 200 - INSET, INSET],
    ['bottom left', INSET, 150 - INSET],
    ['bottom right', 200 - INSET, 150 - INSET],
];
/* a spot this far outside the box the floor filled when straight is one that box would cut off */
const OUTSIDE_PX = 8;
/* a drawn corner is this far from the bare Map's colour, red, green and blue summed */
const DRAWN_APART = 60;
const ATLAS =
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="170"><rect width="200" height="170" fill="rgb(200,180,120)"/></svg>';
const PLAN =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 150"><g fill="#5b6466" stroke="none"><path data-cell="paper" d="M0 0H200V150H0Z"/></g></svg>';
const corner = (id, x, z) => ({ id, label: id, world: [x, 0, z], kind: 'calibration' });
const MAP = {
    gameId: 'floor3d',
    state: { flags: { found: true, crossed: true, later: false } },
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
                landmarks: [corner('a', 0, 0), corner('b', 200, 0), corner('c', 0, 150)],
            },
        ],
    },
};

/* runs in the page: a screenshot's colour at each point (CSS pixels) */
async function coloursAt([src, points]) {
    const image = new window.Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const g = canvas.getContext('2d');
    g.drawImage(image, 0, 0);
    const k = image.width / window.innerWidth;
    return points.map(([x, y]) => [...g.getImageData(x * k, y * k, 1, 1).data].slice(0, 3));
}

async function openMap(browser, pages, [width, height]) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.route(`${ORIGIN}/**`, route => {
        const { pathname } = new URL(route.request().url());
        const file = (contentType, body) => route.fulfill({ contentType, body });
        if (pathname === '/') return file('text/html', pages.html);
        if (pathname.endsWith('/meshes/floor.bin'))
            return file('application/octet-stream', pages.mesh);
        if (pathname.endsWith('/meshes/floor.webp')) return file('image/svg+xml', ATLAS);
        if (pathname.endsWith('/maps/floor.svg')) return file('image/svg+xml', PLAN);
        return route.fulfill({ status: 404, body: '' });
    });
    await page.goto(`${ORIGIN}/`);
    await page.addScriptTag({ content: pages.script });
    await page.evaluate(map => window.mountMap(map), MAP);
    await page.waitForSelector('.map-webgl-canvas', { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(400);
    return page;
}

/* where each corner is on the screen once turned: the shader turns the view box about its middle
 * (mesh-gl.ts), then stretches it over the box it fills */
function turnedSpots(box) {
    const rad = (YAW_DEG * Math.PI) / 180;
    const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
    return CORNERS.map(([name, x, y]) => {
        const [du, dv] = [x - 100, y - 75];
        const [rx, rz] = [du * cos + dv * sin, -du * sin + dv * cos];
        return {
            name,
            at: [box.x + ((100 + rx) / 200) * box.width, box.y + ((75 + rz) / 150) * box.height],
        };
    });
}

const outsideOf = (box, [x, y]) =>
    Math.max(box.x - x, x - (box.x + box.width), box.y - y, y - (box.y + box.height));
const inside = (box, [x, y]) =>
    x > box.x && y > box.y && x < box.x + box.width && y < box.y + box.height;

async function turn(page, stage) {
    const [cx, cy] = [stage.x + stage.width / 2, stage.y + stage.height / 2];
    await page.keyboard.down('Shift');
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + TURN_PX, cy, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await page.waitForTimeout(500);
}

async function checkTurned(page, at, need) {
    const canvases = await page.locator('.map-webgl-canvas').count();
    if (!need(canvases === 1, `${at}: the floor is not drawn in 3D`)) return;
    const box = await page.locator('.map-viewport').boundingBox();
    const stage = await page.locator('.map-stage').boundingBox();
    const ground = await page.evaluate(() =>
        window
            .getComputedStyle(document.querySelector('.map-stage'))
            .backgroundColor.match(/\d+/g)
            .map(Number),
    );
    await turn(page, stage);
    const spots = turnedSpots(box).filter(
        ({ at: p }) => outsideOf(box, p) > OUTSIDE_PX && inside(stage, p),
    );
    need(
        spots.length >= 2,
        `${at}: only ${spots.length} corners left the box and stayed on the Map, so it wasn't looked at`,
    );
    const png = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
    const seen = await page.evaluate(coloursAt, [png, spots.map(s => s.at)]);
    spots.forEach(({ name }, i) => {
        const apart = seen[i].reduce((sum, n, k) => sum + Math.abs(n - ground[k]), 0);
        need(
            apart > DRAWN_APART,
            `${at}: the ${name} corner, outside the box it filled straight, is the bare Map's ${seen[i]}`,
        );
    });
}

/* turned, the box then changes size with no new turn (an iPad turned on its side): the canvas still
 * covers the box and is larger than it, as the turn needs, and its corners are still drawn */
async function checkFollows(page, at, need, size) {
    await page.setViewportSize({ width: size[1], height: size[0] });
    await page.waitForTimeout(700);
    const box = await page.locator('.map-viewport').boundingBox();
    const canvas = await page.locator('.map-webgl-canvas').boundingBox();
    need(
        canvas !== null &&
            canvas.x < box.x - 1 &&
            canvas.y < box.y - 1 &&
            canvas.x + canvas.width > box.x + box.width + 1 &&
            canvas.y + canvas.height > box.y + box.height + 1,
        `${at}: after the box was resized the canvas no longer reaches past it on every side (${JSON.stringify(canvas)} against ${JSON.stringify(box)})`,
    );
}

async function pageFiles(browser) {
    const page = await browser.newPage();
    await page.addScriptTag({ content: await sheetScript() });
    const mesh = Buffer.from(await page.evaluate(by => window.sheetBytes(by), RAISED_BY));
    await page.close();
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    return {
        mesh,
        script: await mapScript(),
        html: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body><div id="host" class="fm-app" style="height:100vh"></div></body></html>`,
    };
}

/* in a remote demo the laptop's WebKit takes one client, the demo's own (REMOTE-12) */
const engines = [
    ['Chromium', () => chromium.launch()],
    ...(process.env[WEBKIT_PATH_ENV] ? [] : [['WebKit', () => launchWebkit(webkit)]]),
];

async function main() {
    const failures = [];
    const need = (ok, msg) => ok || (failures.push(msg), false);
    for (const [engine, launch] of engines) {
        const browser = await launch();
        try {
            const pages = await pageFiles(browser);
            for (const [name, width, height] of SIZES) {
                const page = await openMap(browser, pages, [width, height]);
                await checkTurned(page, `${engine}, ${name}`, need);
                await checkFollows(page, `${engine}, ${name} resized`, need, [width, height]);
                await page.close();
            }
        } finally {
            await browser.close();
        }
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-map-3d-turn: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-map-3d-turn: ${engines.map(([e]) => e).join(' and ')}, a 3D floor turned 45 degrees is cut by the Map's edge only, at a phone's and an iPad's size (MAP-631)`,
    );
}

await main();
