#!/usr/bin/env node
/*
 * Offline check of the goal pins on the Whole map (docs/specs/map.md, MAP-441 to MAP-443), at a
 * phone (390 px) and iPad landscape (1180 x 820), in the real built CSS. A made-up Whole map has
 * three goal pins (one `always`) and a plain pin; the page filters them with the app's own
 * `pinSpoilerView` for what NEXT names (nothing, a goal pin's goal, the `always` pin's), draws the
 * real MapMarkers and runs the real label pass. It asserts with computed styles and
 * getBoundingClientRect that a goal pin is drawn, ringed and labelled "Next: <name>" while Next is
 * its goal, is not drawn at all when Next names another goal or nothing, an `always` pin is drawn
 * in each case and ringed only when Next is it, and a plain pin is the same in each. No screenshot
 * is taken, so no baseline is touched. Run `yarn build:web` first, then
 * `node tools/ui-check-goal-pins.mjs`.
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
const TOWER = { locationId: 'tower', pinId: 'door' };
const SAVE = { locationId: 'keep', pinId: 'save' };
const SCENES = [
    { name: 'Next shows nothing', next: null, drawn: ['Plain chest', 'Save Room'], ringed: [] },
    {
        name: 'Next is the tower',
        next: TOWER,
        drawn: ['Clock Tower', 'Plain chest', 'Save Room'],
        ringed: ['Clock Tower'],
    },
    {
        name: 'Next is the always pin',
        next: SAVE,
        drawn: ['Plain chest', 'Save Room'],
        ringed: ['Save Room'],
    },
];

/* the page: the app's own filter, markers and label pass, over a made-up map */
const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MapMarkers } from './packages/web/src/map/MapMarkers.tsx';
import { arrangeMapLabels } from './packages/web/src/map/map-labels.ts';
import { pinSpoilerView } from './packages/web/src/spoilers/pinSpoilers.ts';
import { EVERYTHING_SCOPE } from './packages/web/src/spoilers/spoiler-scope.ts';

const layer = { id: 'f', name: 'f', priority: 0, rooms: [], svg: 'f.svg', affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0, headingSign: 1, landmarks: [] };
const view = { layer, vbW: 100, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 }, pivotY: 0 };
const pin = (id, label, x, z, goal) => ({ id, label, world: [x, 0, z], ...(goal ? { goal } : {}) });
const LANDMARKS = [
    pin('tower_mark', 'Clock Tower', 40, 40, { locationId: 'tower', pinId: 'door' }),
    pin('keep_mark', 'Castle Keep', 70, 30, { locationId: 'keep', pinId: 'gate' }),
    pin('save_mark', 'Save Room', 20, 70, { locationId: 'keep', pinId: 'save', always: true }),
    pin('plain', 'Plain chest', 60, 60),
];
const noop = () => undefined;
window.mountGoals = next => {
    const scope = { ...EVERYTHING_SCOPE, nextGoal: next };
    const ctx = { scope, state: null, pinRules: [], manualDoneForGame: undefined, pinCategories: undefined };
    const drawn = LANDMARKS.filter(lm => pinSpoilerView(lm, 'whole', ctx) !== 'withheld');
    flushSync(() =>
        createRoot(document.body).render(
            <div className="fm-map-panel" style={{ height: 500 }}>
                <div className="map-stage" style={{ height: 500 }}>
                    <div id="viewport" className="map-viewport" style={{ position: 'relative', width: '100%', height: '100%' }}>
                        <MapMarkers view={view} npcs={[]} enemies={[]} partners={[]} landmarks={drawn} notes={[]}
                            noteDraft={null} art={{ gameId: null, actors: undefined, icons: undefined, imageExt: 'webp',
                            gameState: null, pinRules: [], activeObjectives: [] }} categories={[]}
                            isSpotlit={() => false} doneState={() => ({ done: false, auto: false, manual: false })}
                            onOpen={noop} playerPinRef={{ current: null }} grouping={null} unseen={new Set()}
                            placeNames={false} nextGoal={next} />
                    </div>
                </div>
            </div>,
        ),
    );
    arrangeMapLabels(document.getElementById('viewport'));
};
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'goal-pins.tsx' },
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
    const pins = [...document.querySelectorAll('button.map-landmark')].map(b => {
        const tag = b.querySelector('.landmark-tag');
        const ring = window.getComputedStyle(b, '::after');
        return {
            text: tag?.textContent ?? '',
            ringed:
                b.classList.contains('is-next-pin') &&
                ring.content !== 'none' &&
                ring.content !== 'normal',
            ringWidth: Number.parseFloat(ring.width),
            tag: tag ? box(tag) : null,
            tagShown:
                !!tag &&
                window.getComputedStyle(tag).display !== 'none' &&
                b.dataset.labelSide !== 'hidden',
            marker: box(b.firstElementChild),
        };
    });
    return { viewport: box(document.getElementById('viewport')), pins };
}

const overlaps = (a, b) =>
    a.left < b.right - SLACK &&
    b.left < a.right - SLACK &&
    a.top < b.bottom - SLACK &&
    b.top < a.bottom - SLACK;
const inside = (r, outer) =>
    r.left >= outer.left - SLACK &&
    r.right <= outer.right + SLACK &&
    r.top >= outer.top - SLACK &&
    r.bottom <= outer.bottom + SLACK;

function judge(label, scene, m, fail) {
    const words = m.pins.map(p => p.text.replace(/^Next: /, ''));
    fail(
        JSON.stringify([...words].sort()) === JSON.stringify(scene.drawn),
        `${label}: drawn ${JSON.stringify([...words].sort())}, not ${JSON.stringify(scene.drawn)}`,
    );
    const ringed = m.pins.filter(p => p.ringed).map(p => p.text);
    fail(
        JSON.stringify(ringed.sort()) ===
            JSON.stringify(scene.ringed.map(n => `Next: ${n}`).sort()),
        `${label}: ringed ${JSON.stringify(ringed)}, labelled "Next: <name>" for ${JSON.stringify(scene.ringed)}`,
    );
    for (const p of m.pins.filter(q => q.ringed)) {
        fail(p.ringWidth >= 42 - SLACK, `${label}: the ring of "${p.text}" is ${p.ringWidth} px`);
        fail(
            p.tagShown && p.tag && inside(p.tag, m.viewport),
            `${label}: "${p.text}" is not shown inside the Map`,
        );
        for (const o of m.pins)
            if (o !== p)
                fail(
                    !(p.tag && overlaps(p.tag, o.marker)),
                    `${label}: "${p.text}" lies over "${o.text}"`,
                );
    }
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
                await page.evaluate(next => window.mountGoals(next), scene.next);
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
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-goal-pins: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-goal-pins: ${measured} maps measured: goal pins drawn and ringed only while Next is their goal`,
    );
}

await main();
