#!/usr/bin/env node
/*
 * Offline check of a Whole map of many places (docs/specs/map.md, MAP-499 to MAP-502, MAP-504, MAP-519), at
 * a phone (390 px) and iPad landscape (1180 x 820), in the real built CSS. A made-up world picture
 * is wider than the places' own maps (a floor's own `viewBox`); its pins open places, one of them
 * standing for a place with no pin of its own. The page draws the app's own MapMarkers with the
 * app's own `placeMarksOf`, and a pin card's "Open map" button. It asserts, with computed styles and
 * getBoundingClientRect, that Next's ring is on the pin of the place that holds Next (or one it
 * stands for), that "you are here" is on the pin of the player's place, that the wide canvas's pins
 * all lie inside the Map, and that "Open map" is a 44 px target inside the card. No screenshot is
 * taken, so no baseline is touched. Run `yarn build:web` first, then
 * `node tools/ui-check-whole-map.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');

const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 1180, height: 820 },
];
const SLACK = 0.5;
const TARGET = 44;
const SCENES = [
    { name: 'Next in the mountain', next: 'mountain', ringed: ['Death Mountain'] },
    { name: 'Next in the temple (stood for)', next: 'forest_temple', ringed: ['Sacred Meadow'] },
    { name: 'Next nowhere', next: null, ringed: [] },
];

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MapMarkers } from './packages/web/src/map/MapMarkers.tsx';
import { OpenMapButton } from './packages/web/src/map/OpenMapButton.tsx';
import { placeMarksOf } from './packages/web/src/map/placeMarks.ts';
import { arrangeMapLabels } from './packages/web/src/map/map-labels.ts';
import { EVERYTHING_SCOPE } from './packages/web/src/spoilers/spoiler-scope.ts';

const layer = { id: 'world', name: 'Whole map', priority: 0, rooms: [], svg: 'w.svg', affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0, headingSign: 1, landmarks: [] };
const view = { layer, vbW: 1600, vbH: 900, angles: { yawDeg: 0, pitchDeg: 90 }, pivotY: 0 };
const pin = (id, label, x, z, extra) => ({ id, label, world: [x, 0, z], ...extra });
const LANDMARKS = [
    pin('meadow', 'Sacred Meadow', 200, 200, { opensPlace: 'meadow', standsFor: ['forest_temple'] }),
    pin('mountain', 'Death Mountain', 1400, 700, { opensPlace: 'mountain' }),
    pin('lake', 'Lake', 800, 450, { opensPlace: 'lake' }),
    pin('back_exit', 'Back exit', 600, 300, { kind: 'exit', opensPlace: 'meadow' }),
    pin('other_exit', 'Other exit', 1000, 600, { kind: 'exit', opensPlace: 'sea' }),
];
const noop = () => undefined;
window.mountWorld = next => {
    const scope = { ...EVERYTHING_SCOPE, here: 'forest_temple', nextGoal: next ? { locationId: next, pinId: 'x' } : null };
    flushSync(() =>
        createRoot(document.body).render(
            <div className="fm-map-panel" style={{ height: 500 }}>
                <div className="map-stage" style={{ height: 500 }}>
                    <div id="viewport" className="map-viewport" style={{ position: 'relative', width: '100%', height: '100%' }}>
                        <MapMarkers view={view} npcs={[]} enemies={[]} partners={[]} landmarks={LANDMARKS} notes={[]}
                            noteDraft={null} art={{ gameId: null, actors: undefined, icons: undefined, imageExt: 'webp',
                            gameState: null, pinRules: [], activeObjectives: [] }} categories={[]}
                            isSpotlit={() => false} doneState={() => ({ done: false, auto: false, manual: false })}
                            onOpen={noop} playerPinRef={{ current: null }} grouping={null} unseen={new Set()}
                            placeNames={false} placeMarks={{ ...placeMarksOf(scope, 'overworld', LANDMARKS), lit: lm => lm.id === 'back_exit' }} />
                    </div>
                </div>
                <div id="card" className="spot-popover" style={{ position: 'relative' }}>
                    <div className="spot-actions"><OpenMapButton opensPlace="lake" onOpenPlace={noop} close={noop} /></div>
                </div>
            </div>,
        ),
    );
    arrangeMapLabels(document.getElementById('viewport'));
};
`;

const PANEL = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MapPanel } from './packages/web/src/map/MapPanel.tsx';
import { mapPanelProps } from './packages/web/src/testing/mapPanelProps.ts';
import { scopeAt, underSpoilers } from './packages/web/src/testing/spoilers.tsx';
import { pos, state } from './packages/web/src/testing/fixtures.ts';
import { DEFAULT_SPOILER_LEVEL } from '@mabelguide/sdk';

const cal = ['c1', 'c2', 'c3'].map((id, n) => ({ id, label: id, kind: 'calibration', world: [n + 1, 0, n + 1] }));
const floor = (id, name, viewBox, landmarks, shared) => ({
    id, name, priority: shared ? 0 : 1, rooms: [], svg: id + '.svg', affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0, headingSign: 1, landmarks: [...cal, ...landmarks],
    ...(viewBox ? { viewBox } : {}), ...(shared ? { shared: true } : {}),
});
const OWN = [{ id: 'mark', label: 'Mark', world: [50, 0, 50] }];
const WORLD = [
    { id: 'meadow', label: 'Sacred Meadow', world: [20, 0, 20], opensPlace: 'meadow' },
    { id: 'mountain', label: 'Death Mountain', world: [180, 0, 80], opensPlace: 'mountain' },
];
window.mountPanel = () => {
    const gameState = state({ position: pos(5, 5, 5), locationId: 'temple' });
    const map = { viewBox: [100, 100], hysteresisMs: 500, layers: [
        floor('f1', 'Temple', null, OWN, false),
        floor('whole', 'Whole map', [200, 100], WORLD, true),
    ] };
    window.fetch = () => Promise.resolve(new Response('', { status: 404 }));
    const props = mapPanelProps({ gameState, mapConfig: map, mapOptions: { ...mapPanelProps().mapOptions, groupPinsBelowZoom: 0 } });
    const host = document.createElement('div');
    host.style.cssText = 'width:100%;height:600px;position:relative';
    document.body.appendChild(host);
    flushSync(() => createRoot(host).render(underSpoilers(<MapPanel {...props} />, scopeAt(DEFAULT_SPOILER_LEVEL, { state: gameState, here: 'temple' }))));
};
`;

async function script(entry = ENTRY) {
    const out = await build({
        stdin: { contents: entry, resolveDir: ROOT, loader: 'tsx', sourcefile: 'whole-map.tsx' },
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

/* runs in the page */
function measure() {
    const box = el => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const pins = [...document.querySelectorAll('button.map-landmark')].map(b => ({
        name: (b.getAttribute('aria-label') ?? b.querySelector('.landmark-tag')?.textContent ?? '')
            .replace(/^Next: /, '')
            .replace(/, you are here$/, ''),
        ringed: b.classList.contains('is-next-pin'),
        here: b.classList.contains('is-here-pin'),
        lit: b.classList.contains('is-lit-exit'),
        glow: window.getComputedStyle(b.firstElementChild).boxShadow,
        marker: box(b.firstElementChild),
    }));
    const open = [...document.querySelectorAll('button')].find(b => b.textContent === 'Open map');
    return {
        viewport: box(document.getElementById('viewport')),
        card: box(document.getElementById('card')),
        pins,
        open: open ? box(open) : null,
    };
}

