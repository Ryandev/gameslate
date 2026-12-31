/*
 * What ui-check-missions-taps.mjs (a script of its own) and ui-check-screens.mjs (with the demo's
 * own WebKit) both measure: what a tap on Missions opens, on a phone's trail and an iPad's cards,
 * on the gold pages and on pale ones (docs/specs/missions.md, MISSIONS-42, 53, 54; SPOILERS-59),
 * a whole place's picture on the Next card (missions-whole.mjs), and the Map's route bar that
 * Show on map leads to (MAP-488).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { tapsScript } from './missions-taps-entry.mjs';
import { wholePlaceProblems } from './missions-whole.mjs';
import { howProblems, probeTouch, tapProblems } from './missions-how-problems.mjs';

/* the steps this check's walkthrough draws after the Next one (missions-taps-entry.mjs: k3 to k8) */
const LATER_STEPS = 6;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYOUTS = {
    phone: { width: 390, height: 844 },
    ipad: { width: 1180, height: 820 },
    /* shorter than the big card */
    'phone on its side': { width: 844, height: 390 },
};
/* the default gold pages; pale ones as a game's theme may set (a light ink on dark plates); and a
 * gold whose bottom is as deep as a game's gets, where the page's ink alone reads at 4.4:1 */
const SKINS = {
    gold: '',
    pale: '--page-top:#e2e6f8;--page-bottom:#b1b8dc;--ink:#e8e6ef',
    'deep gold': '--page-top:#dcc88c;--page-bottom:#947b43',
};
const MIN_CONTRAST = 4.5;
/* the space over "Next": what the card leaves under its last line, less a rounding */
const MIN_KICKER_GAP_PX = 14;
/* a door reason as long as a pack gives (seen on Ocarina, 390 px wide) */
const ROUTE = [
    'Wayfind: Fairy Slingshot Chest',
    '88m · ↑ Higher · needs the room cleared of enemies',
];

const NEXT = '.guide-chapter .is-next button';
const DONE = '.guide-chapter .is-done button';
const OPENED = '.guide-chapter .guide-entry-body';

/* runs in the page: the worst contrast of `el`'s ink against what is really drawn behind it, from
 * a picture of its box taken with the words made clear */
async function worstContrast({ shot, ink }) {
    const img = new window.Image();
    img.src = `data:image/png;base64,${shot}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const draw = canvas.getContext('2d', { willReadFrequently: true });
    const light = ([r, g, b]) => {
        const [x, y, z] = [r, g, b].map(v => {
            const c = v / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * x + 0.7152 * y + 0.0722 * z;
    };
    draw.fillStyle = ink;
    draw.fillRect(0, 0, 1, 1);
    const words = light(draw.getImageData(0, 0, 1, 1).data);
    draw.drawImage(img, 0, 0);
    /* less a pixel all round: the box's edges fall between pixels */
    const { data } = draw.getImageData(1, 1, img.width - 2, img.height - 2);
    let worst = Infinity;
    for (let i = 0; i < data.length; i += 4) {
        const behind = light(data.subarray(i, i + 3));
        const [hi, lo] = words > behind ? [words, behind] : [behind, words];
        worst = Math.min(worst, (hi + 0.05) / (lo + 0.05));
    }
    return worst;
}

async function contrastOf(page, selector) {
    const el = page.locator(selector).first();
    if ((await el.count()) === 0) return null;
    /* whole on the screen: a picture of a box cut by the screen's edge ends in a black row */
    await el.evaluate(e => e.scrollIntoView({ block: 'center' }));
    const ink = await el.evaluate(e => window.getComputedStyle(e).color);
    await el.evaluate(e => e.style.setProperty('color', 'transparent', 'important'));
    const shot = (await el.screenshot()).toString('base64');
    await el.evaluate(e => e.style.removeProperty('color'));
    return page.evaluate(worstContrast, { shot, ink });
}

/* MISSIONS-54: a done step opened: every word of it reads against what is behind it */
async function openedProblems(page, layout) {
    await page.evaluate(() => window.mountWalkthrough('left'));
    await page.locator(DONE).first().click();
    const out = [];
    for (const [what, sel] of [
        ['directions', '.guide-step-text'],
        ['"Needs"', '.guide-needs-lbl'],
        ['"On the map in"', '.guide-where'],
    ]) {
        const ratio = await contrastOf(page, `${OPENED} ${sel}`);
        if (ratio === null) out.push(`MISSIONS-54: an opened done step has no ${what}`);
        else if (ratio < MIN_CONTRAST)
            out.push(`MISSIONS-54: an opened step's ${what} read at ${ratio.toFixed(2)}:1`);
    }
    if (layout !== 'phone') return out;
    const [text, name] = await page.evaluate(
        ([body]) =>
            [`${body} .guide-step-text`, '.guide-chapter .is-done .guide-entry-title'].map(
                s => document.querySelector(s).getBoundingClientRect().left,
            ),
        [OPENED],
    );
    if (Math.abs(text - name) > 1)
        out.push(`MISSIONS-54: the words start at ${text}px, not under the name at ${name}px`);
    return out;
}

