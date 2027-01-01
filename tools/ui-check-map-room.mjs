/*
 * The whole Map is clear of the buttons, and moves under a drag at that zoom (docs/specs/map.md,
 * MAP-583, MAP-584), in Chromium and WebKit on an iPad and on a phone both ways up, for each demo game
 * with a map (one that opens closer, MAP-633, is taken back to the whole first). What counts as the
 * map is its drawing's box; what counts as a bar is each button and the place name, but for the part
 * of a bar deeper than a quarter of the Map (MAX_BAR_SHARE in packages/web/src/hooks/mapRoom.ts),
 * which the map may lie under until it is dragged clear.
 * The judging is pure: tests/ui-check-map-room.test.ts runs it on made-up boxes.
 */
import { MODE_BUTTON, MODE_BUTTON_MS, pageWithEverything } from './ui-check-map-tools.mjs';
import { zoomByKeys } from './ui-check-map-zoom.mjs';
import { openPanel } from './ui-check-nav.mjs';

const SIDEWAYS = { width: 844, height: 390 };
const SIZES = [
    ['iPad', { width: 1180, height: 820 }],
    ['phone', { width: 390, height: 844 }],
    ['phone on its side', SIDEWAYS],
];
const RESET = '.map-bar-bottom button[aria-label$="back to the whole map"]';
const MAX_BAR_SHARE = 0.25;
/* a box is rounded to a tenth of a pixel by the app */
const SLACK_PX = 1;
const DRAG = { x: 40, y: 30 };

const overlaps = (a, b) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > SLACK_PX &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > SLACK_PX;

/** What is wrong with where the map opened: under a button, or over the stage's edge. */
export function roomProblems({ stage, map, controls }) {
    if (controls.length === 0) return ['no button over the Map was measured'];
    const cap = (stage.bottom - stage.top) * MAX_BAR_SHARE;
    const deepest = { top: stage.top + cap, bottom: stage.bottom - cap };
    const problems = [];
    for (const c of controls) {
        const part = c.atTop
            ? { ...c, bottom: Math.min(c.bottom, deepest.top) }
            : { ...c, top: Math.max(c.top, deepest.bottom) };
        if (overlaps(map, part)) problems.push(`the map opens under "${c.name}"`);
    }
    for (const side of ['left', 'top'])
        if (map[side] < stage[side]) problems.push(`the map opens past the ${side} edge`);
    for (const side of ['right', 'bottom'])
        if (map[side] > stage[side]) problems.push(`the map opens past the ${side} edge`);
    return problems;
}

const boxes = page =>
    page.evaluate(() => {
        const box = el => {
            const { left, top, right, bottom } = el.getBoundingClientRect();
            return { left, top, right, bottom };
        };
        const of = (sel, atTop) =>
            [...document.querySelectorAll(sel)]
                .filter(el => el.getBoundingClientRect().width > 0)
                .filter(el => window.getComputedStyle(el).visibility !== 'hidden')
                .map(el => ({
                    ...box(el),
                    atTop,
                    name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim(),
                }));
        return {
            stage: box(document.querySelector('.map-stage')),
            map: box(document.querySelector('.map-viewport')),
            controls: [
                ...of('.map-bar-top button, .map-bar-top select, .map-place-caption', true),
                ...of('.map-bar-bottom .panel-tools button', false),
                /* held upright, a phone has it over the map's corner (MAP-43) */
                ...(window.innerWidth > 520 ? of('.map-zoom', false) : []),
            ],
        };
    });

/* MAP-633: the demo floors open whole, but for the one whose drawing names a room: 120 of its 1000
 * units wide, which a phone on its side draws under the 40 px that read */
const opensCloser = (game, size) => game === 'ship-of-harkinian' && size === 'phone on its side';

/** One press takes a Map that opened closer back to the whole of it (MAP-633). */
async function showWhole(page) {
    if ((await page.locator(RESET).count()) === 0) return;
    await page.click(RESET);
    await page.waitForTimeout(300);
}

const mapAt = page =>
    page.$eval('.map-viewport', el => [parseFloat(el.style.left), parseFloat(el.style.top)]);

/** A spot on the bare map (`marker` false) or in the middle of a marker, clear of the bars. */
const spotOn = (page, marker) =>
    page.evaluate(wanted => {
        const r = document.querySelector('.map-viewport').getBoundingClientRect();
        if (wanted) {
            for (const el of document.querySelectorAll('.map-landmark')) {
                const b = el.getBoundingClientRect();
                const at = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
                if (document.elementFromPoint(at.x, at.y)?.closest('.map-landmark') === el)
                    return at;
            }
            return null;
        }
        for (let fy = 0.3; fy < 0.8; fy += 0.05)
            for (let fx = 0.2; fx < 0.8; fx += 0.05) {
                const at = { x: r.left + r.width * fx, y: r.top + r.height * fy };
                const hit = document.elementFromPoint(at.x, at.y);
                if (hit?.closest('.map-viewport') && !hit.closest('button')) return at;
            }
        return null;
    }, marker);

async function mouseDrag(page, from) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + DRAG.x, from.y + DRAG.y, { steps: 6 });
    await page.mouse.up();
}

