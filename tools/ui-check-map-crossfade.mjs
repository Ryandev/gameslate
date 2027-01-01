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

/* how long a fade that never begins is waited for */
const NO_FADE_MS = 5000;

/* Runs in the page, called before the change: what `atOnce` sees the moment an old floor starts to go,
 * or null when none does. Never by counting frames: on a slow machine two frames can come after the
 * 200 ms fade is over, and the old floor is gone. */
function atFadeStart(limitMs) {
    const going = () => document.querySelector('.map-floor-layer.is-fading-out');
    let before = going();
    return new Promise(resolve => {
        const end = seen => {
            watch.disconnect();
            clearTimeout(limit);
            resolve(seen);
        };
        const watch = new window.MutationObserver(() => {
            const now = going();
            if (now === null) before = null;
            else if (now !== before) end(window.atOnce());
        });
        const limit = setTimeout(() => end(null), limitMs);
        watch.observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['class'],
        });
    });
}

/* runs in the page (the 200 is FADE_MS, hooks/useFloorCrossfade.ts) */
function atOnce() {
    const box = el => {
        const r = el.getBoundingClientRect();
        return [r.left, r.top, r.width, r.height].map(n => Math.round(n * 10) / 10);
    };
    const leaving = document.querySelector('.map-floor-layer.is-leaving');
    const live = document.querySelector('.map-floor-layer:not(.is-leaving)');
    const anims = document.getAnimations();
    const out = {
        layers: document.querySelectorAll('.map-floor-layer').length,
        animations: anims.length,
    };
    if (!leaving || !live) return out;
    const style = el => window.getComputedStyle(el);
    out.sameBox = JSON.stringify(box(leaving)) === JSON.stringify(box(live));
    out.pointerEvents = style(leaving).pointerEvents;
    out.leavingFloor = leaving.querySelector('.picture')?.dataset.floor;
    out.liveFloor = live.querySelector('.picture')?.dataset.floor;
    const old = anims.find(a => a.effect?.target === leaving);
    out.liveAnimated = anims.some(a => a.effect?.target === live);
    out.name = old?.animationName;
    out.fill = old?.effect.getComputedTiming().fill;
    out.time = old?.currentTime ?? null;
    out.pin = style(document.getElementById('pin')).opacity;
    out.pinInLayer = document.getElementById('pin').closest('.map-floor-layer') !== null;
    /* the fade seen at its start, middle and end: the old floor's opacity and the new one's */
    out.samples = [];
    if (old) {
        old.pause();
        for (const t of [0, 50, 100, 150, 200]) {
            old.currentTime = t;
            out.samples.push([t, Number(style(leaving).opacity), Number(style(live).opacity)]);
        }
    }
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
    await page.addScriptTag({ content: `${atOnce.toString()}\n${atFadeStart.toString()}` });
    await page.evaluate(() => window.mountStage());
    try {
        return await run(page);
    } finally {
        await page.close();
    }
}

/* the old floor over the new one, taking no touch, fading 1 to 0 and staying there; the new one
 * never faded, so no moment dims the ground */
async function checkTap(browser, pages, need) {
    await scenario(browser, pages, { reduce: false }, async page => {
        const m = await page.evaluate(limitMs => {
            const seen = window.atFadeStart(limitMs);
            window.setFloor('f2');
            return seen;
        }, NO_FADE_MS);
        if (m === null) return need(false, 'after a tap the old floor never starts to fade');
        need(m.layers === 2, `after a tap ${m.layers} layers are drawn, not 2`);
        need(m.sameBox, 'the held layer is not in the same box as the new one');
        need(m.pointerEvents === 'none', `the held layer takes touch (${m.pointerEvents})`);
        need(
            m.leavingFloor === 'f1' && m.liveFloor === 'f2',
            'the held layer is not the floor just left',
        );
        need(m.name === 'map-floor-out', `the held layer's animation is ${m.name}`);
        need(m.fill === 'forwards', `the held layer's fade does not stay at its end (${m.fill})`);
        need(!m.liveAnimated, 'the new floor is animated: it must lie whole underneath');
        const [first, ...rest] = m.samples;
        need(first?.[1] === 1, `the old floor starts at ${first?.[1]}, not 1`);
        need(m.samples.at(-1)?.[1] === 0, `the old floor ends at ${m.samples.at(-1)?.[1]}, not 0`);
        need(
            rest.every((s, i) => s[1] < (m.samples[i]?.[1] ?? 0)),
            `the old floor does not fade steadily: ${m.samples.map(s => s[1])}`,
        );
        need(
            m.samples.every(s => s[2] === 1),
            `the new floor dips: ${m.samples.map(s => s[2])}`,
        );
        need(m.pin === '1' && !m.pinInLayer, 'the pin is not at full strength outside both layers');
    });
}

