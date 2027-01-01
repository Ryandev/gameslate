#!/usr/bin/env node
/*
 * Offline check of how close the Map opens and of its zoom button (docs/specs/map.md, MAP-43,
 * MAP-44, MAP-633): the real MapPanel over made-up floors in the real built CSS, on an iPad, on phones
 * both ways up and on a TV, in Chromium and WebKit. A wide floor of small rooms opens on the player
 * with a room large enough to read, and one press shows the whole of it; a floor of three large
 * rooms opens whole. The zoom button goes through the same five levels on each and round to the whole
 * again, by tap and by key, and the level tapped is there on the next floor; a page turned on its side opens again; it is a fingertip large and over nothing else in the bars.
 * Run `yarn build:web` first, then `node tools/ui-check-map-opening.mjs [folder for pictures]`.
 */
import path from 'node:path';
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import {
    MID,
    SMALL,
    TALL,
    TOWER,
    WIDE,
    openFloor,
    openingPage,
} from './ui-check-map-opening-entry.mjs';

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
const TALL_ROOM = 24;
const MID_ROOM = 14;
const ORDINARY = 16;
const MID_ORDINARY = 24;
/* maps about as wide as where the zoom button changes its corner */
const NARROW = [500, 535, 545, 560];
/* as packages/web/src/map/zoomPresets.ts has it */
const ROOM_READS_AT_PX = 40;
const MAX_DRAWN_PX = 9000;
const ALWAYS_ALLOWED = 6;
const LEVELS = [1, 2, 3, 5, 8];
/* what Follow zooms to on a floor that opens whole */
const FOLLOWED = 2;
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
        player: box(document.querySelector('.player-pin') ?? document.body),
        button: zoom && {
            ...at,
            says: zoom.getAttribute('aria-label'),
            lit: zoom.querySelectorAll('.is-lit').length,
            takesTap: zoom.contains(hit),
            hidden: window.getComputedStyle(zoom).visibility === 'hidden',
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

const longSide = ({ map }) => Math.max(map.width, map.height);

/** The five levels on this page, by the whole floor's length there (MAP-43, MAP-634). */
const levelsOn = wholePx =>
    LEVELS.map(level => Math.min(level, Math.max(ALWAYS_ALLOWED, MAX_DRAWN_PX / wholePx)));

/** Taps (or Enter, the keyboard's way) from the whole floor round to it again. */
async function checkCycle(page, at, need) {
    await page.getByRole('button', { name: /back to the whole map/ }).click();
    const whole = await page.evaluate(look);
    need(
        isWhole(whole) && !whole.following,
        `MAP-633: ${at}: one press did not show the whole floor`,
    );
    checkButton(whole, `${at}, whole`, need);
    const levels = levelsOn(longSide(whole));
    for (let step = 2; step <= levels.length; step++) {
        if (step % 2 === 0) await page.locator('.map-zoom').click();
        else {
            await page.locator('.map-zoom').focus();
            await page.keyboard.press('Enter');
        }
        await page.waitForTimeout(400);
        const now = await page.evaluate(look);
        await picture(page, `${at.replace(/[ ,]+/g, '-')}-step${step}`);
        need(
            now.button?.lit === step &&
                Math.abs(longSide(now) / longSide(whole) - levels[step - 1]) < 0.02,
            `MAP-43: ${at}: tap ${step - 1} drew the map ${longSide(now) / longSide(whole)} times the whole, not ${levels[step - 1]}, "${now.button?.says}"`,
        );
        need(
            now.following && offMiddle(now) < NEAR_PX,
            `MAP-43: ${at}: step ${step} is not on the player`,
        );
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
    await checkCycle(page, at, need);
}

const roomPxOn = (seen, floor, ordinary) =>
    (seen.map.width / floor.mapConfig.viewBox[0]) * ordinary;
const follow = page => page.locator('.panel-tools .tool-btn', { hasText: 'Follow' }).click();

async function dragMap(page) {
    const { stage } = await page.evaluate(look);
    const [x, y] = middle(stage);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 40, y, { steps: 4 });
    await page.mouse.up();
}

/** A tall floor opens with its rooms large enough to read, too, or as close as it goes. */
async function checkTall(page, at, need) {
    const seen = await page.evaluate(look);
    const px = roomPxOn(seen, TALL, ORDINARY);
    need(
        px >= ROOM_READS_AT_PX || seen.button?.lit === LEVELS.length,
        `MAP-633: ${at}: a tall floor's room opens ${px.toFixed(0)} px wide, "${seen.button?.says}"`,
    );
}

/** Follow pressed by the player goes with them from floor to floor, at each one's own size. */
async function checkStairs(page, at, need) {
    const arrive = async (floor, room) => {
        await page.evaluate(to => window.walkTo(to), TOWER.middleOf(floor, room));
        await page.waitForTimeout(700);
        return page.evaluate(look);
    };
    const followed = (seen, px, what) =>
        need(
            seen.following && px >= ROOM_READS_AT_PX,
            `MAP-633: ${at}: ${what}: a room is ${px.toFixed(0)} px wide, Follow ${seen.following ? 'on' : 'off'}`,
        );
    await dragMap(page);
    need(!(await page.evaluate(look)).following, `MAP-633: ${at}: the drag did not end Follow`);
    await follow(page);
    const up = await arrive(1, MID_ROOM);
    followed(up, roomPxOn(up, MID, MID_ORDINARY), 'dragged, followed and up the stairs');
    await follow(page);
    await follow(page);
    const down = await arrive(0, WIDE_ROOM);
    followed(down, roomPxOn(down, WIDE, ORDINARY), 'Follow off and on, and down again');
    const small = await arrive(2, SMALL_ROOM);
    const says = await page.getByRole('button', { name: /back to the whole map/ }).textContent();
    need(
        small.following && Number.parseFloat(says) === FOLLOWED,
        `MAP-633: ${at}: onto a floor that opens whole, followed: "${says}"`,
    );
    /* and turned, a followed floor opens again */
    await arrive(0, WIDE_ROOM);
    const { width, height } = page.viewportSize();
    await page.setViewportSize({ width: height, height: width });
    await page.waitForTimeout(700);
    const turned = await page.evaluate(look);
    const px = roomPxOn(turned, WIDE, ORDINARY);
    need(
        turned.following && px >= ROOM_READS_AT_PX && offMiddle(turned) < NEAR_PX,
        `MAP-633: ${at}: followed and turned, a room is ${px.toFixed(0)} px wide`,
    );
    /* the level they tap is there on the next floors */
    await page.getByRole('button', { name: /back to the whole map/ }).click();
    for (const _ of [2, 3]) await page.locator('.map-zoom').click();
    for (const [floor, room] of [
        [1, MID_ROOM],
        [2, SMALL_ROOM],
        [0, WIDE_ROOM],
    ]) {
        const { button, following } = await arrive(floor, room);
        need(
            button?.lit === 3 && following,
            `MAP-43: ${at}: the third level tapped, floor ${floor} opened at "${button?.says}", Follow ${following ? 'on' : 'off'}`,
        );
    }
}

/** Zoomed in and out with the wheel before the game says where the player is: it stays whole. */
async function checkWheelFirst(page, at, need) {
    const [x, y] = middle((await page.evaluate(look)).stage);
    await page.mouse.move(x, y);
    for (const by of [-120, 120, 120, 120]) await page.mouse.wheel(0, by);
    await page.waitForTimeout(300);
    need(isWhole(await page.evaluate(look)), `MAP-633: ${at}: the wheel did not come back out`);
    await page.evaluate(to => window.walkTo(to), WIDE.middleOf(WIDE_ROOM));
    await page.waitForTimeout(700);
    const seen = await page.evaluate(look);
    need(
        isWhole(seen) && !seen.following,
        `MAP-633: ${at}: it opened close over the player's zoom`,
    );
}

/** With Map options open the button can be tapped or isn't there, at every width. */
async function checkOptions(browser, built, at, need) {
    /* short enough for the options to reach down to where the button is */
    const viewport = { width: NARROW[0], height: 600 };
    const page = await openFloor(browser, built, {
        floor: WIDE,
        at: WIDE.middleOf(WIDE_ROOM),
        viewport,
    });
    await page.getByRole('button', { name: 'Map panel options' }).click();
    for (const width of NARROW) {
        await page.setViewportSize({ ...viewport, width });
        await page.waitForTimeout(400);
        const { button } = await page.evaluate(look);
        /* hidden in the corner the options cover, there in the other */
        need(
            button && (button.hidden ? width < NARROW.at(-1) : button.takesTap),
            `MAP-43: ${at}, ${width} px wide: Map options lie over the zoom button, or it is gone where they don't`,
        );
    }
    await page.close();
}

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
    while ((await page.evaluate(look)).button.lit < LEVELS.length)
        await page.locator('.map-zoom').click();
    const close = await turnTo(onItsSide);
    await page.getByRole('button', { name: /back to the whole map/ }).click();
    const whole = longSide(await page.evaluate(look));
    need(
        longSide(close) <= Math.max(MAX_DRAWN_PX, whole * ALWAYS_ALLOWED) + 1,
        `MAP-634: ${at}: turned at the last level, the map is drawn ${longSide(close).toFixed(0)} px long`,
    );
}