/** One finger, sent to what lies under it, as Safari sends it. */
const touchDrag = (page, from) =>
    page.evaluate(
        ({ from, by }) => {
            const target = document.elementFromPoint(from.x, from.y);
            const fire = (type, share) => {
                const at = { clientX: from.x + by.x * share, clientY: from.y + by.y * share };
                const touch = { identifier: 1, target, ...at };
                const e = new window.Event(type, { bubbles: true, cancelable: true });
                Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [touch] });
                Object.defineProperty(e, 'changedTouches', { value: [touch] });
                target.dispatchEvent(e);
            };
            fire('touchstart', 0);
            for (let i = 1; i <= 6; i++) fire('touchmove', i / 6);
            fire('touchend', 1);
        },
        { from, by: DRAG },
    );

/** One drag from the bare map or a marker, at the opening zoom: the map goes with it, no card opens. */
async function checkDrag(page, { how, drag, marker, at, expect }) {
    /* back to the whole map in the middle, whatever the last drag left */
    await zoomByKeys(page, '+', 2);
    await zoomByKeys(page, '-', 4);
    const from = await spotOn(page, marker);
    const what = `${at}: a ${how} drag from ${marker ? 'a marker' : 'the bare map'}`;
    if (!from) return expect(false, `MAP-583: ${what}: nowhere to start it`);
    const before = await mapAt(page);
    await drag(page, from);
    const after = await mapAt(page);
    const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
    /* MAP-583, MAP-584 */
    expect(
        Math.abs(dx - DRAG.x) < 2 && Math.abs(dy - DRAG.y) < 2,
        `${marker && how === 'finger' ? 'MAP-584' : 'MAP-583'}: ${what} moved the whole map ${dx}, ${dy} px, not ${DRAG.x}, ${DRAG.y}`,
    );
    expect((await page.locator('.spot-popover').count()) === 0, `MAP-583: ${what} opened a card`);
}

const DRAGS = [
    { how: 'mouse', drag: mouseDrag, marker: false },
    { how: 'mouse', drag: mouseDrag, marker: true },
    { how: 'finger', drag: touchDrag, marker: false },
    { how: 'finger', drag: touchDrag, marker: true },
];

/**
 * MAP-583: Reset view coming and going never changes the map's size. On a phone on its side with every
 * tool in the row (Tilt, Render, Follow), the row is what bounds the map. A rule that something never
 * changes the size is measured in a browser, before and after it appears: leaving Reset out of the
 * measuring passed its unit test while Reset pushed the measured buttons 47 px toward the map.
 */
async function checkResetKeepsSize({ browser, engine, game, url, expect }) {
    const at = `MAP-583: ${engine}, phone on its side, Tilt showing`;
    const page = await pageWithEverything(browser, url, game, SIDEWAYS);
    if (!page) return expect(game, false, `${at}: no map layers to give the tools to`);
    try {
        await openPanel(page, 'Map');
        await page.locator('.map-bar-bottom button[title^="Tilt 3D"]').waitFor({ timeout: 15000 });
        await page.locator(MODE_BUTTON).waitFor({ timeout: MODE_BUTTON_MS });
        await page.waitForTimeout(500);
        await showWhole(page);
        const widthNow = () =>
            page.$eval('.map-viewport', el => el.getBoundingClientRect().width.toFixed(1));
        const from = await spotOn(page, false);
        if (!from) return expect(game, false, `${at}: nowhere to start a drag`);
        const before = await widthNow();
        await mouseDrag(page, from);
        await page.locator(RESET).waitFor({ timeout: 5000 });
        await page.waitForTimeout(300);
        const dragged = await widthNow();
        await page.click(RESET);
        await page.locator(RESET).waitFor({ state: 'detached', timeout: 5000 });
        await page.waitForTimeout(300);
        const after = await widthNow();
        /* MAP-583 */
        expect(
            game,
            before === dragged && dragged === after,
            `${at}: the map is ${before} px wide, ${dragged} once dragged (Reset showing) and ${after} after Reset`,
        );
    } catch (e) {
        /* Reported: a tool or Reset that never came is this check's failure, not the run's end */
        expect(game, false, `${at}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
        await page.context().close();
    }
}

export async function checkMapRoom({ browser, engine, game, url, ready, expect }) {
    for (const [size, viewport] of SIZES) {
        const ctx = await browser.newContext({ viewport, hasTouch: true });
        try {
            const page = await ctx.newPage();
            await page.goto(url);
            await ready(page);
            await openPanel(page, 'Map');
            await page.waitForSelector('.map-landmark', { state: 'attached', timeout: 15000 });
            await page.waitForTimeout(500);
            const at = `${engine}, ${size}`;
            /* MAP-633 */
            const closer = (await page.locator(RESET).count()) > 0;
            expect(
                game,
                closer === opensCloser(game, size),
                `MAP-633: ${at}: the floor opened ${closer ? 'closer, not whole' : 'whole, not closer'}`,
            );
            await showWhole(page);
            const problems = roomProblems(await boxes(page));
            /* MAP-583 */
            expect(game, problems.length === 0, `MAP-583: ${at}: ${problems.join('; ')}`);
            for (const d of DRAGS)
                await checkDrag(page, { ...d, at, expect: (ok, msg) => expect(game, ok, msg) });
        } finally {
            await ctx.close();
        }
    }
    await checkResetKeepsSize({ browser, engine, game, url, expect });
}