const inside = (r, outer) =>
    r.left >= outer.left - SLACK &&
    r.right <= outer.right + SLACK &&
    r.top >= outer.top - SLACK &&
    r.bottom <= outer.bottom + SLACK;

function judge(label, scene, m, fail) {
    const ringed = m.pins.filter(p => p.ringed).map(p => p.name);
    fail(
        JSON.stringify(ringed.sort()) === JSON.stringify(scene.ringed),
        `${label}: ringed ${JSON.stringify(ringed)}, not ${JSON.stringify(scene.ringed)}`,
    );
    const here = m.pins.filter(p => p.here).map(p => p.name);
    fail(
        JSON.stringify(here) === JSON.stringify(['Sacred Meadow']),
        `${label}: "you are here" on ${JSON.stringify(here)}, not the pin of the player's place`,
    );
    /* MAP-519: the exit back is gold (a ring in the accent colour), and no other pin is */
    const lit = m.pins.filter(p => p.lit).map(p => p.name);
    fail(
        JSON.stringify(lit) === JSON.stringify(['Back exit']),
        `${label}: lit exits ${JSON.stringify(lit)}, not the one back`,
    );
    for (const p of m.pins)
        fail(
            /0px 0px 0px 5px/.test(p.glow) === p.lit,
            `${label}: "${p.name}" ${p.lit ? 'has no ring' : 'has a ring'} (box-shadow ${p.glow})`,
        );
    for (const p of m.pins)
        fail(inside(p.marker, m.viewport), `${label}: "${p.name}" lies outside the wide canvas`);
    fail(m.open !== null, `${label}: no "Open map" button`);
    if (m.open) {
        fail(
            m.open.bottom - m.open.top >= TARGET - SLACK,
            `${label}: "Open map" is ${m.open.bottom - m.open.top} px high, under ${TARGET}`,
        );
        fail(inside(m.open, m.card), `${label}: "Open map" is not inside the card`);
    }
}