async function checkSmall(page, at, need) {
    const seen = await page.evaluate(look);
    need(isWhole(seen), `MAP-633: ${at}: a floor of three large rooms did not open whole`);
    need(!seen.following, `MAP-633: ${at}: it opened as if followed`);
    checkButton(seen, at, need);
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
                const deep = { floor: TALL, at: TALL.middleOf(TALL_ROOM), viewport };
                const tall = await openFloor(browser, built, deep);
                await picture(tall, `${file}-tall`);
                await checkTall(tall, at, need);
                await tall.close();
                if (TURNED.includes(name)) {
                    const turning = await openFloor(browser, built, wide);
                    await checkTurned(turning, viewport, at, need);
                    await turning.close();
                    const tower = { floor: TOWER, at: TOWER.middleOf(0, WIDE_ROOM), viewport };
                    const stairs = await openFloor(browser, built, tower);
                    await checkStairs(stairs, at, need);
                    await stairs.close();
                    const unplaced = await openFloor(browser, built, { ...wide, at: null });
                    await checkWheelFirst(unplaced, at, need);
                    await unplaced.close();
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
            await checkOptions(browser, built, engine, need);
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
        `ui-check-map-opening: ${engines.map(([e]) => e).join(' and ')}, a wide floor opens on the player's room, a small one whole, and the zoom button goes round its five levels at ${SIZES.length} sizes (MAP-43, MAP-633)`,
    );
}

await main();
