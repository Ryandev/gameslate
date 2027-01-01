/*
 * The Map's opening and its zoom button, on two made-up floors (MAP-43, MAP-633, MAP-634): a wide one of
 * many small rooms and a small one of three large rooms, each room a cell the game says is explored.
 * The real MapPanel in the real built CSS, with a live position. Split from ui-check-map-opening.mjs
 * so a picture of the same floors can be taken from another build.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ORIGIN = 'http://map.test';

/* window.mountMap draws a floor with the player at `at`; window.walkTo moves them, as the game would */
const LIVE = `
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { useState } from 'react';
import { MapPanel } from './packages/web/src/map/MapPanel.tsx';
import { mapPanelProps } from './packages/web/src/testing/mapPanelProps.ts';
import { pin, state } from './packages/web/src/testing/fixtures.ts';
import { scopeAt, underSpoilers } from './packages/web/src/testing/spoilers.tsx';

window.mountMap = ({ mapConfig, place, at, banner }) => {
    const position = to => to && { x: to[0], y: to[2] ?? 0, z: to[1], headingDeg: 0 };
    const positionRef = { current: position(at) };
    const route = banner && { trail: { label: banner, nudgeOnly: false, waypoints: [] } };
    function Live() {
        const [now, setNow] = useState(positionRef.current);
        const [optionsOpen, setOptionsOpen] = useState(false);
        window.walkTo = to => flushSync(() => setNow((positionRef.current = position(to))));
        const s = state({ position: now, flags: { seen: true } });
        const props = mapPanelProps({
            gameId: 'rooms', mapConfig, gameState: s, positionRef, yCoord: now?.y, place: { title: place },
            registryBaseUrl: '/registry', activeTrail: route,
            optionsOpen, onToggleOptions: () => setOptionsOpen(o => !o),
        });
        return underSpoilers(<MapPanel {...props} />, scopeAt('all', { state: s }));
    }
    flushSync(() => createRoot(document.getElementById('host')).render(<Live />));
};
`;

/** The page's html and script, from the build and sources under `root`. */
export async function openingPage(root = ROOT) {
    const out = await build({
        stdin: { contents: LIVE, resolveDir: root, loader: 'tsx', sourcefile: 'opening.tsx' },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"' },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    const css = builtStylesheet(
        path.join(root, 'packages/web/dist/assets'),
        path.join(root, 'packages/web/src/styles.css'),
    );
    return {
        script: out.outputFiles[0].text,
        html: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><div id="host" class="fm-app" style="height:100vh"></div></body></html>`,
    };
}

/* one screen of the game, in the drawing's units */
const SCREEN = 16;
/* the wide floor's rooms, in screens: x, y, width, height */
const WIDE_ROOMS = [
    [0, 4, 2, 1],
    [2, 2, 1, 5],
    [3, 4, 4, 1],
    [7, 3, 1, 1],
    [7, 4, 1, 4],
    [8, 6, 3, 1],
    [11, 5, 1, 3],
    [12, 5, 1, 1],
    [12, 7, 5, 1],
    [17, 2, 9, 5],
    [16, 3, 1, 1],
    [17, 7, 1, 5],
    [18, 10, 3, 1],
    [21, 10, 1, 1],
    [26, 4, 2, 1],
    [28, 1, 1, 8],
    [29, 2, 2, 1],
    [29, 7, 4, 1],
    [33, 7, 1, 1],
    [33, 3, 1, 4],
    [34, 3, 5, 1],
    [39, 2, 6, 3],
    [45, 4, 3, 1],
    [48, 1, 1, 6],
    [49, 1, 2, 1],
    [47, 6, 1, 1],
];
const SMALL_ROOMS = [
    [1, 1, 5, 4],
    [6, 2, 3, 2],
    [9, 1, 4, 6],
];

const corner = (id, x, z) => ({ id, label: id, world: [x, 0, z], kind: 'calibration' });

function floorOf(name, rooms, [w, h]) {
    const viewBox = [w * SCREEN, h * SCREEN];
    const cells = rooms.map(([x, y, rw, rh], i) => {
        const [l, t] = [x * SCREEN, y * SCREEN];
        return `<path data-cell="r${i}" d="M${l} ${t}H${l + rw * SCREEN}V${t + rh * SCREEN}H${l}Z"/>`;
    });
    return {
        place: name,
        svgs: {
            'floor.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBox.join(' ')}"><g fill="#5b6466" stroke="#c9d3d4" stroke-width="0.8">${cells.join('')}</g></svg>`,
        },
        mapConfig: {
            viewBox,
            hysteresisMs: 0,
            layers: [
                {
                    id: 'floor',
                    name,
                    priority: 0,
                    rooms: [],
                    svg: 'maps/floor.svg',
                    affine: [1, 0, 0, 0, 1, 0],
                    headingOffsetDeg: 0,
                    headingSign: 1,
                    exploredWhen: Object.fromEntries(
                        rooms.map((_, i) => [`r${i}`, { flag: 'seen' }]),
                    ),
                    landmarks: [corner('a', 0, 0), corner('b', 160, 0), corner('c', 0, 160)],
                },
            ],
        },
        /** the middle of room i, in the world */
        middleOf: i => {
            const [x, y, rw, rh] = rooms[i];
            return [(x + rw / 2) * SCREEN, (y + rh / 2) * SCREEN];
        },
    };
}