/* the REAL MapPanel at the default level: own floor, then the wide shared one, then back (MAP-500,
 * MAP-509). Runs in the page; returns what is on screen after each step. */
async function panelSteps() {
    const wait = () => new Promise(r => setTimeout(r, 400));
    const floors = () => [...document.querySelectorAll('button.fl-btn')];
    const snap = name => {
        const stage = document.querySelector('.map-stage, .map-canvas, .map-viewport');
        const box = stage?.getBoundingClientRect();
        const pins = [...document.querySelectorAll('button.map-landmark')].map(b => {
            const r = b.firstElementChild.getBoundingClientRect();
            return {
                name: b.getAttribute('aria-label') ?? b.textContent ?? '',
                in: box
                    ? r.left >= box.left - 2 &&
                      r.right <= box.right + 2 &&
                      r.top >= box.top - 2 &&
                      r.bottom <= box.bottom + 2
                    : false,
            };
        });
        return {
            name,
            active: floors()
                .filter(b => b.classList.contains('active'))
                .map(b => b.textContent),
            pins,
            stage: box !== undefined,
        };
    };
    const out = [];
    window.mountPanel();
    await wait();
    out.push(snap('own'));
    floors().at(-1)?.click();
    await wait();
    out.push(snap('wide'));
    floors()[0]?.click();
    await wait();
    out.push(snap('own again'));
    return out;
}

async function checkPanel(browser, sheet, failures) {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    await page.setContent(
        `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
    );
    await page.addScriptTag({ content: await script(PANEL) });
    const steps = await page.evaluate(panelSteps);
    await page.close();
    const [own, wide, again] = steps;
    const ok = (c, msg) => c || failures.push(`panel: ${msg}`);
    ok(own.stage && own.pins.some(p => p.name.includes('Mark')), 'the own floor draws its pin');
    ok(
        wide.active.length === 1 && wide.active[0] !== own.active[0],
        'the wide floor is the one shown',
    );
    ok(wide.pins.length >= 2, `the wide floor draws its place pins: ${JSON.stringify(wide.pins)}`);
    ok(
        wide.pins.every(p => p.in),
        `a pin of the wide floor is off the canvas: ${JSON.stringify(wide.pins.filter(p => !p.in))}`,
    );
    ok(again.active[0] === own.active[0], 'back on the own floor');
    ok(
        again.pins.some(p => p.name.includes('Mark')),
        'the own floor draws its pin again',
    );
    ok(
        again.pins.every(p => p.in),
        `a pin of the own floor is off the canvas: ${JSON.stringify(again.pins.filter(p => !p.in))}`,
    );
    return steps.length;
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const code = await script();
    const failures = [];
    let measured = 0;
    const browser = await chromium.launch();
    try {
        for (const win of WINDOWS) {
            const page = await browser.newPage({
                viewport: { width: win.width, height: win.height },
            });
            for (const scene of SCENES) {
                await page.setContent(
                    `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                );
                await page.addScriptTag({ content: code });
                await page.evaluate(next => window.mountWorld(next), scene.next);
                const m = await page.evaluate(measure);
                measured++;
                judge(
                    `${win.name}, ${scene.name}`,
                    scene,
                    m,
                    (ok, msg) => ok || failures.push(msg),
                );
            }
            await page.close();
        }
        measured += await checkPanel(browser, sheet, failures);
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-whole-map: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-whole-map: ${measured} maps measured: Next and "you are here" on the right pins, the exit back lit, the wide canvas fits, "Open map" is a ${TARGET} px target`,
    );
}

await main();
