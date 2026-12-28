/*
 * The cog's bar in a real browser, in every game's own colours (docs/specs/notices.md, NOTICE-02,
 * 03, 04), at 360, 390 and 820 px: a job is made up on `GET /api/plugins` (the page asks the PC as
 * it does), and the cog's box, gear, bar and number are measured with and without it, open and
 * closed, and with reduced motion. Run for each game by tools/ui-check-demo.mjs (`yarn ui:demo`),
 * which has Doom, Ship of Harkinian (the gold, the darkest) and Wave Race 64 (the palest).
 * `expect(game, ok, message)` records a failure. The judging is pure, so tests/ui-check-busy.test.ts
 * runs it on made-up measurements.
 */
import { contrast } from './css-colour.mjs';
import { openPanel } from './ui-check-nav.mjs';

export const SIZES = [360, 390, 820];
const BOX_PX = 44;
const BAR_HIGH_PX = 3;
const BAR_SIDE_PX = 8;
const BAR_FOOT_PX = 6;
const GEAR_UP_PX = 4;
const MIN_CONTRAST = 3;
const TOLERANCE_PX = 0.6;
const WHITE = 'rgb(255, 255, 255)';
const BRAND_RED = 'rgb(200, 62, 43)';
/* how long a page is given to ask the PC again and move the gear */
const SETTLE_MS = 8000;
const MOVE_MS = 400;

/** The job the page is told of: a map build 41 of 68 through, or (`counted` false) not yet counted. */
export const madeUpJob = counted => ({
    id: 9001,
    gameId: 'busy-check',
    folder: 'busy-check',
    state: 'running',
    total: counted ? 68 : 0,
    done: counted ? 41 : 0,
    built: 0,
    upToDate: 0,
    failed: 0,
    notes: [],
    failures: [],
});

/** In the page: what the cog and the bar look like (the cog is the button with the gear in it). */
export function measureCog() {
    const css = (el, p) => window.getComputedStyle(el)[p];
    const cog = document.querySelector('.fm-topbar-cog');
    if (!cog) return null;
    const box = el => {
        const r = el.getBoundingClientRect();
        return {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            w: r.width,
            h: r.height,
        };
    };
    const bar = cog.querySelector('.fm-cog-bar');
    const fill = bar?.querySelector(':scope > span');
    const badge = cog.querySelector('.fm-cog-badge');
    const gear = cog.querySelector('svg');
    return {
        cog: box(cog),
        /* the border's width: the bar is placed from inside it */
        border: { left: cog.clientLeft, top: cog.clientTop },
        gear: gear ? box(gear) : null,
        bar: bar ? box(bar) : null,
        fill: fill ? { w: box(fill).w, colour: css(fill, 'backgroundColor') } : null,
        fillImage: fill ? css(fill, 'backgroundImage') : '',
        animation: fill ? css(fill, 'animationName') : '',
        unknown: bar?.classList.contains('is-unknown') ?? false,
        badge: badge ? box(badge) : null,
        gearColour: css(cog, 'color'),
        background: css(cog, 'backgroundColor'),
        borderColour: css(cog, 'borderTopColor'),
        open: cog.classList.contains('active'),
        /* the rest of the header must not move */
        others: ['.fm-topbar-logo', '.fm-panel-tabs', '.fm-topbar'].map(s => {
            const el = document.querySelector(s);
            return el ? box(el) : null;
        }),
    };
}

