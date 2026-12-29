/*
 * The ground is never blank while the Map is pinched, and the sharp picture takes over after
 * (docs/specs/map.md, MAP-564 to MAP-569), in Chromium and WebKit at iPad landscape and at 360 px.
 * A two-finger pinch is sent to the stage by synthetic touches, as ui-check-gestures.mjs does, a
 * frame at a time; after each frame the map's part of the stage is photographed in the page's own memory (no file,
 * no baseline) and its ground read: the biggest share of one flat colour, and whether the
 * stand-in is on the viewport. It fails when the stage turns flat while the picture was not, when
 * the stand-in is missing during the pinch, or when it is still there a while after it. A game
 * whose Map draws no picture of the ground (Outline, mesh) has no stand-in to measure and passes;
 * but a full run in which no game did, in an engine at a size, fails (`mapPinchUnreached`, MAP-570), or the
 * check would pass on nothing. The demo's Woodfall Temple has a generated picture on its last
 * floor for it to find (MAP-571).
 * The judging is pure: tests/ui-check-map-pinch.test.ts runs it on made-up samples.
 */
import { openPanel } from './ui-check-nav.mjs';

export const SIZES = [
    ['iPad', { width: 1180, height: 820 }],
    ['360 px phone', { width: 360, height: 800 }],
];
/* a stage whose biggest single colour holds this share or more is blank (the picture was not).
 * Read with what lies over the map hidden (`hideOverMap`): the real picture is 0.15 to 0.18 of one
 * colour there, a blank ground about 1. With the labels and buttons left on, a blank ground read
 * 0.92 (iPad) and 0.83 (phone) and 0.98 let it pass; 0.5 is well clear of both */
export const FLAT_SHARE = 0.5;
const PINCH_STEPS = 12;
const SETTLE_MS = 3000;
/* how long the Map has to draw its picture and end its own opening zoom before a pinch, and how
 * long what it draws must stay the same to count as settled */
const PICTURE_WAIT_MS = 5000;
const SETTLED_MS = 700;

/* the game whose Map has the demo's picture (MAP-571), and how long it may take: missing it fails
 * the run, so a busy laptop gets room */
const PICTURED_GAME = '2ship2harkinian';
const PICTURED_WAIT_MS = 30_000;

const ENGINES = ['chrome', 'webkit'];
const pinchKey = (engine, size) => `${engine}, ${size}`;
/** The engines and sizes in which a game's Map had a picture of the ground and the pinch zoomed it. */
const reachedAt = new Set();

/** Whether a pinch measured anything: a picture was there, and the frames zoomed it. */
export const pinchReached = (rest, frames) =>
    Boolean(rest?.picture) && frames.some(f => f.zoom > rest.zoom * 1.05);

/** The run's failures when, in a full run (a run over some games is excused), an engine pinched no
 * picture of the ground in any game, at one of the sizes (MAP-570). */
export function mapPinchUnreached(onlyGames, reached = reachedAt) {
    if (onlyGames) return [];
    return ENGINES.flatMap(engine => SIZES.map(([size]) => pinchKey(engine, size)))
        .filter(where => !reached.has(where))
        .map(
            where =>
                `ui-check-map-pinch pinched no picture of the ground in any demo game, ${where} (MAP-570)`,
        );
}

/** In the page: the last floor's button or dropdown entry, where the demo's picture is (MAP-571). */
async function showLastFloor(page) {
    const select = page.locator('.map-floors select.fl-select');
    if (await select.count()) {
        const values = await select.locator('option').evaluateAll(o => o.map(e => e.value));
        if (values.length > 1) await select.selectOption(values[values.length - 1]);
    } else {
        const buttons = page.locator('.map-floors button.fl-btn');
        const n = await buttons.count();
        if (n > 1) await buttons.nth(n - 1).click();
    }
    await page.waitForTimeout(800);
}

/** The verdicts of one pinch's samples, `at` naming where. `rest` is the stage before the pinch,
 * `frames` after each step, `after` the sample a while after the fingers left. */
