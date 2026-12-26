#!/usr/bin/env node
/*
 * Ref as a game manual, looked at in a real browser (docs/specs/ref-manual.md, REFMAN-20 to 22, 24, 28 to 31):
 * the bar sticks, its entries are touch targets, the paper's text is readable and the bars around
 * it stay dark, at a phone's width and an iPad's. The demo's packs have no manual (they come from
 * released plugins), so this draws the real Ref panel and top bar from the built stylesheets over
 * a made-up pack (tools/manual-harness/). Offline; no baselines are read or written.
 *
 *   node tools/ui-check-manual.mjs                  runs the checks
 *   node tools/ui-check-manual.mjs --shots <dir>    also saves a picture of each size
 *   node tools/ui-check-manual.mjs --break          appends breakage to the built CSS: must fail
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { chromium } from 'playwright';
import { contrast, luminance } from './css-colour.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HARNESS = path.join(ROOT, 'tools/manual-harness');
const SIZES = { phone: { width: 390, height: 844 }, ipad: { width: 820, height: 1180 } };
/* every control answers a touch this big (THEME-05) */
const TOUCH_PX = 44;
const TEXT_CONTRAST = 4.5;

/** What `--break` appends to the built CSS: each rule undoes one thing the checks hold. */
const BREAKAGE = `
.ref-bar { position: static !important; }
.ref-bar-entry { min-height: 30px !important; }
.ref-page { background: #6a6a6a !important; }
.ref-bar-strip { overflow-x: visible !important; }
`;

async function buildHarness(outDir, broken) {
    await build({
        root: HARNESS,
        configFile: false,
        logLevel: 'error',
        publicDir: path.join(ROOT, 'packages/web/public'),
        esbuild: { jsx: 'automatic' },
        build: { outDir, emptyOutDir: true },
        server: { fs: { allow: [ROOT] } },
    });
    if (!broken) return;
    const assets = path.join(outDir, 'assets');
    const css = fs.readdirSync(assets).find(f => f.endsWith('.css'));
    fs.appendFileSync(path.join(assets, css), BREAKAGE);
}

function serve(dir) {
    const types = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.woff2': 'font/woff2',
    };
    const server = http.createServer((req, res) => {
        const file = path.join(
            dir,
            new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'),
        );
        if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, {
            'content-type': types[path.extname(file)] ?? 'application/octet-stream',
        });
        res.end(fs.readFileSync(file));
    });
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** What the browser reports of the page's bar, paper and the bars around them. */
const measure = () => {
    const box = el => {
        const r = el.getBoundingClientRect();
        return { top: r.top, left: r.left, right: r.right, width: r.width, height: r.height };
    };
    const style = (el, prop) => window.getComputedStyle(el)[prop];
    const body = document.querySelector('.ref-manual .p-body');
    const bar = document.querySelector('.ref-bar');
    const page = document.querySelector('.ref-page');
    const scrolled = (() => {
        body.scrollTop = 0;
        const before = box(bar).top;
        body.scrollTop = 260;
        return { before, after: box(bar).top, moved: body.scrollTop };
    })();
    body.scrollTop = 0;
    return {
        scrolled,
        entries: [...document.querySelectorAll('.ref-bar-entry')].map(box),
        pages: document.querySelectorAll('.ref-page').length,
        folds: document.querySelectorAll('.ref-acc').length,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        paperBg: style(page, 'backgroundColor'),
        texts: ['.ref-page-heading', '.ref-note p', '.ref-note-title', '.ref-lede'].flatMap(sel => {
            const el = page.querySelector(sel);
            return el ? [{ sel, colour: style(el, 'color') }] : [];
        }),
        barBg: style(bar, 'backgroundColor'),
        topBarBg: style(document.querySelector('.fm-topbar'), 'backgroundColor'),
        bodyBg: style(document.body, 'backgroundColor'),
        heading: style(page.querySelector('.ref-page-heading'), 'fontFamily'),
        logo: Boolean(document.querySelector('.ref-logo .ref-moon')),
    };
};

/** The sliding bar alone, long enough to overflow a phone, the current entry far along it. */
const measureSlide = () => {
    const strip = document.querySelector('.ref-bar-strip');
    const cur = strip.querySelector('[aria-current="page"]').getBoundingClientRect();
    const s = strip.getBoundingClientRect();
    return {
        slides: strip.scrollWidth > strip.clientWidth,
        overflow: window.getComputedStyle(strip).overflowX,
        inView: cur.left >= s.left - 1 && cur.right <= s.right + 1,
        scrollLeft: strip.scrollLeft,
    };
};

