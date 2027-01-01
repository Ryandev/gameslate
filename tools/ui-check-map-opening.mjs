#!/usr/bin/env node
/*
 * Offline check of how close the Map opens and of its zoom button (docs/specs/map.md, MAP-43,
 * MAP-44, MAP-633): the real MapPanel over two made-up floors in the real built CSS, on an iPad, on phones
 * both ways up and on a TV, in Chromium and WebKit. A wide floor of small rooms opens on the player
 * with a room large enough to read, and one press shows the whole of it; a floor of three large
 * rooms opens whole. The zoom button goes step by step to the closest and round to the whole again,
 * by tap and by key; a page turned on its side opens again; it is a fingertip large and over nothing else in the bars.
 * Run `yarn build:web` first, then `node tools/ui-check-map-opening.mjs [folder for pictures]`.
 */
import path from 'node:path';
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import { SMALL, WIDE, openFloor, openingPage } from './ui-check-map-opening-entry.mjs';

const SIZES = [
    { name: 'iPad', width: 1180, height: 820 },
    { name: 'phone', width: 390, height: 844 },
    { name: 'small phone', width: 340, height: 700 },
    { name: 'phone on its side', width: 844, height: 390 },
    { name: 'TV', width: 1920, height: 1080 },
];
/* held one way, then the other */
const TURNED = ['iPad', 'phone', 'phone on its side'];
/* the room the player stands in on each floor, and the ordinary room's side in the drawing's units */
const WIDE_ROOM = 17;
const SMALL_ROOM = 1;
const ORDINARY = 16;
/* as packages/web/src/map/zoomPresets.ts has it */
const ROOM_READS_AT_PX = 40;
const MAX_DRAWN_PX = 9000;
const SIX_TIMES = 6;
const TOUCH_PX = 44;
/* Follow eases toward the player: near enough to the middle */
const NEAR_PX = 6;
const BANNER = 'The door past the long hall, then the lift down to the lowest floor';
const PICTURES = process.argv[2];

/* runs in the page */
function look() {
    const box = el => {
        const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
        return { left, top, right, bottom, width, height };
    };
    const zoom = document.querySelector('.map-zoom');
    const at = zoom && box(zoom);
    const hit = at && document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
    const others = '.map-bar-top button, .map-place-caption, .panel-tools button, .trail-tag';
    return {
        stage: box(document.querySelector('.map-stage')),
        map: box(document.querySelector('.map-viewport')),
        player: box(document.querySelector('.player-pin')),
        button: zoom && {
            ...at,
            says: zoom.getAttribute('aria-label'),
            lit: zoom.querySelectorAll('.is-lit').length,
            takesTap: zoom.contains(hit),
        },
        following: document.querySelector('.panel-tools .tool-btn.active') !== null,
        others: [...document.querySelectorAll(others)].map(el => ({
            ...box(el),
            name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim(),
        })),
    };
}

