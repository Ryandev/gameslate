#!/usr/bin/env node
/*
 * Offline check of a crowded Map (docs/specs/map.md, MAP-200), at a phone (390 x 844), in the real
 * built CSS. The real MapMarkers is drawn to markup with ~200 unhurt enemies, pins that group into
 * bubbles, two hurt enemies and a boss in its fight, each with unhurt neighbours drawn right over
 * its bar (the hurt ones listed first, the order that hid them), a group's number sitting on one
 * bar, and the player's arrow on a hurt enemy. It asserts, point by point along each bar, that the
 * topmost thing there is the hurt enemy itself (so the bar is wholly visible), that a boss is
 * above a hurt enemy, and that the player's arrow is the topmost thing at its own centre. No
 * screenshot is taken, so no baseline is touched.
 * It reads the BUILT stylesheet in packages/web/dist/assets, so it tests whatever was last built:
 * run `yarn build:web` first, then `node tools/ui-check-map-crowd.mjs`. It exits non-zero, naming
 * that command, when the built CSS is missing or older than packages/web/src/styles.css.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const W = 390;
const H = 844;

const ENTRY = `
import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MapMarkers } from './packages/web/src/map/MapMarkers.tsx';

const W = ${W}, H = ${H}, K = 1000 / W;
const layer = { id: 'f', name: 'F', priority: 0, rooms: [], svg: '', affine: [1, 0, 0, 1, 0, 0],
    headingOffsetDeg: 0, headingSign: 1, landmarks: [] };
const view = { layer, vbW: 1000, vbH: H * K, angles: { yawDeg: 0, pitchDeg: 90 }, pivotY: 0 };
const at = (px, py) => ({ x: px * K, y: 0, z: py * K });

const hurtA = { id: 'hurtA', label: 'Hurt A', ...at(120, 200), health: { left: 30, full: 100 } };
const hurtB = { id: 'hurtB', label: 'Hurt B', ...at(250, 300), health: { left: 60, full: 100 } };
const boss = { id: 'boss', label: 'Boss', ...at(200, 600), boss: true, health: { left: 500, full: 1000 } };
const hurtC = { id: 'hurtC', label: 'Hurt C', ...at(215, 600 + 24), health: { left: 10, full: 100 } };
const hurt = [hurtA, hurtB, boss, hurtC];
/* a hurt enemy on the boss's exact spot, where the player's arrow will stand (its bar is not asked) */
const under = { id: 'under', label: 'Under', ...at(200, 600), health: { left: 40, full: 100 } };

/* unhurt enemies over each one's token and bar, then a grid over the whole map */
const crowd = [];
let n = 0;
const add = (px, py) => crowd.push({ id: 'e' + n++, label: 'Imp', ...at(px, py) });
for (const h of hurt) {
    const px = h.x / K, py = h.z / K;
    for (const [dx, dy] of [[0, 0], [-8, 14], [8, 16], [0, 20], [-16, 18], [16, 18], [0, 28]]) add(px + dx, py + dy);
}
for (let x = 10; x < W; x += 24) for (let y = 20; y < H - 60; y += 24) if (n < 191) add(x, y);

/* pins that group, with a bubble over hurt B's bar */
const pins = [];
const pin = (id, px, py) => pins.push({ id, label: id, world: [px * K, 0, py * K] });
for (const dx of [-6, 0, 6]) pin('g' + dx, 250 + dx, 300 + 22);
for (const dx of [-6, 0, 6]) pin('h' + dx, 340 + dx, 100);