/** REFMAN-20 and 21: one page, the bar fixed while it scrolls, touch targets. `ok(cond, why)`. */
function barChecks(m, ok) {
    ok(m.pages === 1 && m.folds === 0, `REFMAN-20: ${m.pages} pages, ${m.folds} fold-outs`);
    ok(
        m.scrolled.moved > 0,
        'REFMAN-20: the page is too short to scroll, so the bar was not tried',
    );
    ok(
        Math.abs(m.scrolled.after - m.scrolled.before) < 1,
        `REFMAN-20: the bar moved from ${m.scrolled.before} to ${m.scrolled.after} px as the page scrolled`,
    );
    const sizes = m.entries.map(e => `${Math.round(e.width)}x${Math.round(e.height)}`);
    ok(
        m.entries.length > 0 && m.entries.every(e => e.height >= TOUCH_PX && e.width >= TOUCH_PX),
        `REFMAN-20: a bar entry is under ${TOUCH_PX} px (${sizes})`,
    );
    ok(m.logo, 'REFMAN-21: no moon under the logo');
    ok(m.overflowX <= 0, `the page is ${m.overflowX} px wider than the screen`);
}

/** REFMAN-22: pale pages with 4.5:1 text and a heading face; the bars around them stay dark. */
function paperChecks(m, ok) {
    ok(luminance(m.paperBg) > 0.6, `REFMAN-22: the page is not pale (${m.paperBg})`);
    for (const t of m.texts) {
        const ratio = contrast(t.colour, m.paperBg);
        ok(ratio >= TEXT_CONTRAST, `REFMAN-22: ${t.sel} is ${ratio.toFixed(2)}:1 on the paper`);
    }
    for (const [what, bg] of [
        ['sub bar', m.barBg],
        ['top bar', m.topBarBg],
        ['app', m.bodyBg],
    ])
        ok(luminance(bg) < 0.1, `REFMAN-22: the ${what} is not dark (${bg})`);
    ok(/Newsreader/.test(m.heading), `REFMAN-22: the heading face is ${m.heading}`);
}

/** REFMAN-20: on a phone the bar slides sideways with the current entry in view. */
async function slideChecks(page, base, ok) {
    await page.goto(`${base}/?bar=many`);
    await page.waitForSelector('.ref-bar');
    await page.waitForTimeout(800); /* the bar glides to the current entry */
    const slide = await page.evaluate(measureSlide);
    ok(
        slide.slides && slide.overflow !== 'visible',
        `REFMAN-20: the bar does not slide (overflow-x ${slide.overflow})`,
    );
    ok(slide.inView && slide.scrollLeft > 0, 'REFMAN-20: the current entry is not in view');
}

const WAIT = {
    people: '.person-card',
    controls: '.pad-figure',
    onScreen: '.screen-mark',
    items: '.actor-tile',
    weapons: '.actor-tile',
    moves: '.move-card',
    bestiary: '.actor-tile',
    obstacles: '.obstacle-card',
};

