#!/usr/bin/env node
/*
 * Offline check of the floor crossfade (docs/specs/map.md, MAP-335, MAP-338, MAP-429, MAP-430), in
 * the real built CSS and a real browser. The real useFloorCrossfade and FloorLayers are mounted
 * over two or three floors drawn as plain boxes, with a pin that is in neither layer. It asserts
 * that after a switch the held layer lies over the new one in the same box, takes no touch, and its
 * fade ends at nothing (kept there) while the new one's ends at full strength; that a second tap
 * mid-fade starts both fades over; that with reduce motion nothing is held or animated; and that
 * the pin stays at full strength through it. No screenshot is taken, so no baseline is touched.
 * Run `yarn build:web` first, then `node tools/ui-check-map-crossfade.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { crossfadeScript } from './ui-check-map-crossfade-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');

/* runs in the page (the 200 is FADE_MS, hooks/useFloorCrossfade.ts) */
function atOnce() {
    const box = el => {
        const r = el.getBoundingClientRect();
        return [r.left, r.top, r.width, r.height].map(n => Math.round(n * 10) / 10);
    };
    const layers = () => [...document.querySelectorAll('.map-floor-layer')];
    const out = { layers: layers().length };
    const leaving = document.querySelector('.map-floor-layer.is-leaving');
    const live = document.querySelector('.map-floor-layer:not(.is-leaving)');
    const anims = document.getAnimations();
    out.animations = anims.length;
    if (!leaving || !live) return out;
    out.sameBox = JSON.stringify(box(leaving)) === JSON.stringify(box(live));
    out.pointerEvents = window.getComputedStyle(leaving).pointerEvents;
    out.leavingFloor = leaving.querySelector('.picture')?.dataset.floor;
    out.liveFloor = live.querySelector('.picture')?.dataset.floor;
    const of = el => anims.find(a => a.effect?.target === el);
    const [out_, in_] = [of(leaving), of(live)];
    out.names = [out_?.animationName, in_?.animationName];
    out.fills = [out_?.effect.getComputedTiming().fill, in_?.effect.getComputedTiming().fill];
    out.startOpacity = [
        window.getComputedStyle(leaving).opacity,
        window.getComputedStyle(live).opacity,
    ];
    out.pin = window.getComputedStyle(document.getElementById('pin')).opacity;
    out.pinInLayer = document.getElementById('pin').closest('.map-floor-layer') !== null;
    out.times = [out_?.currentTime, in_?.currentTime];
    /* where each fade ends: seek to the end, as the page's own timer would after FADE_MS */
    for (const a of [out_, in_]) {
        a?.pause();
        a.currentTime = 200;
    }
    out.endOpacity = [
        window.getComputedStyle(leaving).opacity,
        window.getComputedStyle(live).opacity,
    ];
    return out;
}

async function scenario(browser, pages, { reduce }, run) {
    const page = await browser.newPage({
        viewport: { width: 700, height: 500 },
        reducedMotion: reduce ? 'reduce' : 'no-preference',
    });
    await page.setContent(
        `<!doctype html><html><head><meta charset="utf-8"><style>${pages.sheet}</style></head><body>` +
            '<div id="viewport" class="map-viewport" style="position:relative;width:600px;height:400px"></div></body></html>',
    );
    await page.addScriptTag({ content: pages.script });
    await page.addScriptTag({ content: `window.__atOnce = ${atOnce.toString()};` });
    await page.evaluate(() => window.mountStage());
    try {
        return await run(page);
    } finally {
        await page.close();
    }
}

async function checkTap(browser, pages, need) {
    /* a tap: the held layer is over the new one, takes no touch, fades to nothing; the new one in */
    await scenario(browser, pages, { reduce: false }, async page => {
        const m = await page.evaluate(() => {
            window.setFloor('f2');
            return window.__atOnce();
        });
        need(m.layers === 2, `after a tap ${m.layers} layers are drawn, not 2`);
        need(m.sameBox, 'the held layer is not in the same box as the new one');
        need(m.pointerEvents === 'none', `the held layer takes touch (${m.pointerEvents})`);
        need(
            m.leavingFloor === 'f1' && m.liveFloor === 'f2',
            'the held layer is not the floor just left',
        );
        need(
            m.names[0] === 'map-floor-out' && m.names[1] === 'map-floor-in',
            `animations are ${m.names}`,
        );
        need(
            m.fills[0] === 'forwards',
            `the held layer's fade does not stay at its end (${m.fills[0]})`,
        );
        need(
            Number(m.startOpacity[0]) > 0.9 && Number(m.startOpacity[1]) < 0.1,
            `the fades start at ${m.startOpacity}, not 1 and 0`,
        );
        need(
            m.endOpacity[0] === '0' && m.endOpacity[1] === '1',
            `the fades end at ${m.endOpacity}, not 0 and 1`,
        );
        need(m.pin === '1' && !m.pinInLayer, 'the pin is not at full strength outside both layers');
    });
}

async function checkSecondTap(browser, pages, need) {
    /* a second tap mid-fade: both fades start again, on new elements, the held one at full strength */
    await scenario(browser, pages, { reduce: false }, async page => {
        await page.evaluate(() => {
            window.setFloor('f2');
            window.__before = [...document.querySelectorAll('.map-floor-layer')];
        });
        await page.waitForTimeout(100);
        const m = await page.evaluate(() => {
            window.setFloor('f3');
            const r = window.__atOnce();
            r.fresh = [...document.querySelectorAll('.map-floor-layer')].every(
                el => !window.__before.includes(el),
            );
            return r;
        });
        need(
            m.leavingFloor === 'f2' && m.liveFloor === 'f3',
            'the second tap holds the wrong floor',
        );
        need(m.fresh, 'a second tap mid-fade reuses the layers, so the fades carry on');
        need(
            m.times.every(t => t < 50),
            `a second tap mid-fade leaves the fades at ${m.times} ms, not 0`,
        );
        need(
            Number(m.startOpacity[0]) > 0.9 && Number(m.startOpacity[1]) < 0.1,
            `after a second tap the fades start at ${m.startOpacity}`,
        );
        need(
            m.endOpacity[0] === '0' && m.endOpacity[1] === '1',
            `after a second tap the fades end at ${m.endOpacity}`,
        );
    });
}

async function checkReduced(browser, pages, need) {
    /* reduce motion: nothing held, nothing animated */
    await scenario(browser, pages, { reduce: true }, async page => {
        const m = await page.evaluate(() => {
            window.setFloor('f2');
            return {
                layers: document.querySelectorAll('.map-floor-layer').length,
                animations: document.getAnimations().length,
                floor: document.querySelector('.picture').dataset.floor,
            };
        });
        need(m.layers === 1 && m.floor === 'f2', `with reduce motion ${m.layers} layers are drawn`);
        need(m.animations === 0, `with reduce motion ${m.animations} animations run`);
    });
}

async function main() {
    const pages = { sheet: builtStylesheet(ASSETS, SRC_CSS), script: await crossfadeScript() };
    const failures = [];
    const need = (ok, msg) => ok || failures.push(msg);
    const browser = await chromium.launch();
    try {
        await checkTap(browser, pages, need);
        await checkSecondTap(browser, pages, need);
        await checkReduced(browser, pages, need);
    } finally {
        await browser.close();
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-map-crossfade: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        'ui-check-map-crossfade: held layer overlays, takes no touch, fades 1 to 0 and 0 to 1, restarts on a second tap, still with reduce motion, pin at full strength',
    );
}

await main();