export function crowdMarkup() {
    const enemies = [...hurt, under, ...crowd];
    return renderToStaticMarkup(
        <MapMarkers view={view} npcs={[]} enemies={enemies} partners={[]} landmarks={pins} notes={[]}
            noteDraft={null} art={{ gameId: null, actors: undefined, icons: undefined, imageExt: 'png',
                gameState: null, pinRules: [], activeObjectives: [] }}
            categories={[]} isSpotlit={() => false} doneState={() => ({ done: false, auto: false })}
            onOpen={() => undefined} playerPinRef={createRef()}
            grouping={{ radius: 40 * K, onZoomTo: () => undefined }} unseen={new Set()} placeNames={false} />,
    );
}
`;

async function drawn() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'map-crowd.tsx' },
        bundle: true,
        write: false,
        format: 'cjs',
        platform: 'node',
        jsx: 'automatic',
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    const file = path.join(ROOT, '.harness', 'map-crowd-entry.cjs');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, out.outputFiles[0].text);
    return createRequire(import.meta.url)(file);
}

/* runs in the page: what is topmost along each hurt enemy's bar, and at the player's centre */
function measure() {
    const top = (x, y) => document.elementsFromPoint(x, y)[0] ?? null;
    const bars = [...document.querySelectorAll('.map-landmark.kind-enemy')]
        .filter(b => b.querySelector('.enemy-health') && !b.title.startsWith('Under'))
        .map(btn => {
            const r = btn.querySelector('.enemy-health').getBoundingClientRect();
            const hidden = [0.02, 0.25, 0.5, 0.75, 0.98]
                .map(f => [r.left + r.width * f, r.top + r.height / 2])
                .filter(([x, y]) => {
                    const t = top(x, y);
                    return !(t && btn.contains(t));
                }).length;
            return { label: btn.title, hidden, width: r.width, height: r.height };
        });
    const bubbles = document.querySelectorAll('.map-cluster').length;
    const player = document.querySelector('.player-pin');
    const pr = player.getBoundingClientRect();
    const cx = pr.left + pr.width / 2;
    const cy = pr.top + pr.height / 2;
    /* the real stacking: what the browser hits at the arrow's centre */
    const t = document.elementFromPoint(cx, cy);
    /* the boss over the hurt enemy next to it: topmost where their tokens meet */
    const rank = label => {
        const b = [...document.querySelectorAll('.map-landmark')].find(e =>
            e.title.startsWith(label),
        );
        return b ? Number(window.getComputedStyle(b).zIndex) : null;
    };
    return {
        bars,
        bubbles,
        playerOnTop: t === player || Boolean(t && player.contains(t)),
        z: { hurt: rank('Hurt A'), boss: rank('Boss'), imp: rank('Imp') },
        pinZ: Number(window.getComputedStyle(document.querySelector('.map-cluster')).zIndex),
    };
}

async function main() {
    const css = fs.existsSync(ASSETS) ? fs.readdirSync(ASSETS).find(f => f.endsWith('.css')) : null;
    if (!css) {
        console.error('ui-check-map-crowd: no built stylesheet; run `yarn build:web` first');
        process.exit(1);
    }
    const built = path.join(ASSETS, css);
    if (fs.statSync(built).mtimeMs < fs.statSync(SRC_CSS).mtimeMs) {
        console.error(
            'ui-check-map-crowd: the built stylesheet is older than packages/web/src/styles.css; run `yarn build:web` first',
        );
        process.exit(1);
    }
    const sheet = fs.readFileSync(built, 'utf8');
    const { crowdMarkup } = await drawn();
    const failures = [];
    const browser = await chromium.launch();
    let m;
    try {
        const page = await browser.newPage({ viewport: { width: W, height: H } });
        /* the pointer-events: none arrow and bars still take part in the stacking being asked */
        const html = `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}
            *{pointer-events:auto!important}</style></head><body style="margin:0">
            <div class="fm-map-panel"><div class="map-stage" style="width:${W}px;height:${H}px">
            <div class="map-viewport">${crowdMarkup()}</div></div></div></body></html>`;
        await page.setContent(html);
        /* the player's arrow stands on the boss's token, with a hurt enemy drawn on the same spot */
        await page.evaluate(() => {
            const b = [...document.querySelectorAll('.map-landmark')].find(e =>
                e.title.startsWith('Boss'),
            );
            const r = b.getBoundingClientRect();
            const x = r.left + r.width / 2;
            const y = r.top + r.height / 2;
            const p = document.querySelector('.player-pin');
            p.style.opacity = '1';
            p.style.left = `${x - 13}px`;
            p.style.top = `${y - 13}px`;
        });
        m = await page.evaluate(measure);
        await page.close();
    } finally {
        await browser.close();
    }
    if (m.bars.length !== 4) failures.push(`${m.bars.length} bars drawn, wanted 4`);
    if (m.bubbles < 2) failures.push(`only ${m.bubbles} group numbers drawn, wanted 2 or more`);
    for (const b of m.bars) {
        if (b.width <= 0 || b.height <= 0) failures.push(`${b.label}: no bar to see`);
        if (b.hidden > 0)
            failures.push(
                `${b.label}: ${b.hidden} of 5 points on its bar are under something else`,
            );
    }
    if (!(m.z.boss > m.z.hurt && m.z.hurt > m.z.imp))
        failures.push(`stacking is not boss > hurt > unhurt (${JSON.stringify(m.z)})`);
    if (!(m.z.hurt > m.pinZ))
        failures.push(`a hurt enemy (${m.z.hurt}) is not above a group (${m.pinZ})`);
    if (!m.playerOnTop) failures.push("the player's arrow is not topmost at its centre");
    if (failures.length > 0) {
        console.error(
            `ui-check-map-crowd: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-map-crowd: ${m.bars.length} bars wholly visible among ${m.bubbles} group numbers and a crowd, the arrow on top`,
    );
}

await main();
