#!/usr/bin/env node
/*
 * The Map's floor tags on a crowded floor, in a real browser (docs/specs/map.md, MAP-313, MAP-352,
 * MAP-353; the lesson of #603's review): readable, not under a pin, and a tap on one is the tag's;
 * and near the map's top edge, beside and under the floor buttons (MAP-492).
 * The demo's packs have no place like it, so this draws the real Map panel from the built
 * stylesheet over a made-up one (tools/floor-tags-harness/): a door down and a locked stair up with
 * a pin on each, and a row of five holes with pins among them. Phone and iPad. Offline; no
 * baselines are read or written.
 *
 *   node tools/ui-check-floor-tags.mjs                  runs the checks
 *   node tools/ui-check-floor-tags.mjs --shots <dir>    also saves a picture of each size
 *   node tools/ui-check-floor-tags.mjs --break          appends breakage to the built CSS: must fail
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HARNESS = path.join(ROOT, 'tools/floor-tags-harness');
const SIZES = { phone: { width: 390, height: 844 }, ipad: { width: 820, height: 1180 } };

/** What `--break` appends to the built CSS: the pins over the tags, and taps through the labels. */
const BREAKAGE = `
.map-floor-anchor { z-index: 1 !important; }
.map-floor-label { pointer-events: none !important; }
.map-floor-anchor[data-label-side] .map-floor-label { left: 100% !important; right: auto !important; top: 50% !important; }
.map-bar-top > .map-floors-and-place { pointer-events: auto !important; }
`;

/** The page the harness is built from: written here, in a folder of its own that is removed after,
 * so no .html is tracked (tests/tracked-documents.test.ts). */
const PAGE = `<!doctype html>
<html lang="en">
    <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="stylesheet" href="/fonts/fonts.css" />
        <title>Floor tags harness</title>
    </head>
    <body>
        <div id="app"></div>
        <script type="module" src="${path.join(HARNESS, 'main.jsx')}"></script>
    </body>
</html>
`;

async function buildHarness(outDir, broken) {
    /* inside the repo (its ignored .cache): the build refuses a page outside its root */
    fs.mkdirSync(path.join(ROOT, '.cache'), { recursive: true });
    const pageDir = fs.mkdtempSync(path.join(ROOT, '.cache', 'floor-tags-page-'));
    fs.writeFileSync(path.join(pageDir, 'index.html'), PAGE);
    try {
        await buildPage(pageDir, outDir);
    } finally {
        fs.rmSync(pageDir, { recursive: true, force: true });
    }
    if (broken) breakCss(outDir);
}

async function buildPage(pageDir, outDir) {
    await build({
        root: pageDir,
        configFile: false,
        logLevel: 'error',
        publicDir: path.join(ROOT, 'packages/web/public'),
        esbuild: { jsx: 'automatic' },
        build: { outDir, emptyOutDir: true },
        server: { fs: { allow: [ROOT] } },
    });
}

function breakCss(outDir) {
    const assets = path.join(outDir, 'assets');
    fs.appendFileSync(
        path.join(
            assets,
            fs.readdirSync(assets).find(f => f.endsWith('.css')),
        ),
        BREAKAGE,
    );
}

