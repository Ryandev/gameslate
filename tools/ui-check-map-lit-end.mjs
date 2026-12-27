#!/usr/bin/env node
/*
 * Offline check that the far end of the way just taken is gold for a moment (docs/specs/map.md,
 * MAP-451, MAP-452), in the real built CSS and a real browser. The real FloorExitTags is drawn over
 * two ways, one of them lit: its tag's edge and its dot's ring are the theme's accent and its fill the tint of it (read from
 * the same token the map's dots use, no colour of its own), the other tag is as usual, and with
 * nothing lit both revert; with reduce motion asked for the colour applies all the same and nothing
 * animates. No screenshot is taken, so no baseline is touched.
 * Run `yarn build:web` first, then `node tools/ui-check-map-lit-end.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');

const ENTRY = `
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { FloorExitTags } from './packages/web/src/map/MapFloorTags.tsx';

const layer = { id: 'f1', name: 'Floor 1', priority: 0, rooms: [], svg: 'f1.svg', affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1 };
const layers = [layer, { ...layer, id: 'f2', name: 'Floor 2' }];
const view = { layer, vbW: 100, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 }, pivotY: 0 };
const exit = (x, to) => ({ from: 'f2', at: [x, 0, 50], to, arrive: [x, 0, 50], direction: 'down', needs: null });
const exits = [exit(20, 'f1'), exit(70, 'f1')];
let setLit = () => undefined;
function Stage() {
    const [lit, set] = useState(null);
    setLit = set;
    return <div className="map-viewport" style={{ position: 'relative', width: 400, height: 300 }}>
        <FloorExitTags exits={exits} layers={layers} view={view} onShowFloor={() => undefined} lit={lit} />
        <i id="gold" style={{ background: 'var(--accent)', color: 'var(--accent)' }} />
        <i id="tint" style={{ background: 'color-mix(in srgb, var(--accent) 35%, var(--surface))' }} />
    </div>;
}
window.mount = () => flushSync(() => createRoot(document.getElementById('app')).render(<Stage />));
window.setLit = at => flushSync(() => setLit(at));
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'lit-end.tsx' },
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

/* runs in the page: each tag's edge and its dot's ring, and the theme's gold */
function read() {
    const style = el => window.getComputedStyle(el);
    const gold = style(document.getElementById('gold')).backgroundColor;
    return {
        gold,
        tint: style(document.getElementById('tint')).backgroundColor,
        animations: document.getAnimations().length,
        tags: [...document.querySelectorAll('.map-floor-anchor')].map(a => ({
            lit: a.classList.contains('is-lit'),
            edge: style(a.querySelector('.map-floor-label')).borderTopColor,
            fill: style(a.querySelector('.map-floor-label')).backgroundColor,
            ring: style(a.querySelector('.trail-dot')).boxShadow,
            /* drawn in place of the words where they do not fit (MAP-493) */
            markFill: style(a.querySelector('.map-floor-mark')).backgroundColor,
            markEdge: style(a.querySelector('.map-floor-mark')).borderTopColor,
            markRing: style(a.querySelector('.map-floor-mark')).boxShadow,
        })),
    };
}

function judge(at, m, litIndex, failures) {
    const need = (ok, msg) => ok || failures.push(`${at}: ${msg}`);
    need(m.tags.length === 2, `${m.tags.length} tags drawn, not 2`);
    m.tags.forEach((t, i) => {
        const on = i === litIndex;
        need(t.lit === on, `tag ${i} is ${t.lit ? '' : 'not '}lit`);
        need(
            (t.edge === m.gold) === on,
            `tag ${i}'s edge is ${t.edge}, ${on ? 'not' : 'and not as usual, but'} the theme's gold ${m.gold}`,
        );
        need(
            (t.fill === m.tint) === on,
            `tag ${i}'s fill is ${t.fill}, ${on ? 'not' : 'and not as usual, but'} the tint of the theme's gold ${m.tint}`,
        );
        need(t.ring.includes(m.gold) === on, `tag ${i}'s dot ring is ${t.ring}`);
        need(
            [t.markEdge === m.gold, t.markFill === m.tint, t.markRing.includes(m.gold)].every(
                gold => gold === on,
            ),
            `MAP-493: tag ${i}'s round mark has the edge ${t.markEdge}, the fill ${t.markFill} and the ring ${t.markRing}`,
        );
    });
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const live = await script();
    const failures = [];
    const browser = await chromium.launch();
    try {
        for (const reduce of [false, true]) {
            const page = await browser.newPage({
                viewport: { width: 500, height: 400 },
                reducedMotion: reduce ? 'reduce' : 'no-preference',
            });
            await page.setContent(
                `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body><div id="app"></div></body></html>`,
            );
            await page.addScriptTag({ content: live });
            await page.evaluate(() => window.mount());
            /* the label pass isn't run here: both tags as it leaves one with no room for words */
            await page.evaluate(() => {
                for (const a of document.querySelectorAll('.map-floor-anchor'))
                    a.dataset.labelSide = 'mark';
            });
            const at = reduce ? 'reduced motion' : 'motion';
            await page.evaluate(`window.__read = ${read.toString()}`);
            judge(`${at}, nothing lit`, await page.evaluate(() => window.__read()), -1, failures);
            await page.evaluate(() => window.setLit({ at: [70, 0, 50], to: 'f1' }));
            const lit = await page.evaluate(() => window.__read());
            judge(`${at}, the second lit`, lit, 1, failures);
            if (lit.animations > 0) failures.push(`${at}: ${lit.animations} animations run`);
            await page.evaluate(() => window.setLit(null));
            judge(
                `${at}, after the moment`,
                await page.evaluate(() => window.__read()),
                -1,
                failures,
            );
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-map-lit-end: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        'ui-check-map-lit-end: the lit tag and its dot are the theme gold and revert, with or without reduced motion',
    );
}

await main();