/** The checks that are one kind's own: its cards, what is held back, what it never names. */
const KIND_CHECKS = {
    obstacles({ m, save, where }, ok) {
        ok(m.obstacles === 4, `REFMAN-34: ${where} has ${m.obstacles} cards, not 4`);
        ok(
            m.obstaclesHeld === (save === 'new' ? 1 : 0),
            `REFMAN-34: ${where} has ${m.obstaclesHeld} held-back cards`,
        );
        ok(
            m.open === (save === 'new' ? 0 : 3),
            `REFMAN-11: ${where} says "Open to you" on ${m.open} cards`,
        );
        ok(
            save === 'new' || (m.text.includes('Brass Key') && !m.text.includes('?')),
            `REFMAN-34: ${where} does not name an owned item`,
        );
        ok(
            save === 'full' || !m.text.includes('The Vault'),
            `REFMAN-34: ${where} names the held-back obstacle`,
        );
    },
    bestiary({ m, save, where }, ok) {
        ok(m.tiles === 3, `REFMAN-33: ${where} has ${m.tiles} tiles, not 3`);
        ok(
            m.tilesHeld === (save === 'new' ? 2 : 0),
            `REFMAN-33: ${where} has ${m.tilesHeld} held-back tiles`,
        );
        ok(
            save === 'full' || !/Ghoul|Skeleton/.test(m.text),
            `REFMAN-33: ${where} names a held-back enemy`,
        );
    },
    people({ m, save, where }, ok) {
        ok(m.cards === 2, `REFMAN-28: ${where} has ${m.cards} cards, not 2`);
        ok(
            m.held === (save === 'new' ? 1 : 0),
            `REFMAN-28: ${where} has ${m.held} held-back cards`,
        );
        ok(m.heldHasImage === 0, `REFMAN-28: ${where}: a held-back card has a picture`);
        ok(
            save === 'full' || !m.text.includes('pale duke'),
            `REFMAN-28: ${where} names the held-back person`,
        );
    },
    controls({ m, save, where, width }, ok) {
        ok(m.ctl === 2, `REFMAN-29: ${where} has ${m.ctl} text cards under the pad, not 2`);
        ok(
            m.ctlHeld === (save === 'new' ? 1 : 0),
            `REFMAN-29: ${where} has ${m.ctlHeld} held-back text cards`,
        );
        ok(
            save === 'full' || !m.text.includes('Poison'),
            `REFMAN-29: ${where} names the held-back text`,
        );
        /* REFMAN-36: the iPad's page is wide enough for the labelled pad (696 px), a phone's draws it narrow */
        ok(
            m.lines > 0 === width >= 700,
            `REFMAN-36: ${where}: ${m.lines} label lines on a ${m.pageWidth} px page`,
        );
    },
    onScreen({ m, where }, ok) {
        ok(
            m.marks.length === 4 && m.marks.every(Boolean),
            `REFMAN-30: ${where}: ${m.marks.length} marks, not all on the picture`,
        );
        ok(
            Math.abs(m.pictureShape - 1024 / 960) < 0.02,
            `REFMAN-30: ${where}: the picture is ${m.pictureShape.toFixed(2)} wide to tall, not its own 1.07`,
        );
        ok(m.unnumbered === 1, `REFMAN-30: ${where}: ${m.unnumbered} unnumbered callouts, not 1`);
    },
    items({ m, save, where }, ok) {
        ok(m.tiles === 2, `REFMAN-31: ${where} has ${m.tiles} tiles, not 2`);
        ok(
            m.tilesHeld === (save === 'new' ? 1 : 0),
            `REFMAN-31: ${where} has ${m.tilesHeld} held-back tiles`,
        );
        ok(
            save === 'full' || !m.text.includes('The Crown'),
            `REFMAN-31: ${where} names the held-back relic`,
        );
    },
    weapons({ m, where }, ok) {
        ok(m.tiles === 63, `REFMAN-31: ${where} has ${m.tiles} tiles, not 63`);
        ok(m.pageHeight < 3400, `REFMAN-31: ${where}: 63 weapons are ${m.pageHeight} px tall`);
    },
    moves({ m, save, where }, ok) {
        ok(m.moves === 2, `REFMAN-32: ${where} has ${m.moves} cards, not 2`);
        ok(
            m.movesHeld === (save === 'new' ? 1 : 0),
            `REFMAN-32: ${where} has ${m.movesHeld} held-back cards`,
        );
        ok(
            m.arrows === 2 - m.movesHeld,
            `REFMAN-32: ${where}: ${m.arrows} arrows, a held-back card must have none`,
        );
        ok(
            save === 'full' || !m.text.includes('Gale'),
            `REFMAN-32: ${where} names the held-back spell`,
        );
    },
};

const kindChecks = (c, ok) => KIND_CHECKS[c.kind]?.(c, ok);

/** REFMAN-24, REFMAN-28, REFMAN-29: the people and controls pages, a new save and a nearly
 * finished one, fit the screen and keep the paper's text readable. */