export function judgePinch(at, { rest, frames, after }, expect) {
    if (!rest.picture) return;
    /* a pinch that did not zoom measured nothing: that is a failure, not a pass */
    expect(
        frames.some(f => f.zoom > rest.zoom * 1.05),
        `${at}: the pinch did not zoom the Map, so nothing was measured (MAP-565)`,
    );
    /* MAP-568: the picture is under the lines, the heights and the trail, never over them */
    expect(
        rest.isolated,
        `${at}: the ground's wrapper is not its own stacking context, so the picture may paint over the lines (MAP-568)`,
    );
    expect(
        !rest.linesBeforePicture,
        `${at}: lines come before the picture in the page, so are under it (MAP-568)`,
    );
    /* MAP-570: a picture flat at rest would excuse every blank frame: it fails, saying so, and
     * the frames are judged on their own */
    expect(
        rest.flat < FLAT_SHARE,
        `${at}: the ground was already flat before the pinch (${(rest.flat * 100).toFixed(0)}% one colour), so a blank frame could not be told from it (MAP-570)`,
    );
    /* MAP-564: painted before the first pinch, and laid out at one size before, during and after */
    expect(rest.standPainted, `${at}: the stand-in was not painted before the pinch (MAP-564)`);
    const sizes = [rest, ...frames, after].map(f => (f.standLayout ?? []).join('x'));
    expect(
        new Set(sizes).size === 1 && sizes[0] !== '',
        `${at}: the stand-in's layout size changed in the pinch (${[...new Set(sizes)].join(', ')}) (MAP-564)`,
    );
    frames.forEach((f, i) =>
        expect(
            f.flat < FLAT_SHARE,
            `${at}: the ground was blank at step ${i + 1} of the pinch (${(f.flat * 100).toFixed(0)}% one colour) (MAP-564)`,
        ),
    );
    /* MAP-565: the stand-in is on from the first frame the zoom changes, through every frame it
     * still does; a frame where the zoom stopped (the camera is at its limit, the fingers still
     * spreading) may have the sharp picture drawn already: the stand-in goes then, as it should */
    const zoomed = frames.filter(
        (f, i) => f.zoom > rest.zoom * 1.05 && f.zoom !== (frames[i - 1] ?? rest).zoom,
    );
    expect(
        zoomed.length === 0 || zoomed.every(f => f.standIn),
        `${at}: the stand-in was missing during the pinch (MAP-565)`,
    );
    expect(
        !after.standIn,
        `${at}: the stand-in was still on ${SETTLE_MS} ms after the pinch (MAP-565)`,
    );
    expect(
        after.sharpDrawn,
        `${at}: the sharp picture was not drawn ${SETTLE_MS} ms after the pinch (MAP-566)`,
    );
    expect(after.flat < FLAT_SHARE, `${at}: the ground was blank after the pinch (MAP-566)`);
}

/** In the page: hides everything that is not the ground or holds it (the labels, buttons, pins and
 * lines over the map), so a sample sees the picture alone. Put back by `showOverMap`. */
export function hideOverMap() {
    const style = document.createElement('style');
    style.id = 'pinch-hide-over-map';
    style.textContent =
        'body :not(.map-ground):not(.map-ground *):not(:has(.map-ground)) { visibility: hidden !important; }';
    document.head.appendChild(style);
    return null;
}
export function showOverMap() {
    document.getElementById('pinch-hide-over-map')?.remove();
    return null;
}

/** The share of the commonest colour in a screenshot's bytes (each channel in steps of 8), read in
 * the page, which counts them: nothing is written to disk, so no baseline is touched. */