const near = (a, b, tol = TOLERANCE_PX) => Math.abs(a - b) <= tol;
const crosses = (a, b) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The cog without a job: 44 x 44 and the gear centred (NOTICE-02). */
export function judgeIdle(at, m, expect) {
    /* NOTICE-02 */
    expect(
        near(m.cog.w, BOX_PX) && near(m.cog.h, BOX_PX),
        `${at}: the cog is ${m.cog.w} x ${m.cog.h}, not ${BOX_PX} x ${BOX_PX} (NOTICE-02)`,
    );
    expect(m.bar === null, `${at}: a bar with no job (NOTICE-01)`);
    if (m.gear) {
        const dx = (m.gear.left + m.gear.right) / 2 - (m.cog.left + m.cog.right) / 2;
        const dy = (m.gear.top + m.gear.bottom) / 2 - (m.cog.top + m.cog.bottom) / 2;
        expect(
            Math.abs(dx) <= 1 && Math.abs(dy) <= 1,
            `${at}: the gear is ${dx}, ${dy} off the middle (NOTICE-02)`,
        );
    }
}

/** The cog with the job, against how it was without: the box holds still, the gear is up 4 px, the
 * bar is 3 px high, 8 px in from each side and 6 px from the bottom, nothing covers anything and it
 * all stands out at 3:1 (NOTICE-02, 03). */
export function judgeBusy(at, idle, m, expect) {
    const same = (a, b) => a && b && ['left', 'top', 'w', 'h'].every(k => near(a[k], b[k]));
    /* NOTICE-02 */
    expect(
        same(idle.cog, m.cog),
        `${at}: the cog moved or changed size with a job: ${JSON.stringify(idle.cog)} then ${JSON.stringify(m.cog)} (NOTICE-02)`,
    );
    expect(
        idle.others.every((o, i) => same(o, m.others[i])),
        `${at}: something in the header moved with a job (NOTICE-02)`,
    );
    if (!m.bar || !m.gear || !idle.gear)
        return expect(false, `${at}: no bar or gear to measure (NOTICE-01)`);
    expect(
        near(idle.gear.top - m.gear.top, GEAR_UP_PX),
        `${at}: the gear moved up ${idle.gear.top - m.gear.top} px, not ${GEAR_UP_PX} (NOTICE-02)`,
    );
    /* NOTICE-03: from the inside of the border */
    const inner = { left: m.cog.left + m.border.left, bottom: m.cog.bottom - m.border.top };
    const right = m.cog.right - m.border.left;
    expect(near(m.bar.h, BAR_HIGH_PX), `${at}: the bar is ${m.bar.h} px high (NOTICE-03)`);
    expect(
        near(m.bar.left - inner.left, BAR_SIDE_PX) && near(right - m.bar.right, BAR_SIDE_PX),
        `${at}: the bar is ${m.bar.left - inner.left} and ${right - m.bar.right} px in from the sides, not ${BAR_SIDE_PX} (NOTICE-03)`,
    );
    expect(
        near(inner.bottom - m.bar.bottom, BAR_FOOT_PX),
        `${at}: the bar is ${inner.bottom - m.bar.bottom} px from the bottom, not ${BAR_FOOT_PX} (NOTICE-03)`,
    );
    if (m.badge)
        expect(
            !crosses(m.badge, m.gear) && !crosses(m.badge, m.bar),
            `${at}: the number covers the gear or the bar (NOTICE-03)`,
        );
    const fill = m.fill?.colour ?? m.gearColour;
    for (const [what, colour] of [
        ['the bar', fill],
        ['the gear', m.gearColour],
    ]) {
        const c = contrast(colour, m.background);
        expect(
            c >= MIN_CONTRAST,
            `${at}: ${what} is ${c.toFixed(2)}:1 on the button, under ${MIN_CONTRAST}:1 (NOTICE-03)`,
        );
    }
    if (m.open) {
        expect(
            m.borderColour === BRAND_RED,
            `${at}: open, the border is ${m.borderColour}, not red (NOTICE-03)`,
        );
        expect(
            m.gearColour === WHITE,
            `${at}: open, the gear is ${m.gearColour}, not white (NOTICE-03)`,
        );
    }
}