/** One place of these floors, each 100 up from the last: `middleOf(floor, room)` is in the world. */
function stackOf(place, floors) {
    const name = i => `floor${i}`;
    const layers = floors.map((f, i) => ({
        ...f.mapConfig.layers[0],
        id: name(i),
        name: f.place,
        svg: `maps/${name(i)}.svg`,
        viewBox: f.mapConfig.viewBox,
        yRange: [i * 100, i * 100 + 10],
    }));
    return {
        place,
        svgs: Object.fromEntries(floors.map((f, i) => [`${name(i)}.svg`, f.svgs['floor.svg']])),
        mapConfig: { ...floors[0].mapConfig, layers },
        middleOf: (i, room) => [...floors[i].middleOf(room), i * 100 + 5],
    };
}

/* fifty rooms one above the other, and a row of rooms half as large again as the wide floor's */
const TALL_ROOMS = Array.from({ length: 50 }, (_, i) => [5 + (i % 3), i, 1, 1]);
const MID_ROOMS = Array.from({ length: 30 }, (_, i) => [1.5 * i, 4, 1.5, 1.5]);

export const WIDE = floorOf('Wide Caves', WIDE_ROOMS, [51, 13]);
export const SMALL = floorOf('Small Temple', SMALL_ROOMS, [14, 8]);
export const TALL = floorOf('Deep Shaft', TALL_ROOMS, [13, 50]);
export const MID = floorOf('Long Gallery', MID_ROOMS, [51, 13]);
export const TOWER = stackOf('Tower', [WIDE, MID, SMALL]);

/** A page with the floor's Map on it, the player at `at`; null: the game has not said where yet. */
export async function openFloor(browser, page, { floor, at, viewport, banner = null }) {
    const tab = await browser.newPage({ viewport });
    await tab.route(`${ORIGIN}/**`, route => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: page.html });
        const svg = floor.svgs[pathname.split('/').at(-1)];
        if (svg) return route.fulfill({ contentType: 'image/svg+xml', body: svg });
        return route.fulfill({ status: 404, body: '' });
    });
    await tab.goto(`${ORIGIN}/`);
    await tab.addScriptTag({ content: page.script });
    await tab.evaluate(over => window.mountMap(over), {
        mapConfig: floor.mapConfig,
        place: floor.place,
        at,
        banner,
    });
    await tab.waitForSelector('.map-vector-svg', { timeout: 10_000 });
    await tab.waitForTimeout(700);
    return tab;
}