export async function flatShare(page, png) {
    const counts = await page.evaluate(async base64 => {
        const img = new window.Image();
        img.src = `data:image/png;base64,${base64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const px = ctx.getImageData(0, 0, c.width, c.height).data;
        const seen = new Map();
        for (let i = 0; i < px.length; i += 4) {
            const key = ((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3);
            seen.set(key, (seen.get(key) ?? 0) + 1);
        }
        return [...seen.values()];
    }, png.toString('base64'));
    const total = counts.reduce((sum, n) => sum + n, 0);
    return total === 0 ? 0 : Math.max(...counts) / total;
}

/* in the page: the viewport's zoom, the stand-in, and whether the real picture is drawn */
function readGround() {
    /* an `<img>` complete, or an SVG's `<image>` complete as a copy of the same address */
    const pictureDrawn = el => {
        const img = el instanceof window.HTMLImageElement ? el : new window.Image();
        if (img !== el) img.src = el.querySelector('image')?.getAttribute('href') ?? '';
        return img.complete && img.naturalWidth > 0;
    };
    const vp = document.querySelector('.map-viewport');
    const stage = document.querySelector('.map-stage');
    if (!vp || !stage) return null;
    const real = vp.querySelector('.map-ground > :not(.map-standin)');
    const stand = vp.querySelector('.map-standin');
    const rect = stage.getBoundingClientRect();
    /* the map's own part of the stage: it opens clear of the buttons, with bare stage round it
     * (MAP-583), which is one colour whatever the ground does */
    const map = vp.getBoundingClientRect();
    const [left, top] = [Math.max(rect.left, map.left), Math.max(rect.top, map.top)];
    const [right, bottom] = [Math.min(rect.right, map.right), Math.min(rect.bottom, map.bottom)];
    return {
        picture: Boolean(real && stand),
        zoom: vp.getBoundingClientRect().width / Math.max(1, rect.width),
        /* seen: on while the zoom is under way, by opacity */
        standIn:
            Boolean(stand) &&
            vp.classList.contains('is-zooming') &&
            Number(window.getComputedStyle(stand).opacity) > 0.5,
        /* painted all the time (MAP-564): laid out, not display none or hidden, at one size */
        standPainted:
            Boolean(stand) &&
            (() => {
                const css = window.getComputedStyle(stand);
                return (
                    css.display !== 'none' &&
                    css.visibility === 'visible' &&
                    Number(css.opacity) > 0
                );
            })(),
        standLayout: stand ? [stand.offsetWidth, stand.offsetHeight] : null,
        sharpDrawn: !real || pictureDrawn(real),
        isolated:
            Boolean(real) && window.getComputedStyle(real.parentElement).isolation === 'isolate',
        linesBeforePicture:
            Boolean(real) &&
            [...vp.querySelectorAll('.map-hybrid-lines, .map-heights-canvas')].some(
                lines => (real.parentElement.compareDocumentPosition(lines) & 2) !== 0,
            ),
        clip: { x: left, y: top, width: right - left, height: bottom - top },
    };
}

/* in the page: the same ground (or none) for a while, its picture drawn and no zoom under way, so
 * what follows is the pinch's doing. A Map drawn from a plan shows a picture until the plan comes */
function mapSettled(settledMs) {
    const vp = document.querySelector('.map-viewport');
    const ground = vp?.querySelector('.map-ground > :not(.map-standin)') ?? null;
    const now = window.performance.now();
    if (window.pinchGround?.ground !== ground) window.pinchGround = { ground, since: now };
    const drawn = !(ground instanceof window.HTMLImageElement) || ground.naturalWidth > 0;
    const zooming = ground !== null && vp.classList.contains('is-zooming');
    return drawn && !zooming && now - window.pinchGround.since > settledMs;
}

/** Runs `work` with what lies over the map hidden, and puts it back however `work` ends. */
export async function withOverMapHidden(page, work) {
    await page.evaluate(hideOverMap);
    try {
        return await work();
    } finally {
        await page.evaluate(showOverMap);
    }
}

export function sample(page) {
    return withOverMapHidden(page, async () => {
        const ground = await page.evaluate(readGround);
        if (!ground) return null;
        const png = await page.screenshot({ clip: ground.clip });
        return { ...ground, flat: await flatShare(page, png) };
    });
}

/** Puts `readGround` in the page, for `pinchStep` to read the ground with no trip in between. */
const installReadGround = page => page.evaluate(`window.pinchReadGround = ${readGround}`);

/** A frame's sample, with the zoom and the stand-in as the page saw them right after the fingers
 * moved. The Map takes a pinch as over 120 ms after its last change (STAND_IN_QUIET_MS), and the
 * trips to a browser on another machine can take longer than that (#905). */
export const asSeenInPage = (frame, seen) =>
    frame && seen ? { ...frame, zoom: seen.zoom, standIn: seen.standIn } : frame;

/* one pinch's fingers: touches at the stage's middle, `d` px from it each way. Answers with the
 * ground as it is once the page has drawn it */
const pinchStep = (page, type, d) =>
    page.evaluate(
        ({ type, d }) => {
            const el = document.querySelector('.map-stage');
            const r = el.getBoundingClientRect();
            const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
            const touch = (id, x) => ({ identifier: id, target: el, clientX: x, clientY: cy });
            const touches = type === 'touchend' ? [] : [touch(1, cx - d), touch(2, cx + d)];
            /* a plain event carrying the fingers: Playwright's WebKit refuses `new Touch` ("Illegal
             * constructor"), and the Map reads only `touches` */
            const event = new window.Event(type, { bubbles: true, cancelable: true });
            Object.defineProperties(event, {
                touches: { value: touches },
                changedTouches: { value: touches },
            });
            el.dispatchEvent(event);
            return new Promise(resolve =>
                window.requestAnimationFrame(() =>
                    window.requestAnimationFrame(() => resolve(window.pinchReadGround())),
                ),
            );
        },
        { type, d },
    );

/** Pinches the Map in at each size and judges what the ground did. */
export async function checkMapPinch({ browser, engine, game, url, ready, expect }) {
    const waitMs = game === PICTURED_GAME ? PICTURED_WAIT_MS : PICTURE_WAIT_MS;
    for (const [size, viewport] of SIZES) {
        const ctx = await browser.newContext({ viewport, hasTouch: true });
        try {
            const page = await ctx.newPage();
            await page.goto(url);
            await ready(page);
            await openPanel(page, 'Map');
            await page.waitForLoadState('networkidle', { timeout: waitMs }).catch(() => undefined);
            const settle = () =>
                page
                    .waitForFunction(mapSettled, SETTLED_MS, { timeout: waitMs })
                    .catch(() => undefined);
            await settle();
            let rest = await sample(page);
            /* MAP-570: a floor with no picture says nothing of the pinch: look at the last one */
            if (rest && !rest.picture) {
                await showLastFloor(page);
                if (game === PICTURED_GAME)
                    await page
                        .waitForSelector('.map-ground > :not(.map-standin)', {
                            state: 'attached',
                            timeout: waitMs,
                        })
                        /* Reported: with no picture this size is never reached (mapPinchUnreached) */
                        .catch(() => undefined);
                await settle();
                rest = await sample(page);
            }
            const drawn = rest?.picture && rest.sharpDrawn;
            console.log(
                `[${game}] the Map's pinch, ${engine}, ${size}: ${drawn ? 'measured' : 'no picture to measure'}`,
            );
            if (!drawn) continue;
            await installReadGround(page);
            await pinchStep(page, 'touchstart', 20);
            const frames = [];
            for (let i = 1; i <= PINCH_STEPS; i++) {
                const seen = await pinchStep(page, 'touchmove', 20 + i * 12);
                frames.push(asSeenInPage(await sample(page), seen));
            }
            await pinchStep(page, 'touchend', 0);
            await page.waitForTimeout(SETTLE_MS);
            const after = await sample(page);
            if (pinchReached(rest, frames.filter(Boolean))) reachedAt.add(pinchKey(engine, size));
            const at = `[${game}] the Map's ground in a pinch, ${engine}, ${size}`;
            judgePinch(
                at,
                { rest, frames: frames.filter(Boolean), after: after ?? rest },
                (ok, msg) => expect(game, ok, msg),
            );
        } finally {
            await ctx.close();
        }
    }
}