/* runs in the page: what stands where the next step's picture goes */
function nextPicture(sel) {
    const pic = document.querySelector(sel)?.querySelector('.step-pic');
    if (!pic) return null;
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--accent)';
    const accent = window.getComputedStyle(probe).color;
    probe.remove();
    const heroSrc = [...document.querySelectorAll('.guide-next .step-pic img')].map(i => i.src);
    const imgs = [...pic.querySelectorAll('img')];
    return {
        unseen: pic.classList.contains('is-unseen'),
        ring: window.getComputedStyle(pic).borderTopColor === accent,
        srcs: imgs.map(i => i.src).join(),
        hero: heroSrc.join(),
        drawn:
            imgs.length > 0 &&
            imgs.every(i => i.naturalWidth > 0 && i.getBoundingClientRect().height > 0),
    };
}

/* SPOILERS-59: before Hint a "?" in the accent ring, after it the big card's own picture */
async function hintProblems(page, layout) {
    await page.evaluate(() => window.mountWalkthrough('found'));
    const before = await page.evaluate(nextPicture, NEXT);
    const out = [];
    if (!before?.unseen) out.push('SPOILERS-59: before Hint the next step has no "?"');
    if (layout === 'phone' && !before?.ring)
        out.push('SPOILERS-59: the "?" stop of the next step has not the accent ring');
    await page.locator('.guide-hint').click();
    /* lazy pictures load once they are near the screen */
    await page.locator(NEXT).scrollIntoViewIfNeeded();
    await page
        .waitForFunction(
            sel =>
                [...document.querySelectorAll(`${sel} .step-pic img`)].every(
                    i => i.complete && i.naturalWidth > 0,
                ),
            NEXT,
            { timeout: 20_000 },
        )
        .catch(() => undefined); /* one that never loads is reported just below */
    const after = await page.evaluate(nextPicture, NEXT);
    if (!after || after.unseen || !after.drawn)
        out.push('SPOILERS-59: after Hint the next step is still without its picture');
    else if (after.srcs !== after.hero)
        out.push('SPOILERS-59: after Hint the next step draws another picture than the big card');
    if (layout === 'phone' && !after?.ring)
        out.push('MISSIONS-46: the next stop has not the accent ring');
    return out;
}

/* runs in the page: what the middle level's Next card shows of how to do the step */
function howMeasure() {
    const count = sel => document.querySelectorAll(sel).length;
    return {
        directions: count('.guide-next .guide-step-text'),
        showHow: [...document.querySelectorAll('.guide-next button')].filter(
            b => b.textContent.trim() === 'Show how',
        ).length,
        unseen: count('.step-pic.is-unseen'),
    };
}

/* SPOILERS-77 to 79: "Where to go next" keeps the directions behind a real tap on Show how */
async function showHowProblems(page) {
    await page.evaluate(() => window.mountWalkthrough('left'));
    const closed = await page.evaluate(howMeasure);
    const out = [];
    const button = page.locator('.guide-next button', { hasText: 'Show how' });
    if (closed.showHow === 1) {
        /* THEME-05: probed with elementFromPoint, for the touch area is the ::after's 44 px */
        out.push(...tapProblems(await button.evaluate(probeTouch)));
        await button.click();
    }
    const opened = await page.evaluate(howMeasure);
    out.push(...howProblems({ closed, opened, laterSteps: LATER_STEPS }));
    const ratio = await contrastOf(page, '.guide-next .guide-step-text');
    if (ratio !== null && ratio < MIN_CONTRAST)
        out.push(`SPOILERS-77: the directions after Show how read at ${ratio.toFixed(2)}:1`);
    return out;
}