/* a second tap mid-fade: new elements, and the held one at full strength again */
async function checkSecondTap(browser, pages, need) {
    await scenario(browser, pages, { reduce: false }, async page => {
        await page.evaluate(() => {
            window.setFloor('f2');
            window.__before = [...document.querySelectorAll('.map-floor-layer')];
        });
        await page.waitForTimeout(100);
        const m = await page.evaluate(async limitMs => {
            const seen = window.atFadeStart(limitMs);
            window.setFloor('f3');
            const looked = await seen;
            const layers = [...document.querySelectorAll('.map-floor-layer')];
            return (
                looked && { ...looked, fresh: layers.every(el => !window.__before.includes(el)) }
            );
        }, NO_FADE_MS);
        if (m === null) return need(false, 'after a second tap the old floor never starts to fade');
        need(
            m.leavingFloor === 'f2' && m.liveFloor === 'f3',
            'the second tap holds the wrong floor',
        );
        need(m.fresh, 'a second tap mid-fade reuses the layers, so the fade carries on');
        need(m.time < 80, `a second tap mid-fade leaves the fade at ${m.time} ms, not 0`);
        need(
            m.samples[0]?.[1] === 1,
            `after a second tap the old floor starts at ${m.samples[0]?.[1]}`,
        );
        need(
            m.samples.every(s => s[2] === 1),
            'the new floor dips after a second tap',
        );
    });
}

/* the new picture not drawn: the old floor waits whole, no animation, then fades once it is */
async function checkHold(browser, pages, need) {
    await scenario(browser, pages, { reduce: false }, async page => {
        await page.evaluate(() => window.setFloor('f2', true));
        await page.waitForTimeout(450);
        const held = await page.evaluate(() => {
            const old = document.querySelector('.map-floor-layer.is-leaving');
            return {
                there: old !== null,
                opacity: old ? window.getComputedStyle(old).opacity : null,
                animations: document.getAnimations().length,
            };
        });
        need(held.there, 'the old floor is let go before the new picture is drawn');
        need(
            held.opacity === '1' && held.animations === 0,
            `the old floor waits at ${held.opacity} with ${held.animations} animations`,
        );
        const m = await page.evaluate(limitMs => {
            const seen = window.atFadeStart(limitMs);
            window.release();
            return seen;
        }, NO_FADE_MS);
        if (m === null) return need(false, 'the old floor waits on once the picture is drawn');
        need(
            m.name === 'map-floor-out' && m.time < 50,
            'the old floor does not fade once the picture is drawn',
        );
    });
}

/* another place: nothing held, nothing faded */
async function checkPlace(browser, pages, need) {
    await scenario(browser, pages, { reduce: false }, async page => {
        const m = await page.evaluate(() => {
            window.setFloor('f2', false, 'town');
            return {
                layers: document.querySelectorAll('.map-floor-layer').length,
                animations: document.getAnimations().length,
            };
        });
        need(
            m.layers === 1 && m.animations === 0,
            `a change of place draws ${m.layers} layers and ${m.animations} animations`,
        );
    });
}

/* reduce motion: nothing held, nothing animated */
async function checkReduced(browser, pages, need) {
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
        await checkHold(browser, pages, need);
        await checkPlace(browser, pages, need);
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
        'ui-check-map-crossfade: old floor over the new, takes no touch, waits for the picture, fades 1 to 0 with the new floor never dimmed, restarts on a second tap, no fade across places or with reduce motion, pin at full strength',
    );
}

await main();
