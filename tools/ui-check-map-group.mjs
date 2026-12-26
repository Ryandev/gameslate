#!/usr/bin/env node
/*
 * Offline check, in the real built CSS and a real browser, at a phone (390 x 844) and an iPad
 * (820 x 1180), of the Map first-impression group (docs/specs/map.md):
 *  - MAP-461: the floor button of the floor holding Next's pin (and the dropdown) wears the
 *    ring's double line in the accent; the other buttons wear none.
 *  - MAP-468: a boss pin whose live boss got no name keeps its own, with a side, among ordinary
 *    labels that wanted every side of the spot (the real label pass runs in the page).
 *  - MAP-469: a route's floor tag reads only "Up to 2F", never "needs a small key".
 *  - MAP-466: an SVG <image> held on a slow connection is not drawn until it loads (`useLayerReady`).
 * Pictures go to the folder named by --out (default: the system temp folder), named
 * map-group-<what>-<phone|ipad>.png; no baseline is read or written. Run `yarn build:web` first.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const flag = process.argv.indexOf('--out');
const OUT = flag > 0 ? process.argv[flag + 1] : os.tmpdir();
const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 820, height: 1180 },
];
/* a 1 x 1 PNG, served slowly */
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
);
const SLOW_MS = 800;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MapFloorPicker } from './packages/web/src/map/MapFloorPicker.tsx';
import { MapPinButton } from './packages/web/src/map/MapPins.tsx';
import { arrangeMapLabels } from './packages/web/src/map/map-labels.ts';
import { FloorChangeTags } from './packages/web/src/map/MapFloorTags.tsx';
import { useLayerReady } from './packages/web/src/map/MapBaseFloors.tsx';

const noop = () => undefined;
const floor = (id, name) => ({ id, name, priority: 0, rooms: [], svg: id + '.svg', affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0, headingSign: 1, yRange: [0, 10], landmarks: [] });
const FLOORS = [floor('b1', 'B1'), floor('f1', '1F'), floor('f2', '2F')];
const mount = ui => {
    document.body.innerHTML = '<div id="root" style="padding:12px;width:' + (innerWidth - 24) + 'px"></div>';
    flushSync(() => createRoot(document.getElementById('root')).render(ui));
};
window.mountFloors = fits =>
    mount(<MapFloorPicker floors={FLOORS} activeFloorId="f1" onSelectFloor={noop} placeTitle="Temple"
        watchFit={(_els, set) => { set(fits); return noop; }} nextFloorId="f2" />);
const done = { done: false, auto: false, manual: false };
const Pin = ({ id, label, fought, boss }) => (
    <MapPinButton lm={{ id, label, world: [0, 0, 0] }} label={label} kind={boss ? 'enemy' : 'item'}
        left="50%" top="50%" tokenUrl={null} isSpotlighted={false} done={done} doneWord="Opened" onOpen={noop}
        fought={fought} glyph={{ glyph: boss ? 'enemy' : 'key', role: boss ? 'boss' : 'item' }} />
);
window.mountFight = () => {
    mount(
        <div id="viewport" className="map-viewport" style={{ position: 'relative', width: 340, height: 300 }}>
            {['Chest', 'Key', 'Heart', 'Rupee'].map(n => <Pin key={n} id={n} label={n} />)}
            <Pin id="boss" label="Slogra and Gaibon" boss fought={['live']} />
        </div>,
    );
    arrangeMapLabels(document.getElementById('viewport'));
};
window.mountRouteTag = () => {
    const view = { layer: FLOORS[1], vbW: 340, vbH: 300, angles: { yawDeg: 0, pitchDeg: 90 } };
    mount(
        <div className="map-viewport" style={{ position: 'relative', width: 340, height: 300 }}>
            <FloorChangeTags
                changes={[{ from: 'f1', at: [150, 0, 150], to: 'f2', arrive: [150, 10, 150], direction: 'up', needs: 'a small key' }]}
                exits={[]} layer={FLOORS[1]} layers={FLOORS} view={view} onShowFloor={noop} lit={null} />
        </div>,
    );
};
function Probe() {
    const { ref, ready } = useLayerReady(false, 'k');
    return (
        <div ref={ref} id="probe" data-ready={String(ready)}>
            <svg width="40" height="40"><image href="/slow.png" width="40" height="40" /></svg>
        </div>
    );
}
window.mountProbe = () => mount(<Probe />);
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'map-group.tsx' },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"' },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    return out.outputFiles[0].text;
}

