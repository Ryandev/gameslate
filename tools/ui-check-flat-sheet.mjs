#!/usr/bin/env node
/*
 * Offline check of a paper map (docs/specs/map.md, MAP-598): the real MapPanel over a made-up flat
 * sheet, in the real built CSS, at an old iPad's 1080 x 810, in Chromium and WebKit. The paper and
 * the mark drawn on it are read off the screen, the mark the game hasn't drawn yet is not there,
 * and all of it stands with the device's 3D graphics refused. It offers no Tilt and the mouse doesn't
 * tilt it (MAP-647); North puts a turned one back. Turned, the
 * paper is whole outside its own box too, and beyond its edge is bare Map (MAP-630). No screenshot
 * is kept. Run `yarn build:web` first, then `node tools/ui-check-flat-sheet.mjs`.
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

/* the paper's four quarters, the mark drawn and the one not drawn yet */
const COLOURS = {
    topLeft: [200, 180, 120],
    topRight: [120, 180, 200],
    bottomLeft: [120, 200, 120],
    bottomRight: [180, 120, 200],
    cross: [220, 20, 20],
    later: [20, 20, 220],
};
const rect = ([x, y, w, h], c) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="rgb(${c.join(',')})"/>`;
const ATLAS = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="170">${[
    rect([0, 0, 100, 75], COLOURS.topLeft),
    rect([100, 0, 100, 75], COLOURS.topRight),
    rect([0, 75, 100, 75], COLOURS.bottomLeft),
    rect([100, 75, 100, 75], COLOURS.bottomRight),
    rect([0, 150, 20, 20], COLOURS.cross),
    rect([20, 150, 20, 20], COLOURS.later),
].join('')}</svg>`;
const PLAN =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 150"><g fill="#5b6466" stroke="none"><path data-cell="paper" d="M0 0H200V150H0Z"/></g></svg>';
const corner = (id, x, z) => ({ id, label: id, world: [x, 0, z], kind: 'calibration' });
const MAP = {
    gameId: 'paper',
    state: { flags: { found: true, crossed: true, later: false } },
    mapConfig: {
        viewBox: [200, 150],
        hysteresisMs: 0,
        layers: [
            {
                id: 'sheet',
                name: 'Town',
                priority: 0,
                rooms: [],
                svg: 'maps/sheet.svg',
                affine: [1, 0, 0, 0, 1, 0],
                headingOffsetDeg: 0,
                headingSign: 1,
                drawnWhen: {
                    paper: { flag: 'found' },
                    cross: { flag: 'crossed' },
                    later: { flag: 'later' },
                },
                landmarks: [corner('a', 0, 0), corner('b', 200, 0), corner('c', 0, 150)],
            },
        ],
    },
};
/* where on the paper each is looked for */
const SPOTS = {
    topLeft: [70, 60],
    topRight: [130, 60],
    bottomLeft: [70, 90],
    bottomRight: [125, 90],
    cross: [40, 40],
};
const LATER_SPOT = [160, 110];
/* either side of where the paper's two halves meet: half a picture pixel left off would show here */
const SEAM = { topLeft: [99.7, 60], topRight: [100.3, 60] };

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

/* a flat sheet is in the game's own colours, no lift (MAP-216): only the screenshot's rounding is let by */
const NEAR = 2;
const isColour = (seen, want) => seen.every((n, i) => Math.abs(n - want[i]) <= NEAR);