const middle = b => [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
const apart = (a, b) =>
    a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
const offMiddle = ({ player, stage }) => {
    const [x, y] = middle(player);
    const [u, v] = middle(stage);
    return Math.hypot(x - u, y - v);
};
const isWhole = ({ map, stage }) => map.width <= stage.width && map.height <= stage.height;

/** The button is a fingertip, inside the map, over none of the other controls, and says its step. */
function checkButton(seen, at, need) {
    const { button: b, stage, others } = seen;
    if (!b) return need(false, `MAP-43: ${at}: no zoom button`);
    need(
        b.width >= TOUCH_PX && b.height >= TOUCH_PX && b.takesTap,
        `MAP-43: ${at}: the zoom button is ${b.width} x ${b.height}, or something lies over it`,
    );
    need(
        b.left >= stage.left && b.right <= stage.right && b.bottom <= stage.bottom,
        `MAP-43: ${at}: the zoom button leaves the map`,
    );
    const under = others.filter(o => !apart(b, o)).map(o => o.name);
    need(under.length === 0, `MAP-43: ${at}: the zoom button lies over ${under.join(', ')}`);
    return need(
        b.says?.startsWith(`Zoom: step ${b.lit} of `) === true,
        `MAP-43: ${at}: "${b.says}" with ${b.lit} dots lit`,
    );
}

const stepsOf = seen => Number(seen.button?.says?.match(/of (\d+)$/)?.[1]);

/** Taps (or Enter, the keyboard's and the controller's way) from the whole floor round to it again. */
async function checkCycle(page, at, need) {
    await page.getByRole('button', { name: /back to the whole map/ }).click();
    const whole = await page.evaluate(look);
    need(
        isWhole(whole) && !whole.following,
        `MAP-633: ${at}: one press did not show the whole floor`,
    );
    checkButton(whole, `${at}, whole`, need);
    const steps = stepsOf(whole);
    let last = whole;
    for (let step = 2; step <= steps; step++) {
        if (step % 2 === 0) await page.locator('.map-zoom').click();
        else {
            await page.locator('.map-zoom').focus();
            await page.keyboard.press('Enter');
        }
        await page.waitForTimeout(400);
        const now = await page.evaluate(look);
        await picture(page, `${at.replace(/[ ,]+/g, '-')}-step${step}`);
        need(
            now.button?.lit === step && now.map.width > last.map.width * 1.4,
            `MAP-43: ${at}: tap ${step - 1} went from ${last.map.width} to ${now.map.width} px wide, "${now.button?.says}"`,
        );
        need(
            now.following && offMiddle(now) < NEAR_PX,
            `MAP-43: ${at}: step ${step} is not on the player`,
        );
        last = now;
    }
    await page.locator('.map-zoom').click();
    const again = await page.evaluate(look);
    need(
        isWhole(again),
        `MAP-43: ${at}: after the closest step a tap did not show the whole floor`,
    );
}

async function checkWide(page, at, need) {
    const opened = await page.evaluate(look);
    const roomPx = (opened.map.width / WIDE.mapConfig.viewBox[0]) * ORDINARY;
    need(roomPx >= ROOM_READS_AT_PX, `MAP-633: ${at}: a room opens ${roomPx.toFixed(0)} px wide`);
    const off = offMiddle(opened);
    need(off < NEAR_PX, `MAP-633: ${at}: the player opens ${off.toFixed(0)} px off the middle`);
    need(opened.following, `MAP-633: ${at}: it opens close without Follow`);
    checkButton(opened, at, need);
    need(stepsOf(opened) >= 3, `MAP-43: ${at}: a wide floor has ${stepsOf(opened)} steps`);
    await checkCycle(page, at, need);
}

const longSide = ({ map }) => Math.max(map.width, map.height);

/** The page turned on its side and back: a floor nobody has touched opens again at each shape, and one
 * the player brought closer is drawn no larger than that page's floor goes (MAP-633, MAP-634). */
async function checkTurned(page, viewport, at, need) {
    const roomPx = seen => (seen.map.width / WIDE.mapConfig.viewBox[0]) * ORDINARY;
    const turnTo = async ({ width, height }) => {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(600);
        return page.evaluate(look);
    };
    const onItsSide = { width: viewport.height, height: viewport.width };
    const first = await page.evaluate(look);
    const turned = await turnTo(onItsSide);
    need(
        roomPx(turned) >= ROOM_READS_AT_PX && offMiddle(turned) < NEAR_PX && turned.following,
        `MAP-633: ${at}: turned, a room is ${roomPx(turned).toFixed(0)} px wide, the player ${offMiddle(turned).toFixed(0)} px off the middle`,
    );
    const back = await turnTo(viewport);
    need(
        Math.abs(back.map.width - first.map.width) < 2,
        `MAP-633: ${at}: turned and back, the map went from ${first.map.width} to ${back.map.width} px wide`,
    );
    await page.locator('.map-zoom').click();
    await page.waitForTimeout(400);
    const close = await turnTo(onItsSide);
    await page.getByRole('button', { name: /back to the whole map/ }).click();
    const whole = longSide(await page.evaluate(look));
    need(
        longSide(close) <= Math.max(MAX_DRAWN_PX, whole * SIX_TIMES) + 1,
        `MAP-634: ${at}: turned at the closest step, the map is drawn ${longSide(close).toFixed(0)} px long`,
    );
}

async function checkSmall(page, at, need) {
    const seen = await page.evaluate(look);
    need(isWhole(seen), `MAP-633: ${at}: a floor of three large rooms did not open whole`);
    need(!seen.following, `MAP-633: ${at}: it opened as if followed`);
    /* a floor its closest step would hardly change has no button (MAP-43) */
    if (seen.button) checkButton(seen, at, need);
}

const picture = (page, name) =>
    PICTURES && page.screenshot({ path: path.join(PICTURES, `mapzoom-${name}.png`) });

/* in a remote demo the laptop's WebKit takes one client, the demo's own (REMOTE-12) */
const engines = [
    ['Chromium', () => chromium.launch()],
    ...(process.env[WEBKIT_PATH_ENV] ? [] : [['WebKit', () => launchWebkit(webkit)]]),
];

async function main() {
    const failures = [];
    const need = (ok, msg) => ok || failures.push(msg);
    const built = await openingPage();
    for (const [engine, launch] of engines) {
        const browser = await launch();
        try {
            for (const { name, ...viewport } of SIZES) {
                const at = `${engine}, ${name}`;
                const file = `${engine}-${name.replaceAll(' ', '-')}`;
                const wide = { floor: WIDE, at: WIDE.middleOf(WIDE_ROOM), viewport };
                const page = await openFloor(browser, built, wide);
                await picture(page, `${file}-wide`);
                await checkWide(page, at, need);
                await page.close();
                if (TURNED.includes(name)) {
                    const turning = await openFloor(browser, built, wide);
                    await checkTurned(turning, viewport, at, need);
                    await turning.close();
                }
                const routed = await openFloor(browser, built, { ...wide, banner: BANNER });
                await picture(routed, `${file}-banner`);
                need(
                    await routed.getByText(BANNER).isVisible(),
                    `MAP-43: ${at}: no route banner to keep the zoom button clear of`,
                );
                checkButton(await routed.evaluate(look), `${at}, with a banner`, need);
                await routed.close();
                const small = { floor: SMALL, at: SMALL.middleOf(SMALL_ROOM), viewport };
                const tab = await openFloor(browser, built, small);
                await picture(tab, `${file}-small`);
                await checkSmall(tab, `${at}, small floor`, need);
                await tab.close();
            }
        } finally {
            await browser.close();
        }
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-map-opening: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-map-opening: ${engines.map(([e]) => e).join(' and ')}, a wide floor opens on the player's room, a small one whole, and the zoom button goes round its steps at ${SIZES.length} sizes (MAP-43, MAP-633)`,
    );
}

await main();