/** One window's checks; returns how many were made. */
async function checkWindow(browser, win, { sheet, live, ok }) {
    let measured = 0;
    const page = await browser.newPage({
        viewport: { width: win.width, height: win.height },
    });
    await page.route('http://map.test/slow.png', async route => {
        await new Promise(r => setTimeout(r, SLOW_MS));
        await route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    });
    await page.route('http://map.test/', r =>
        r.fulfill({
            status: 200,
            contentType: 'text/html',
            body: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
        }),
    );
    await page.goto('http://map.test/');
    await page.addScriptTag({ content: live });
    const shot = name =>
        page.screenshot({ path: path.join(OUT, `map-group-${name}-${win.name}.png`) });

    /* MAP-461 */
    for (const [fits, what] of [
        [true, 'tabs'],
        [false, 'dropdown'],
    ]) {
        await page.evaluate(f => window.mountFloors(f), fits);
        await page.waitForTimeout(50);
        const shadows = await page.evaluate(() =>
            [
                ...document.querySelectorAll('.seg-floors:not(.floor-measure) .fl-btn, .fl-select'),
            ].map(el => ({
                next: el.classList.contains('is-next-floor'),
                shadow: window.getComputedStyle(el).boxShadow,
            })),
        );
        measured++;
        const ringed = shadows.filter(s => s.next);
        ok(ringed.length === 1, `MAP-461 (${win.name} ${what}): ${ringed.length} ringed, wanted 1`);
        ok(
            ringed.every(s => s.shadow !== 'none' && /2px/.test(s.shadow)),
            `MAP-461 (${win.name} ${what}): the ring is not drawn: ${ringed[0]?.shadow}`,
        );
        ok(
            shadows.filter(s => !s.next).every(s => !/2px/.test(s.shadow)),
            `MAP-461 (${win.name} ${what}): a button without Next is ringed`,
        );
        await shot(`next-floor-${what}`);
    }

    /* MAP-468 */
    await page.evaluate(() => window.mountFight());
    await page.waitForTimeout(50);
    const fight = await page.evaluate(() => {
        const pin = document.querySelector('[data-fought-by]');
        const tag = pin.querySelector('.landmark-tag');
        const shown =
            window.getComputedStyle(tag).display !== 'none' && tag.getClientRects().length > 0;
        return { side: pin.dataset.labelSide, kept: 'nameKept' in pin.dataset, shown };
    });
    measured++;
    ok(
        fight.kept && fight.shown && fight.side && fight.side !== 'hidden',
        `MAP-468 (${win.name}): the boss pin's name is not drawn ${JSON.stringify(fight)}`,
    );
    await shot('fight-name');

    /* MAP-469 */
    await page.evaluate(() => window.mountRouteTag());
    const tag = await page.evaluate(
        () => document.querySelector('.map-floor-tag')?.textContent ?? null,
    );
    measured++;
    ok(tag === 'Up to 2F', `MAP-469 (${win.name}): the route's tag reads ${JSON.stringify(tag)}`);
    await shot('route-tag');

    /* MAP-466: the SVG image is awaited */
    await page.evaluate(() => window.mountProbe());
    await page.waitForTimeout(SLOW_MS / 3);
    const early = await page.evaluate(() => document.getElementById('probe').dataset.ready);
    await page.waitForTimeout(SLOW_MS * 2);
    const late = await page.evaluate(() => document.getElementById('probe').dataset.ready);
    measured++;
    ok(early === 'false', `MAP-466 (${win.name}): ready while the SVG image was still loading`);
    ok(late === 'true', `MAP-466 (${win.name}): never ready after the SVG image loaded`);
    await page.close();
    return measured;
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const live = await script();
    const failures = [];
    const ok = (cond, msg) => cond || failures.push(msg);
    let measured = 0;
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const win of WINDOWS) measured += await checkWindow(browser, win, { sheet, live, ok });
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-map-group: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(`ui-check-map-group: ${measured} checks passed at phone and iPad size`);
}

await main();