/* runs in the page */
function goneToNext(opened) {
    const card = document.querySelector('.guide-next');
    const r = card.getBoundingClientRect();
    return {
        top: r.top,
        opened: document.querySelectorAll(opened).length,
        focused: document.activeElement === card,
        outlined: window.getComputedStyle(card).outlineStyle === 'solid',
    };
}

/* MISSIONS-53: by a tap and by the keys, the next step's own card brings the big one into view */
async function tapNextProblems(page) {
    const out = [];
    for (const how of ['tap', 'Enter']) {
        await page.evaluate(() => window.mountWalkthrough('left'));
        /* scrolled so the big card has left the screen's top */
        await page.evaluate(sel => {
            const box = document.getElementById('scroller');
            box.firstElementChild.style.paddingBottom = '100vh';
            box.scrollTop += document.querySelector(sel).getBoundingClientRect().top - 40;
        }, NEXT);
        const away = await page.evaluate(goneToNext, OPENED);
        if (away.top > -50) out.push('MISSIONS-53: the big card was in view, nothing was tested');
        if (how === 'tap') await page.locator(NEXT).click();
        else {
            await page.locator(NEXT).focus();
            await page.keyboard.press('Enter');
        }
        await page
            .waitForFunction(
                () => document.querySelector('.guide-next').getBoundingClientRect().top >= 0,
                undefined,
                { timeout: 20_000 },
            )
            .catch(() => undefined); /* one that never comes is reported just below */
        const m = await page.evaluate(goneToNext, OPENED);
        if (m.top < 0) out.push(`MISSIONS-53: ${how} left the big card off the screen`);
        if (m.opened > 0) out.push(`MISSIONS-53: ${how} opened the same directions again`);
        if (!m.focused || !m.outlined)
            out.push(`MISSIONS-53: after ${how} the big card is not focused and outlined`);
    }
    return out;
}

/* MISSIONS-42: with the longest words "Next" keeps its space over it */
async function kickerProblems(page) {
    await page.evaluate(() => window.mountWalkthrough('left'));
    const gap = await page.evaluate(
        () =>
            document.querySelector('.guide-next-kicker').getBoundingClientRect().top -
            document.querySelector('.guide-next').getBoundingClientRect().top,
    );
    return gap < MIN_KICKER_GAP_PX
        ? [`MISSIONS-42: "Next" is ${gap.toFixed(1)}px from the card's top border`]
        : [];
}

/* MAP-488: the route bar inside the Map, its close button too; one line where it fits */
async function routeProblems(page, layout) {
    await page.evaluate(([label, readout]) => window.mountRoute(label, readout), ROUTE);
    const m = await page.evaluate(() => {
        const [bar, close] = ['.trail-tag', '.trail-tag .plain-icon-btn'].map(s =>
            document.querySelector(s).getBoundingClientRect(),
        );
        return { left: bar.left, right: bar.right, height: bar.height, close: close.right };
    });
    const { width } = LAYOUTS[layout];
    const out = [];
    if (m.left < 0 || m.right > width || m.close > width)
        out.push(
            `MAP-488: the route bar ends at ${m.right}px, its close at ${m.close}, of ${width}`,
        );
    if (layout === 'ipad' && m.height > 48)
        out.push(`MAP-488: the route bar is ${m.height}px high where one line fits`);
    return out;
}

/** What is wrong in `browser` (launched here, or the demo's own), a line each. */
export async function tapFailures(browser, engine) {
    const sheet = builtStylesheet(
        path.join(ROOT, 'packages/web/dist/assets'),
        path.join(ROOT, 'packages/web/src/widgets/step-pictures.css'),
    );
    const script = await tapsScript();
    const failures = [];
    for (const [layout, viewport] of Object.entries(LAYOUTS))
        for (const [skin, vars] of Object.entries(SKINS)) {
            const page = await browser.newPage({ viewport });
            try {
                await page.setContent(
                    `<!doctype html><html data-frame="page" style="${vars}"><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                );
                await page.addScriptTag({ content: script });
                const found = [
                    ...(await openedProblems(page, layout)),
                    ...(await hintProblems(page, layout)),
                    ...(await showHowProblems(page)),
                    ...(await tapNextProblems(page)),
                    ...(await kickerProblems(page)),
                    ...(await routeProblems(page, layout)),
                    ...(await wholePlaceProblems(page, layout !== 'phone')),
                ];
                failures.push(...found.map(f => `${engine}, ${layout}, ${skin}: ${f}`));
            } finally {
                await page.close();
            }
        }
    return failures;
}
