#!/usr/bin/env node
/*
 * Offline check of the drawn pad and its box (docs/specs/pad-ref.md, PADREF-05, PADREF-48) at a
 * phone (390 x 844) and iPad landscape (1180 x 820), in the real built CSS. The demo games name no
 * pad, so the page is made by hand: the real PadPanel (ui-check-pad-phone-entry.mjs) mounted in a
 * page with the built stylesheet. Every label or row is tapped in both sets and the page measured
 * with its box open: no line crosses, taps 44 px, text 14 px (the drawing's, and the box's chips
 * and words), inks 4.5:1, a motion drawn as arrows, a hidden relic a "?" with neither its id nor
 * its name on the page, and nothing runs off the screen. No baseline is touched.
 * Run `yarn build:web` first, then `node tools/ui-check-pad-phone.mjs [--shots=DIR]` (the pictures:
 * i540-pad-phone.png and i540-pad-ipad.png, with a button tapped and its box open).
 * MABEL_PAD_PHONE_CSS appends CSS to the built sheet: the check must fail on breakage.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
    boxProblems,
    boxInView,
    centreCountProblems,
    centreProblems,
    glyphProblems,
    labelProblems,
    lineEndProblems,
    linesProblems,
    measureBox,
    measureCentres,
    measureGlyphs,
    measureLabels,
    measureLineEnds,
    measureLines,
} from './ui-check-pad-box.mjs';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { checkTextOnGold } from './ui-check-theme.mjs';
import { measurePad, measureWholePad, padPageProblems } from './ui-check-pad.mjs';
import { measureOutlines, outlineProblems } from './ui-check-pad-outlines.mjs';
import { bundle } from './ui-check-pad-phone-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/pad/pad.css');
/* the card the pad sits on: the app's dark one, and the pale pages of two games (a lavender one
 * and the stock gold), the text on them measured from the real styles */
const THEMES = [
    { name: 'dark card' },
    { name: 'lavender page', page: ['#b6bbea', '#8f95c9'] },
    { name: 'gold page', page: ['#d8c99a', '#a08a58'] },
    /* the demo's Zelda ports' gold (the gradient's darker end is the hard one) and Perfect Dark's
     * blue page, whose ink is light */
    { name: 'ship gold page', main: true, page: ['#dcc88c', '#947b43'] },
    { name: 'blue page, light ink', page: ['#0060bf', '#000050'], ink: '#fff8e6' },
];
const SIZES = [
    { name: 'phone', width: 390, height: 844, card: 390 - 24 },
    { name: 'ipad', width: 1180, height: 820, card: 760 },
];

/** Start and Select's centres, and that a PlayStation pad gave both. */
async function centreResult(page) {
    const centres = await page.evaluate(measureCentres);
    const ps = (await page.locator('.pad-board .pad-svg [data-button="L3"]').count()) > 0;
    return [...centreCountProblems(ps, centres), ...centreProblems(centres)];
}

/** One set: each label or row tapped in turn, the page measured with its box open. */
async function tapSet(page, where, failures) {
    const taps = page.locator('.pad-label, .pad-row');
    const n = await taps.count();
    if (n === 0) failures.push(`${where}: no label to tap`);
    for (let t = 0; t < n; t++) {
        await taps.nth(t).click();
        /* the page scrolls smoothly: give it a moment before saying the end is off screen (PADREF-74) */
        const seen = await page.waitForFunction(boxInView, undefined, { timeout: 4000 }).then(
            () => true,
            () => false,
        );
        if (!seen) failures.push(`${where} tap ${t + 1}: the box opens past the screen's end`);
        const box = await page.evaluate(measureBox);
        const problems = box
            ? [
                  ...padPageProblems(await measureWholePad(page, 0)),
                  ...boxProblems(box),
                  ...glyphProblems(await page.evaluate(measureGlyphs)),
                  ...linesProblems(await page.evaluate(measureLines)),
                  ...labelProblems(await page.evaluate(measureLabels)),
                  ...(await centreResult(page)),
                  ...lineEndProblems(await page.evaluate(measureLineEnds)),
              ]
            : ['no box'];
        for (const p of problems) failures.push(`${where} tap ${t + 1}: ${p}`);
    }
    return n;
}

/** The foot set's Cross and Circle: a motion drawn as arrows, one relic held back as "?". */
async function checkWords(page, name, failures) {
    await page.locator('.pad-switch-btn').nth(0).click();
    await page.locator('[data-label="Cross"]').click();
    const jump = await page.evaluate(measureBox);
    if (!jump || jump.arrows < 2) failures.push(`${name}: the super jump's arrows are not drawn`);
    await page.locator('[data-label="Circle"]').click();
    const swim = await page.evaluate(measureBox);
    const marks = swim?.chips.filter(c => c.text === '?').length ?? 0;
    if (marks !== 1) failures.push(`${name}: ${marks} "?" chips on swimming, wanted 1`);
    await page.locator('[data-label="Cross"]').click();
}