async function pageChecks(page, ctx, ok) {
    const { base, name, shots } = ctx;
    for (const save of ['new', 'full']) {
        for (const [entry, kind] of [
            ['Characters', 'people'],
            ['Controls', 'controls'],
            ['On screen', 'onScreen'],
            ['Relics', 'items'],
            ['Weapons', 'weapons'],
            ['Spells', 'moves'],
            ['Enemies', 'bestiary'],
            ['Castle', 'obstacles'],
        ]) {
            await page.goto(`${base}/?save=${save}`);
            await page.waitForSelector('.ref-page');
            await page.getByRole('button', { name: entry }).click();
            await page.waitForSelector(WAIT[kind]);
            await page.evaluate(() => document.fonts.ready);
            const m = await page.evaluate(() => {
                const pageEl = document.querySelector('.ref-page');
                const fig = pageEl.querySelector('.pad-figure')?.getBoundingClientRect();
                const box = pageEl.getBoundingClientRect();
                return {
                    overflowX: document.documentElement.scrollWidth - window.innerWidth,
                    figureFits: fig ? fig.left >= box.left - 1 && fig.right <= box.right + 1 : true,
                    cards: pageEl.querySelectorAll('.person-card').length,
                    marks: [...pageEl.querySelectorAll('.screen-mark')].map(m => {
                        const r = m.getBoundingClientRect();
                        const f = pageEl.querySelector('.screen-picture').getBoundingClientRect();
                        return r.left >= f.left - 1 && r.right <= f.right + 1 && r.top >= f.top - 1;
                    }),
                    pictureShape: (() => {
                        const r = pageEl.querySelector('.screen-picture')?.getBoundingClientRect();
                        return r ? r.width / r.height : 0;
                    })(),
                    unnumbered: pageEl.querySelectorAll('.screen-callout.is-unplaced').length,
                    moves: pageEl.querySelectorAll('.move-card').length,
                    movesHeld: pageEl.querySelectorAll('.move-card.is-held').length,
                    obstacles: pageEl.querySelectorAll('.obstacle-card').length,
                    obstaclesHeld: pageEl.querySelectorAll('.obstacle-card.is-held').length,
                    open: pageEl.querySelectorAll('.obstacle-card .move-cast').length,
                    ctl: pageEl.querySelectorAll('.ctl-card').length,
                    ctlHeld: pageEl.querySelectorAll('.ctl-card.is-held').length,
                    lines: pageEl.querySelectorAll('.pad-figure [data-line]').length,
                    pageWidth: pageEl.clientWidth,
                    pageHeight: pageEl.scrollHeight,
                    tiles: pageEl.querySelectorAll('.actor-tile').length,
                    tilesHeld: pageEl.querySelectorAll('.actor-tile-blank.is-unseen').length,
                    arrows: pageEl.querySelectorAll('.move-card [aria-label="sequence"]').length,
                    held: pageEl.querySelectorAll('.person-card.is-held').length,
                    heldHasImage: pageEl.querySelectorAll('.person-card.is-held img').length,
                    text: pageEl.textContent,
                };
            });
            const where = `${kind}, ${save} save`;
            ok(m.overflowX <= 0, `REFMAN-24: ${where} is ${m.overflowX} px wider than the screen`);
            ok(m.figureFits, `REFMAN-29: ${where}: the pad is wider than the page`);
            kindChecks({ kind, m, save, where, width: page.viewportSize().width }, ok);
            if (shots)
                await page.screenshot({
                    path: path.join(shots, `i540-${kind}-${name}-${save}-save.png`),
                });
        }
    }
}

/** REFMAN-35: read part-way down the Story, tap Characters: the page is at its top. */
async function scrollCheck(page, base, ok) {
    await page.goto(`${base}/?save=full`);
    await page.waitForSelector('.ref-page');
    const scrolled = await page.evaluate(() => {
        let moved = false;
        for (let el = document.querySelector('.ref-bar'); el; el = el.parentElement) {
            if (
                el.scrollHeight > el.clientHeight &&
                /(auto|scroll)/.test(window.getComputedStyle(el).overflowY)
            ) {
                el.scrollTop = 600;
                moved = moved || el.scrollTop > 0;
            }
        }
        window.scrollTo(0, 600);
        return moved || window.scrollY > 0;
    });
    ok(scrolled, 'REFMAN-35: the Story is too short to scroll, so the check proves nothing');
    await page.getByRole('button', { name: 'Weapons' }).click();
    await page.waitForSelector('.actor-tile');
    const at = await page.evaluate(() => {
        let top = window.scrollY;
        for (let el = document.querySelector('.ref-bar'); el; el = el.parentElement)
            top += el.scrollTop;
        return top;
    });
    ok(at === 0, `REFMAN-35: a new page opens ${at} px down`);
}

async function checkSize({ browser, base, shots, failures }, name, size) {
    const page = await browser.newPage({ viewport: size });
    await page.goto(`${base}/?save=full`);
    await page.waitForSelector('.ref-page');
    await page.evaluate(() => document.fonts.ready);
    const m = await page.evaluate(measure);
    const ok = (cond, why) => {
        if (!cond) failures.push(`${name} ${size.width}px: ${why}`);
    };
    barChecks(m, ok);
    paperChecks(m, ok);
    if (shots) {
        await page.screenshot({ path: path.join(shots, `i540-story-${name}.png`) });
        await page.goto(`${base}/?save=new`);
        await page.waitForSelector('.ref-page');
        await page.screenshot({ path: path.join(shots, `i540-story-${name}-new-save.png`) });
    }
    await pageChecks(page, { base, name, shots }, ok);
    await scrollCheck(page, base, ok);
    if (size.width < 500) await slideChecks(page, base, ok);
    await page.close();
}

const args = process.argv.slice(2);
const shots = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-manual-'));
await buildHarness(outDir, args.includes('--break'));
const server = await serve(outDir);
const browser = await chromium.launch();
const failures = [];
try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const [name, size] of Object.entries(SIZES))
        await checkSize({ browser, base, shots, failures }, name, size);
} finally {
    await browser.close();
    server.close();
    fs.rmSync(outDir, { recursive: true, force: true });
}
for (const f of failures) console.error(`FAIL ${f}`);
console.log(
    failures.length === 0 ? 'ui-check-manual: ok' : `ui-check-manual: ${failures.length} failed`,
);
process.exit(failures.length === 0 ? 0 : 1);