function serve(dir) {
    const types = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.woff2': 'font/woff2',
    };
    const server = http.createServer((req, res) => {
        const rel = new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html');
        const file = path.join(dir, rel);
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

/** Each tag's label box, whether a tap at its middle and four inner points lands on it, and the
 * pin markers it must not cover. Read in the browser. */
const measure = () => {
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
    const tags = [...document.querySelectorAll('.map-floor-label')].map(label => {
        const b = box(label);
        const probes = [
            [0.5, 0.5],
            [0.2, 0.5],
            [0.8, 0.5],
            [0.5, 0.25],
            [0.5, 0.75],
        ].map(([fx, fy]) => {
            const hit = document.elementFromPoint(b.left + b.w * fx, b.top + b.h * fy);
            return Boolean(hit && (label.contains(hit) || hit.closest('.map-cluster')));
        });
        return { text: label.textContent.trim(), box: b, tapped: probes.every(Boolean) };
    });
    const pins = [...document.querySelectorAll('.map-landmark')]
        .filter(p => p.getClientRects().length > 0 && p.firstElementChild)
        .map(p => box(p.firstElementChild));
    return { tags, pins, vw: window.innerWidth, vh: window.innerHeight };
};

const overlaps = (a, b) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function checkSize(ctx, name, size) {
    const page = await ctx.browser.newPage({ viewport: size });
    const ok = (cond, why) => {
        if (!cond) ctx.failures.push(`${name} ${size.width}px: ${why}`);
    };
    await page.goto(ctx.base);
    await page.waitForSelector('.map-floor-label');
    await page.waitForTimeout(600); /* the label pass runs after the walk data lands */
    const m = await page.evaluate(measure);
    const drops = m.tags.filter(t => /^⤓/.test(t.text));
    ok(
        m.tags.length >= 3,
        `MAP-312: ${m.tags.length} tags drawn, expected the door, the stair and the holes`,
    );
    ok(drops.length === 1, `MAP-313: the row of holes is ${drops.length} tags, not one`);
    for (const t of m.tags) {
        ok(t.tapped, `MAP-353: a tap on "${t.text}" does not reach the tag (something is over it)`);
        ok(
            t.box.left >= 0 && t.box.right <= m.vw && t.box.top >= 0 && t.box.bottom <= m.vh,
            `MAP-352: "${t.text}" runs off the screen (${Math.round(t.box.left)}..${Math.round(t.box.right)})`,
        );
        ok(t.box.w <= 140, `MAP-352: "${t.text}" is ${Math.round(t.box.w)} px wide`);
        ok(!m.pins.some(p => overlaps(t.box, p)), `MAP-353: "${t.text}" is covered by a pin`);
    }
    /* MAP-352: a locked stair reads only "To 3F" and a lock, and one tap on it opens the floor */
    const lock = page.locator('.map-floor-label', { has: page.locator('.map-floor-exit-lock') });
    ok((await lock.count()) > 0, 'MAP-352: no locked tag to tap');
    if ((await lock.count()) > 0) {
        const words = await lock
            .first()
            .evaluate(el =>
                [
                    el.textContent,
                    el.parentElement.getAttribute('aria-label'),
                    el.parentElement.getAttribute('title'),
                ].join(' '),
            );
        ok(!/need|key/i.test(words), `MAP-352: a locked tag says why (${words})`);
        const before = await page.locator('.fl-btn.active').innerText();
        const at = await lock.first().boundingBox();
        /* a real tap at its middle: whatever is on top of it takes it */
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
        await page.waitForTimeout(300);
        const after = await page.locator('.fl-btn.active').innerText();
        ok(after !== before, `MAP-352: a tap on the locked tag stayed on ${before}`);
    }
    if (ctx.shots) await page.screenshot({ path: path.join(ctx.shots, `i596-tags-${name}.png`) });
    await page.close();
}

/** #651, MAP-375: each round mark that overlaps the player's arrow or a group's count: the layer
 * order of the two and who takes a tap on the part the mark's own tap square shares with it. Read in
 * the browser. */
const measureLayers = () => {
    const box = el => {
        const r = el.getBoundingClientRect();
        return { l: r.left, t: r.top, r: r.right, b: r.bottom };
    };
    const z = el => Number(window.getComputedStyle(el).zIndex);
    const over = [...document.querySelectorAll('.player-pin, .map-cluster')].filter(
        e => e.getClientRects().length > 0,
    );
    return [...document.querySelectorAll('.map-floor-anchor[data-label-side="mark"]')].flatMap(
        a => {
            const at = a.getBoundingClientRect();
            const [cx, cy] = [at.left + at.width / 2, at.top + at.height / 2];
            const circle = { l: cx - 11, t: cy - 11, r: cx + 11, b: cy + 11 };
            return over.flatMap(o => {
                const ob = box(o);
                const hit =
                    circle.l < ob.r && ob.l < circle.r && circle.t < ob.b && ob.t < circle.b;
                if (!hit) return [];
                /* where the mark's own tap square and the other overlap: whose tap is it? */
                const sq = box(a.querySelector('.map-floor-label'));
                const [l, t] = [Math.max(sq.l, ob.l), Math.max(sq.t, ob.t)];
                const [r, bt] = [Math.min(sq.r, ob.r), Math.min(sq.b, ob.b)];
                const top =
                    l < r && t < bt ? document.elementFromPoint((l + r) / 2, (t + bt) / 2) : null;
                return [
                    {
                        what: o.className.split(' ')[0],
                        markZ: z(a.querySelector('.map-floor-mark')),
                        otherZ: z(o),
                        /* the arrow takes no tap; a count takes its own; a sign's label may too */
                        takesTap:
                            top === null ||
                            Boolean(top.closest('.map-floor-label')) ||
                            (!o.matches('.player-pin') && o.contains(top)),
                        top: top ? String(top.className) : 'nothing',
                    },
                ];
            });
        },
    );
};

/** The floor each sign names, from its accessible name ("Up to 2F"). Read in the browser. */
const floorNamesOf = els =>
    els.map(el => /to (\S+)$/i.exec(el.getAttribute('aria-label') ?? '')?.[1] ?? '');

function reportLayers(layers, ok, where) {
    for (const o of layers) {
        ok(
            o.markZ < o.otherZ,
            `MAP-375: a mark is drawn over the ${o.what} (z ${o.markZ} over ${o.otherZ})`,
        );
        ok(
            o.takesTap,
            `MAP-375: the tap where a mark overlaps the ${o.what} goes to ${o.top}, not to ${o.what === 'player-pin' ? 'the mark' : 'the count'}`,
        );
    }
    console.log(`${where}: ${layers.length} marks overlap the player or a count`);
}

/* boxes read from the browser are off by a fraction of a pixel */
const SUBPIXEL = 0.5;
const hit = (a, b, slack = 0) =>
    a.l + slack < b.r && b.l + slack < a.r && a.t + slack < b.b && b.t + slack < a.b;

/** What stops sign `i`'s tap square: the others' tap areas and dots (a worded sign's dot under this
 * one's takes no tap and is covered already). */
const others = (signs, i) =>
    signs.flatMap((o, j) => {
        if (j === i) return [];
        return o.form !== 'mark' && hit(o.dot, signs[i].dot) ? [o.tap] : [o.tap, o.dot];
    });

/** Whether some 24 px square over the mark's dot is clear of `taken`. */
function hasRoom(mark, taken) {
    const shifts = Array.from({ length: 17 }, (_, k) => k);
    return shifts.some(dx =>
        shifts.some(dy => {
            const [l, t] = [mark.dot.l - dx, mark.dot.t - dy];
            return !taken.some(o => hit({ l, t, r: l + 24, b: t + 24 }, o));
        }),
    );
}

/** MAP-492: on 1F, two ways near the map's top edge, one beside the floor buttons and one under them.
 * On a wide screen, where the map is as tall as the screen: zoomed in one step the first is tapped
 * where it is, and the second once the map is pulled down. */
async function checkTopEdge(ctx) {
    const page = await ctx.browser.newPage({ viewport: { width: 1180, height: 820 } });
    page.setDefaultTimeout(5000);
    const ok = (cond, why) => {
        if (!cond) ctx.failures.push(`ipad 1180px, 1F: MAP-492: ${why}`);
    };
    await page.goto(ctx.base);
    await page.waitForSelector('.map-floor-label');
    const signAt = () =>
        page.locator('.map-floor-anchor').evaluateAll(els => {
            const under = document
                .querySelector('.map-floors [role=tablist]')
                .getBoundingClientRect();
            return els.map(el => {
                const label = el.querySelector('.map-floor-label');
                const r = label.getBoundingClientRect();
                const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
                const top = document.elementFromPoint(x, y);
                return {
                    name: el.getAttribute('aria-label'),
                    covered: x < under.right && y < under.bottom,
                    beside: x >= under.right && y < under.bottom,
                    own: label.contains(top),
                };
            });
        });
    await page.getByRole('tab', { name: '1F' }).click();
    await page.waitForTimeout(600);
    await page.locator('.map-stage').press('+');
    await page.waitForTimeout(600);
    const before = await signAt();
    const beside = before.filter(s => s.beside);
    ok(beside.length > 0, 'no sign beside the floor buttons to check');
    for (const s of beside) ok(s.own, `"${s.name}" beside the floor buttons takes no tap`);
    /* to the map's top left corner */
    await page.mouse.move(600, 420);
    await page.mouse.down();
    await page.mouse.move(1100, 800, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    for (const s of await signAt()) {
        ok(!s.covered, `"${s.name}" is under the floor buttons with the map pulled right down`);
        ok(s.own, `"${s.name}" takes no tap with the map pulled right down`);
    }
    if (ctx.shots) await page.screenshot({ path: path.join(ctx.shots, 'i651-top-edge.png') });
    await page.close();
}

/** #629, MAP-369: on 4F, ten ways close together; a real tap at the middle of each tag opens ITS
 * floor (named by the tag's accessible name), and no two tap areas overlap. */
async function checkCrowd(ctx, name, size) {
    const page = await ctx.browser.newPage({ viewport: size });
    page.setDefaultTimeout(5000);
    const ok = (cond, why) => {
        if (!cond) ctx.failures.push(`${name} ${size.width}px, 4F: ${why}`);
    };
    await page.goto(`${ctx.base}#crowd`);
    await page.waitForSelector('.map-floor-label');
    const goTo4F = async () => {
        await page.getByRole('tab', { name: '4F' }).click();
        await page.waitForTimeout(
            1500,
        ); /* the camera settles, the label pass runs after the walk data lands */
    };
    await goTo4F();
    const names = await page.locator('.map-floor-anchor').evaluateAll(floorNamesOf);
    /* ten ways, of which those to one floor needing the same thing join (MAP-313) */
    ok(names.length >= 7, `MAP-312: ${names.length} tags, expected at least seven`);
    /* each sign's tap area (the label and what its ::after reaches past it; a mark's label is the
     * square), its dot's box, and its form */
    const signs = await page.locator('.map-floor-anchor').evaluateAll(els =>
        els.map(el => {
            const r = el.querySelector('.map-floor-label').getBoundingClientRect();
            const a = el.getBoundingClientRect();
            const [t, rt, bt, l] = (
                el.style.getPropertyValue('--tag-inset') || '-8px -8px -8px -8px'
            )
                .split(' ')
                .map(v => -parseFloat(v));
            const mark = el.dataset.labelForm === 'mark';
            const tap = mark
                ? { l: r.left, t: r.top, r: r.right, b: r.bottom }
                : { l: r.left - l, t: r.top - t, r: r.right + rt, b: r.bottom + bt };
            const cx = a.left + a.width / 2;
            const cy = a.top + a.height / 2;
            return {
                form: el.dataset.labelForm,
                tap,
                dot: { l: cx - 4, t: cy - 4, r: cx + 4, b: cy + 4 },
                icon: el.querySelector('.map-floor-mark svg')?.getClientRects().length > 0,
            };
        }),
    );
    signs.forEach((a, i) =>
        signs.forEach((b, j) => {
            ok(
                !(i < j && hit(a.tap, b.tap, 0.01)),
                `MAP-369: the tap areas of signs ${i} and ${j} overlap`,
            );
        }),
    );
    /* MAP-491: a mark's tap square is 24 px unless the other signs' tap areas and dots leave none free
     * over its dot, in the middle or off it */
    let smallest = Infinity;
    signs.forEach((a, i) => {
        if (a.form !== 'mark') return;
        const side = Math.min(a.tap.r - a.tap.l, a.tap.b - a.tap.t);
        smallest = Math.min(smallest, side);
        ok(
            side >= 24 - SUBPIXEL || !hasRoom(a, others(signs, i)),
            `MAP-491: sign ${i} is a mark with a ${Math.round(side)} px tap square where 24 px are free`,
        );
        ok(a.icon, `MAP-490: sign ${i} is a mark with no picture in it`);
    });
    const count = f => signs.filter(a => a.form === f).length;
    console.log(
        `${name} ${size.width}px, 4F: ${signs.length} signs: ${count('full')} as words, ${count('short')} in the short form, ${count('mark')} as arrows; smallest mark tap square ${smallest === Infinity ? 'none' : Math.round(smallest) + ' px'}`,
    );
    if (ctx.shots) await page.screenshot({ path: path.join(ctx.shots, `i629-${name}.png`) });
    const layers = await page.evaluate(measureLayers);
    reportLayers(layers, ok, `${name} ${size.width}px, 4F`);
    for (let i = 0; i < names.length; i++) {
        /* a mark's middle is its picture's; its tap square may stand off it (MAP-491) */
        const drawn = signs[i].form === 'mark' ? '.map-floor-mark' : '.map-floor-label';
        const at = await page.locator('.map-floor-anchor').nth(i).locator(drawn).boundingBox();
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
        await page.waitForTimeout(300);
        const now = await page.locator('.fl-btn.active').innerText();
        ok(now === names[i], `MAP-369: tag ${i} ("${names[i]}") opened ${now}`);
        await goTo4F();
    }
    await page.close();
}

async function main() {
    const args = process.argv.slice(2);
    const shots = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
    if (shots) fs.mkdirSync(shots, { recursive: true });
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-tags-'));
    await buildHarness(outDir, args.includes('--break'));
    const server = await serve(outDir);
    const browser = await chromium.launch();
    const failures = [];
    try {
        const ctx = {
            browser,
            base: `http://127.0.0.1:${server.address().port}/`,
            shots,
            failures,
        };
        for (const [name, size] of Object.entries(SIZES)) {
            await checkSize(ctx, name, size);
            await checkCrowd(ctx, name, size).catch(e =>
                failures.push(`${name} 4F: the check could not run (${String(e).split('\n')[0]})`),
            );
        }
        await checkTopEdge(ctx).catch(e =>
            failures.push(`ipad 1F: the check could not run (${String(e).split('\n')[0]})`),
        );
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(outDir, { recursive: true, force: true });
    }
    for (const f of failures) console.error(`FAIL ${f}`);
    console.log(
        failures.length === 0
            ? 'ui-check-floor-tags: ok'
            : `ui-check-floor-tags: ${failures.length} failed`,
    );
    process.exit(failures.length === 0 ? 0 : 1);
}

await main();