/** No length known (NOTICE-04): the short piece slides; with reduced motion the bar is still, striped and full. */
export function judgeUnknown(at, m, reduced, expect) {
    expect(
        m.unknown && m.bar !== null,
        `${at}: no bar for a job whose parts are not counted (NOTICE-04)`,
    );
    if (!m.bar || !m.fill) return;
    if (reduced) {
        expect(
            m.animation === 'none',
            `${at}: reduced motion, and the bar still moves (${m.animation}) (NOTICE-04)`,
        );
        expect(
            near(m.fill.w, m.bar.w),
            `${at}: reduced motion, and the bar is ${m.fill.w} of ${m.bar.w} px wide (NOTICE-04)`,
        );
        expect(
            m.fillImage.includes('repeating-linear-gradient'),
            `${at}: reduced motion, and the bar is not striped (NOTICE-04)`,
        );
    } else {
        expect(m.animation !== 'none', `${at}: the bar with no length does not slide (NOTICE-04)`);
    }
}

/**
 * What the page is told of the PC's plugins while the check holds a job there. The function it
 * returns waits for the answers still on their way before it takes the route off: Playwright lets
 * a request go itself when its last route goes, and answering that one again ends the whole demo
 * ("Route is already handled", 2026-12-28).
 */
export async function holdJob(page, job) {
    const answering = new Set();
    let released = false;
    const answer = async route => {
        const real = await route.fetch();
        const body = await real.json();
        return route.fulfill({ response: real, json: { ...body, job: job.current } });
    };
    const handler = async route => {
        if (released || route.request().method() !== 'GET') return route.fallback();
        const one = answer(route);
        answering.add(one);
        try {
            return await one;
        } finally {
            answering.delete(one);
        }
    };
    await page.route('**/api/plugins', handler);
    return async () => {
        released = true;
        await Promise.allSettled([...answering]);
        await page.unroute('**/api/plugins', handler);
    };
}

/* `selector` is the bar as it should be once the page has asked the PC again: the page polls once a
 * second while a job runs, so a job that changes is not on the screen for up to that long */
const settled = async (page, want, selector = '.fm-cog-bar') => {
    await page
        .waitForSelector(selector, {
            state: want ? 'attached' : 'detached',
            timeout: SETTLE_MS,
        })
        .catch(() => {});
    await page.waitForTimeout(MOVE_MS);
};

/** The cog at every size: without a job, with one, open, with parts not counted, with reduced motion. */
export async function checkBusy(page, game, expect) {
    const was = page.viewportSize();
    const job = { current: null };
    const release = await holdJob(page, job);
    try {
        for (const width of SIZES) {
            await page.setViewportSize({ width, height: 780 });
            const at = `[${game}] the cog at ${width}px`;
            job.current = null;
            await settled(page, false);
            const idle = await page.evaluate(measureCog);
            if (!idle) return expect(game, false, `${at}: no cog`);
            judgeIdle(at, idle, (ok, msg) => expect(game, ok, msg));
            job.current = madeUpJob(true);
            await settled(page, true);
            const busy = await page.evaluate(measureCog);
            judgeBusy(`${at}, busy`, idle, busy, (ok, msg) => expect(game, ok, msg));
            await page.locator('.fm-topbar-cog').click();
            await page.waitForTimeout(MOVE_MS);
            judgeBusy(`${at}, busy and open`, idle, await page.evaluate(measureCog), (ok, msg) =>
                expect(game, ok, msg),
            );
            await openPanel(page, 'Map').catch(() => {});
            job.current = madeUpJob(false);
            await settled(page, true, '.fm-cog-bar.is-unknown');
            for (const reduced of [false, true]) {
                await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
                await page.waitForTimeout(MOVE_MS);
                judgeUnknown(
                    `${at}, parts not counted${reduced ? ', reduced motion' : ''}`,
                    await page.evaluate(measureCog),
                    reduced,
                    (ok, msg) => expect(game, ok, msg),
                );
            }
            await page.emulateMedia({ reducedMotion: 'no-preference' });
        }
    } finally {
        await release();
        if (was) await page.setViewportSize(was);
    }
}
