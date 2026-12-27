#!/usr/bin/env node
/*
 * Offline check of an exit that opens a map in a crowd (docs/specs/map.md, MAP-558 to MAP-562, #839),
 * at a phone (390 x 844) and an iPad (820 x 1180), in the real built CSS. The map is the shape of
 * Termina Field in Majora's Mask, with nothing of the game in it: a ring of four gates that open
 * the map of a place, eight holes that open nothing, and thirty enemies with health bars, some of
 * them lying over the gates. The page draws the app's own MapMarkers, the app's own label pass and
 * the app's own rule for what a tap opens. Per gate it measures whether its name is drawn, what is
 * stacked over it, and the place a real tap on it opens; the verdict is `exitProblems`
 * (tools/ui-check-exit-names-judge.mjs, tested on made-up measurements in
 * tests/ui-check-exit-names.test.ts). No screenshot is taken, so no baseline is touched. Run
 * `yarn build:web` first, then `node tools/ui-check-exit-names.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { exitProblems } from './ui-check-exit-names-judge.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');

const WINDOWS = [
    { name: 'phone 390 x 844', width: 390, height: 844 },
    { name: 'ipad 820 x 1180', width: 820, height: 1180 },
];

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MapMarkers } from './packages/web/src/map/MapMarkers.tsx';
import { placeMarksOf } from './packages/web/src/map/placeMarks.ts';
import { exitToOpen } from './packages/web/src/map/exitTap.ts';
import { arrangeMapLabels } from './packages/web/src/map/map-labels.ts';
import { EVERYTHING_SCOPE } from './packages/web/src/spoilers/spoiler-scope.ts';

const GATES = ['North', 'East', 'South', 'West'];
const noop = () => undefined;

window.mountField = (w, h) => {
    const layer = { id: 'field', name: 'Field', priority: 0, rooms: [], svg: 'f.svg', affine: [1, 0, 0, 0, 1, 0],
        headingOffsetDeg: 0, headingSign: 1, landmarks: [] };
    const view = { layer, vbW: w, vbH: h, angles: { yawDeg: 0, pitchDeg: 90 }, pivotY: 0 };
    const [cx, cy, r] = [w / 2, h / 2, Math.min(w, h) * 0.38];
    const at = [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]];
    const exit = (id, label, x, z, extra) => ({ id, label, kind: 'exit', world: [x, 0, z], ...extra });
    const gates = GATES.map((g, i) =>
        exit('gate' + i, 'Exit to ' + g + ' Clock Town', at[i][0], at[i][1], { opensPlace: g.toLowerCase() }));
    /* two holes beside each gate: they open nothing, and they take the gate's sides */
    const holes = at.flatMap(([x, z], i) => [
        exit('holeA' + i, 'Hole to a grotto', x + 30, z + 6, {}),
        exit('holeB' + i, 'Hole to a grotto', x - 30, z - 6, {}),
    ]);
    /* thirty enemies: three over each gate's marker and one whose bar lies over it, the rest apart */
    const near = at.flatMap(([x, z], i) => [[-7, 3], [6, -4], [0, 9], [0, -13]].map(([dx, dz], j) =>
        ({ id: 'e' + i + j, x: x + dx, z: z + dz })));
    const apart = Array.from({ length: 30 - near.length }, (_, k) =>
        ({ id: 'a' + k, x: 24 + ((k * 53) % (w - 48)), z: 24 + ((k * 97) % (h - 48)) }));
    const enemies = [...near, ...apart].map(e => ({ id: e.id, label: 'Enemy ' + e.id, x: e.x, y: 0, z: e.z,
        health: { left: 6, full: 10 } }));
    window.__opened = [];
    const scope = { ...EVERYTHING_SCOPE, here: 'field', nextGoal: null };
    const gate = { here: 'field', shown: true, openable: () => true, hasMap: () => true };
    const marks = { ...placeMarksOf(scope), card: lm => (exitToOpen(lm, gate) === undefined ? undefined : noop) };
    flushSync(() =>
        createRoot(document.body).render(
            <div className="fm-map-panel">
                <div className="map-stage" style={{ width: w, height: h }}>
                    <div id="viewport" className="map-viewport" style={{ position: 'relative', width: w, height: h }}>
                        <MapMarkers view={view} npcs={[]} enemies={enemies} partners={[]} landmarks={[...holes, ...gates]}
                            notes={[]} noteDraft={null} art={{ gameId: null, actors: undefined, icons: undefined,
                            imageExt: 'webp', gameState: null, pinRules: [], activeObjectives: [] }} categories={[]}
                            isSpotlit={() => false} doneState={() => ({ done: false, auto: false, manual: false })}
                            onOpen={lm => { const to = exitToOpen(lm, gate); if (to !== undefined) window.__opened.push(to); }}
                            playerPinRef={{ current: null }} grouping={null} unseen={new Set()}
                            placeNames={false} placeMarks={marks} />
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
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'exit-names.tsx' },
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

/* runs in the page: what is drawn, and where a tap on each gate should go */
function measure() {
    const rect = el => el.getBoundingClientRect();
    const meets = (a, b) =>
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const z = el => Number.parseInt(window.getComputedStyle(el).zIndex, 10);
    const drawn = el => {
        const s = window.getComputedStyle(el);
        return el.getClientRects().length > 0 && s.visibility !== 'hidden' && s.opacity !== '0';
    };
    const pins = [...document.querySelectorAll('button.map-landmark')];
    const exits = pins.filter(p => p.classList.contains('kind-exit'));
    const gates = exits.filter(p => p.classList.contains('opens-map'));
    const holes = exits.filter(p => !p.classList.contains('opens-map'));
    const under = [
        ...pins.filter(p => p.classList.contains('kind-enemy')),
        ...[...document.querySelectorAll('.enemy-bar-layer')].filter(drawn),
    ];
    return {
        enemies: pins.filter(p => p.classList.contains('kind-enemy')).length,
        holes: {
            total: holes.length,
            named: holes.filter(p => drawn(p.querySelector('.landmark-tag'))).length,
        },
        gates: gates.map(p => {
            const marker = rect(p.firstElementChild);
            const over = under.filter(e => meets(rect(e), marker)).map(z);
            return {
                name: p.querySelector('.landmark-tag').textContent,
                named: drawn(p.querySelector('.landmark-tag')) && p.dataset.labelSide !== 'hidden',
                z: z(p),
                zOver: over.length > 0 ? Math.max(...over) : null,
                at: { x: marker.left + marker.width / 2, y: marker.top + marker.height / 2 },
            };
        }),
    };
}

/* the place a gate's name says it leads to: "Exit to North Clock Town" opens "north" */
const placeOf = name => /^Exit to (\w+)/.exec(name)?.[1]?.toLowerCase() ?? '';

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
            await page.setContent(
                `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body style="margin:0"></body></html>`,
            );
            await page.addScriptTag({ content: code });
            await page.evaluate(([w, h]) => window.mountField(w, h), [win.width, win.height]);
            const m = await page.evaluate(measure);
            /* a real tap on each gate's marker, through the app's own hit handling */
            for (const g of m.gates) {
                await page.evaluate(() => {
                    window.__opened = [];
                });
                await page.mouse.click(g.at.x, g.at.y);
                const [opened] = await page.evaluate(() => window.__opened);
                g.opened = opened ?? null;
                g.expects = placeOf(g.name);
            }
            measured++;
            failures.push(...exitProblems(win.name, m));
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-exit-names: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-exit-names: ${measured} maps measured: all four gates named, over the enemies and their bars, and each tap opens its place`,
    );
}

await main();