/** A page of one size and theme with the pad's script in it, nothing mounted yet. */
async function openPage({ browser, size, theme, sheet, script }) {
    const page = await browser.newPage({
        viewport: { width: size.width, height: size.height },
        /* a headless page drops a smooth scroll; the player who asks for none gets none */
        reducedMotion: 'reduce',
    });
    await page.setContent(
        `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style><style>html,body{height:auto;overflow:auto}</style></head><body>` +
            `<div style="width:${size.card}px;margin:0 auto"><section class="ref-acc is-open"><div class="ref-acc-body" id="root"></div></section></div></body></html>`,
    );
    /* a game's pale page: the frame the theme sets on <html> and the colours its pages are cut from */
    if (theme.page)
        await page.evaluate(
            ([top, bottom, ink]) => {
                const root = document.documentElement;
                root.dataset.frame = 'page';
                root.style.setProperty('--page-top', top);
                root.style.setProperty('--page-bottom', bottom);
                if (ink) root.style.setProperty('--page-ink', ink);
            },
            [...theme.page, theme.ink],
        );
    await page.addScriptTag({ content: script });
    return page;
}

/** Every pad, all but one button unused, on a theme's page or a manual's paper (PADREF-98). */
async function checkOutlines(opts, failures) {
    const page = await openPage(opts);
    const pads = await page.evaluate(() => window.PAD_IDS);
    if (pads.length === 0) failures.push('no pad to check the outlines of');
    for (const pad of pads) {
        await page.evaluate(
            ([id, paper]) => {
                const root = document.getElementById('root');
                root.innerHTML = paper
                    ? '<div class="ref-manual"><div class="ref-page"><div></div></div></div>'
                    : '<div></div>';
                window.mountUnused(root.querySelector('div:not(:has(*))'), id);
            },
            [pad, opts.theme.paper === true],
        );
        await page.waitForSelector('.pad-svg');
        for (const p of outlineProblems(await page.evaluate(measureOutlines)))
            failures.push(`${opts.theme.name}, ${pad} pad: ${p}`);
    }
    await page.close();
}

/** Every pad with every button in use: no line crosses another or runs through a button (PADREF-04).
 * The demo's games draw only some of the pads, and only the buttons they use. */
async function checkEveryLine(opts, failures) {
    const page = await openPage(opts);
    for (const pad of await page.evaluate(() => window.PAD_IDS)) {
        await page.evaluate(id => {
            const root = document.getElementById('root');
            root.innerHTML = '<div></div>';
            window.mountAll(root.firstElementChild, id);
        }, pad);
        await page.waitForSelector('.pad-board .pad-line', { state: 'attached' });
        const measured = await page.evaluate(measurePad, 0);
        if (measured.lines.length < 8)
            failures.push(`${pad} pad: ${measured.lines.length} lines measured, wanted 8 or more`);
        for (const p of padPageProblems(measured)) failures.push(`${pad} pad, all in use: ${p}`);
    }
    await page.close();
}

/** The pad at one size: both sets tapped, the words checked, a picture when asked. */
async function checkSize(opts, failures) {
    const { size, theme, shots } = opts;
    const page = await openPage(opts);
    await page.evaluate(() => window.mountPad(document.getElementById('root')));
    await page.waitForSelector('.pad-board');
    const sets = await page.locator('.pad-switch-btn').count();
    if (sets !== 3)
        failures.push(`${size.name} ${theme.name}: ${sets} sets in the switch, wanted 3`);
    let measured = 0;
    for (let s = 0; s < sets; s++) {
        await page.locator('.pad-switch-btn').nth(s).click();
        measured += await tapSet(page, `${size.name} ${theme.name} set ${s + 1}`, failures);
    }
    /* the demo run's own oracle for text on a game's gold page (ui-check-theme.mjs) */
    if (theme.page)
        await checkTextOnGold(page, size.name, `${size.name} ${theme.name}`, (_, ok, message) => {
            if (!ok) failures.push(message);
        });
    await checkWords(page, `${size.name} ${theme.name}`, failures);
    if (shots) {
        fs.mkdirSync(shots, { recursive: true });
        await page.screenshot({
            path: path.join(
                shots,
                `i540-pad-${size.name}${theme.main ? '' : `-${theme.name.replaceAll(' ', '-').replaceAll(',', '')}`}.png`,
            ),
            fullPage: true,
        });
    }
    await page.close();
    return measured;
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS) + (process.env.MABEL_PAD_PHONE_CSS ?? '');
    const shots = process.argv.find(a => a.startsWith('--shots='))?.slice('--shots='.length);
    const script = await bundle();
    const failures = [];
    let measured = 0;
    const browser = await chromium.launch();
    try {
        for (const size of SIZES)
            for (const theme of THEMES)
                measured += await checkSize(
                    { browser, size, theme, sheet, script, shots },
                    failures,
                );
        for (const theme of [...THEMES, { name: "a manual's paper", paper: true }])
            await checkOutlines({ browser, size: SIZES[1], theme, sheet, script }, failures);
        await checkEveryLine(
            { browser, size: SIZES[1], theme: THEMES[0], sheet, script },
            failures,
        );
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-pad-phone: ${failures.length} failures\n  ${[...new Set(failures)].join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-pad-phone: ${measured} taps measured, taps 44 px, text 14 px, inks 4.5:1`,
    );
}

await main();