async function openMap(browser, pages, { refused }) {
    const page = await browser.newPage({ viewport: { width: 1080, height: 810 } });
    await page.route(`${ORIGIN}/**`, route => {
        const { pathname } = new URL(route.request().url());
        const file = (contentType, body) => route.fulfill({ contentType, body });
        if (pathname === '/') return file('text/html', pages.html);
        if (pathname.endsWith('/meshes/sheet.bin'))
            return file('application/octet-stream', pages.mesh);
        if (pathname.endsWith('/meshes/sheet.webp')) return file('image/svg+xml', ATLAS);
        if (pathname.endsWith('/maps/sheet.svg')) return file('image/svg+xml', PLAN);
        return route.fulfill({ status: 404, body: '' });
    });
    if (refused)
        await page.addInitScript(() => {
            const real = window.HTMLCanvasElement.prototype.getContext;
            window.HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
                return /webgl/.test(type) ? null : real.call(this, type, ...rest);
            };
        });
    await page.goto(`${ORIGIN}/`);
    await page.addScriptTag({ content: pages.script });
    await page.evaluate(map => window.mountMap(map), MAP);
    await page.waitForSelector('.map-flat-sheet', { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(300);
    return page;
}

async function spotColours(page, spots) {
    const box = await page.locator('.map-viewport').boundingBox();
    const points = spots.map(([x, z]) => [
        box.x + (x / 200) * box.width,
        box.y + (z / 150) * box.height,
    ]);
    const png = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
    return page.evaluate(coloursAt, [png, points]);
}

async function checkFlat(page, at, need) {
    const names = Object.keys(SPOTS);
    const seen = await spotColours(page, [...Object.values(SPOTS), LATER_SPOT]);
    names.forEach((name, i) =>
        need(isColour(seen[i], COLOURS[name]), `${at}: ${name} is drawn ${seen[i]}`),
    );
    const seam = await spotColours(page, Object.values(SEAM));
    Object.keys(SEAM).forEach((name, i) =>
        need(
            isColour(seam[i], COLOURS[name]),
            `${at}: a gap where two pieces meet, ${seam[i]} at the edge of ${name}`,
        ),
    );
    need(
        isColour(seen.at(-1), COLOURS.bottomRight),
        `${at}: the mark not drawn in the game yet shows as ${seen.at(-1)}`,
    );
    const canvases = await page.locator('.map-webgl-canvas').count();
    need(canvases === 0, `${at}: a flat sheet asks for the device's 3D graphics`);
}

/** A drag with Shift held, which turns a map by its way across and tilts one by its way up. */
async function shiftDrag(page, [across, up]) {
    await page.keyboard.down('Shift');
    await page.mouse.move(500, 400);
    await page.mouse.down();
    await page.mouse.move(500 + across, 400 - up, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
}

/* MAP-647: a tilt would bring the paper's top edge down, and bare Map would show where it was */
async function checkNoTilt(page, at, need) {
    const tools = page.locator('.map-bar-bottom .panel-tools');
    const follow = await tools.getByRole('button', { name: 'Follow' }).count();
    const tilt = await tools.locator('button[title^="Tilt 3D"]').count();
    need(follow === 1 && tilt === 0, `${at}: a flat sheet's tools have ${tilt} Tilt buttons`);
    await shiftDrag(page, [0, 120]);
    await page.waitForTimeout(300);
    const [top] = await spotColours(page, [[90, 1]]);
    need(isColour(top, COLOURS.topLeft), `${at}: dragged up, the top edge is drawn ${top}`);
}

/* MAP-647: turned, a flat sheet has North, which puts it back */
async function checkNorth(page, at, need) {
    const north = page.getByRole('button', { name: 'North' });
    if ((await north.count()) !== 1) return need(false, `${at}: a turned flat sheet has no North`);
    await north.click();
    await page.waitForTimeout(300);
    const [spot] = await spotColours(page, [SPOTS.topLeft]);
    need(isColour(spot, COLOURS.topLeft), `${at}: after North the paper is drawn ${spot}`);
}

/* the paper's corners, a little in from each, and spots a little beyond the middle of each side */
const CORNERS = {
    topLeft: [4, 4],
    topRight: [196, 4],
    bottomLeft: [4, 146],
    bottomRight: [196, 146],
};
const BEYOND = [
    [100, -4],
    [204, 75],
    [100, 154],
    [-4, 75],
];
/* a spot this far outside the sheet's box is one that box would cut off, in CSS pixels */
const OUTSIDE_PX = 8;

/* runs in the page: where the paper's points are on the screen, by the place of its left half */
function onScreen(points) {
    const sheet = document.querySelector('.map-flat-sheet');
    const placed = sheet.querySelector('g').getScreenCTM();
    const box = sheet.getBoundingClientRect();
    const spots = points.map(([x, y]) => {
        const at = new window.DOMPoint(x, y).matrixTransform(placed);
        return [at.x, at.y];
    });
    const outside = ([x, y]) => Math.max(box.left - x, x - box.right, box.top - y, y - box.bottom);
    const ground = window.getComputedStyle(document.querySelector('.map-stage')).backgroundColor;
    return { spots, outside: spots.map(outside), ground: ground.match(/\d+/g).map(Number) };
}

/* what is drawn at each point that is on the screen now, and how far outside the sheet's box it is */
async function lookAt(page, points) {
    const { spots, outside, ground } = await page.evaluate(onScreen, points);
    const { width, height } = page.viewportSize();
    const png = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
    const colours = await page.evaluate(coloursAt, [png, spots]);
    const isSeen = ([x, y]) => x >= 0 && y >= 0 && x < width && y < height;
    return spots.map((spot, i) =>
        isSeen(spot) ? { colour: colours[i], outside: outside[i], ground } : null,
    );
}

/* turned about its middle, the paper's corners leave the box it filled when flat: two of them to the
 * sides, seen on a wide screen, and two above and below, seen on a tall one */
async function checkTurned(page, at, need) {
    const points = [...Object.values(CORNERS), ...BEYOND];
    const looks = [];
    await shiftDrag(page, [60, 0]);
    for (const [width, height] of [
        [1500, 810],
        [810, 1080],
    ]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(400);
        looks.push(await lookAt(page, points));
    }
    const seen = points.map((_, i) => looks.map(look => look[i]).find(spot => spot !== null));
    Object.entries(CORNERS).forEach(([name], i) => {
        const spot = seen[i];
        need(
            spot && spot.outside > OUTSIDE_PX,
            `${at}, turned: ${name} was never on the screen outside the box, so it wasn't looked at`,
        );
        if (spot)
            need(
                isColour(spot.colour, COLOURS[name]),
                `${at}, turned: ${name} is drawn ${spot.colour}`,
            );
    });
    BEYOND.forEach((point, i) => {
        const spot = seen[Object.keys(CORNERS).length + i];
        need(
            spot && isColour(spot.colour, spot.ground),
            `${at}, turned: ${spot?.colour ?? 'never on the screen'} beyond the paper at ${point}`,
        );
    });
}

async function pageFiles(browser) {
    const page = await browser.newPage();
    await page.addScriptTag({ content: await sheetScript() });
    const mesh = Buffer.from(await page.evaluate(() => window.sheetBytes(0)));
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
    const need = (ok, msg) => ok || failures.push(msg);
    for (const [engine, launch] of engines) {
        const browser = await launch();
        try {
            const pages = await pageFiles(browser);
            for (const refused of [false, true]) {
                const at = `${engine}${refused ? ', 3D graphics refused' : ''}`;
                const page = await openMap(browser, pages, { refused });
                await checkFlat(page, at, need);
                await checkNoTilt(page, at, need);
                await page.close();
                const turned = await openMap(browser, pages, { refused });
                await checkTurned(turned, at, need);
                await checkNorth(turned, at, need);
                await turned.close();
            }
        } finally {
            await browser.close();
        }
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-flat-sheet: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-flat-sheet: ${engines.map(([e]) => e).join(' and ')}, a paper map and the marks on it are drawn, flat and turned, with 3D graphics or none, and can't be tilted (MAP-598, MAP-630, MAP-647)`,
    );
}

await main();
