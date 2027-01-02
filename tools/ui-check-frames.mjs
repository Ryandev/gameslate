#!/usr/bin/env node
/*
 * The drawn devices round the site's pictures (docs/specs/site.md, SITE-37): each is at its full size
 * before its picture comes, keeps it when the picture lands, and keeps it when the picture never does.
 * The pictures are held back in the browser until every frame has been measured. Part of the demo
 * page check; by itself, over any built copy of the site, in Chromium and WebKit:
 *
 *   node tools/ui-check-frames.mjs [folder, default packages/web/dist-demo]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { launchWebkit } from './demo-webkit.mjs';
import { openWindow } from './ui-check-site-window.mjs';

const SIZES = [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
];
const PICTURE = /\/(shots|pictures|assets)\/[^/?]+\.(png|jpe?g|webp)(\?|$)/;
/* every drawn device, the front page's own television and tablet among them */
const FRAMES = '.dev .f, .scr, .tv, .stage .tab';
const SAME_PX = 0.5;
const WAIT_MS = 15_000;

/* the frames as they stand, by their place in what scrolls them: the page, or a game's window, which stays
 * where it is while the page behind it scrolls */
const measure = page =>
    page.evaluate(
        frames =>
            [...document.querySelectorAll(frames)]
                .filter(f => f.getClientRects().length > 0)
                .map(f => {
                    const box = f.getBoundingClientRect();
                    const dialog = f.closest('dialog');
                    return {
                        of: f.querySelector('img')?.getAttribute('src') ?? f.className,
                        height: box.height,
                        width: box.width,
                        top: box.top + (dialog ? dialog.scrollTop : window.scrollY),
                    };
                }),
        FRAMES,
    );
/* every picture against the hole in its frame, inside the rim. WebKit gives a
 * picture of `height: 100%` its frame's rims too (2026-12-31), and the frame itself measures right */
const spilt = page =>
    page.evaluate(() =>
        [...document.querySelectorAll('.dev .s, .dev:not(.mon) .f, .scr')]
            .filter(f => f.getClientRects().length > 0 && f.querySelector('img'))
            .flatMap(f => {
                const img = f.querySelector('img');
                const [out, pic, css] = [
                    f.getBoundingClientRect(),
                    img.getBoundingClientRect(),
                    window.getComputedStyle(f),
                ];
                const rim = side =>
                    parseFloat(css[`border${side}Width`]) + parseFloat(css[`padding${side}`]);
                const past = {
                    left: out.left + rim('Left') - pic.left,
                    top: out.top + rim('Top') - pic.top,
                    right: pic.right - (out.right - rim('Right')),
                    bottom: pic.bottom - (out.bottom - rim('Bottom')),
                };
                return Object.entries(past)
                    .filter(([, px]) => px > 1)
                    .map(([side, px]) => `${img.getAttribute('src')} ${Math.round(px)}px ${side}`);
            }),
    );
/* each frame that differs, by the sides that do and from what to what */
const moved = (before, after, sides = ['height', 'width', 'top']) =>
    before.flatMap((b, i) => {
        const a = after[i];
        if (!a) return [`${b.of} is gone`];
        const off = sides.filter(k => Math.abs(a[k] - b[k]) > SAME_PX);
        return off.length === 0
            ? []
            : [
                  `${b.of} ${off.map(k => `${k} ${b[k].toFixed(1)} to ${a[k].toFixed(1)}px`).join(', ')}`,
              ];
    });

/* the page with its pictures held; `open` brings up what is measured */
async function heldPage(browser, url, size, open) {
    const page = await browser.newPage({ viewport: size, reducedMotion: 'reduce' });
    const held = [];
    const missing = [];
    page.on('response', r => r.status() >= 400 && missing.push(r.url()));
    let answer = null;
    await page.route(PICTURE, route => (answer ? answer(route) : held.push(route)));
    /* what moved, as the browser itself counts it; only Chromium does */
    await page.addInitScript(() => {
        window.shifts = [];
        if (!window.PerformanceObserver.supportedEntryTypes.includes('layout-shift')) return;
        new window.PerformanceObserver(list =>
            window.shifts.push(...list.getEntries().map(e => e.value)),
        ).observe({ type: 'layout-shift' });
    });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    /* not `document.fonts.ready`: WebKit's waits for the pictures too, which are held */
    await page.waitForFunction(
        () => ['400', '700'].every(w => document.fonts.check(`${w} 20px Jost`)),
        undefined,
        { timeout: WAIT_MS },
    );
    await open(page);
    /* every one is asked for, seen or not; those with no answer yet are what is held */
    await page.evaluate(() => {
        for (const img of document.querySelectorAll('img')) img.loading = 'eager';
    });
    await page.waitForTimeout(300);
    const settle = async how => {
        answer = how;
        await Promise.all(held.splice(0).map(how));
        await page.waitForFunction(
            () => [...document.querySelectorAll('img')].every(i => i.complete),
            undefined,
            { timeout: WAIT_MS },
        );
        await page.waitForTimeout(300);
    };
    return { page, settle, held, missing };
}

/* one page: its frames before the pictures, with them, and with pictures that fail */
async function checkOne(browser, { url, size, open, at }, expect) {
    const landing = await heldPage(browser, url, size, open);
    const before = await measure(landing.page);
    const waiting = landing.held.length;
    expect(before.length > 0 && waiting > 0, `SITE-37: ${at}: no frames, or no picture was held`);
    await landing.page.evaluate(() => (window.shifts.length = 0));
    await landing.settle(route => route.continue());
    const after = await measure(landing.page);
    const shifts = await landing.page.evaluate(() => window.shifts);
    const grew = moved(before, after);
    expect(grew.length === 0, `SITE-37: ${at}: frames change as pictures land: ${grew}`);
    expect(shifts.length === 0, `SITE-37: ${at}: the page shifts by ${shifts}`);
    const over = await spilt(landing.page);
    expect(over.length === 0, `SITE-37: ${at}: pictures past their frame: ${over}`);
    expect(landing.missing.length === 0, `SITE-47: ${at}: not there: ${landing.missing}`);
    await landing.page.close();

    const failing = await heldPage(browser, url, size, open);
    /* against itself for its place, and against the first load for its size: where a page stands may differ
     * from one load to the next with nothing wrong */
    const waited = await measure(failing.page);
    const other = moved(before, waited, ['height', 'width']);
    expect(other.length === 0, `SITE-37: ${at}: frames differ from one load to the next: ${other}`);
    await failing.settle(route => route.abort());
    const lost = moved(waited, await measure(failing.page));
    expect(lost.length === 0, `SITE-37: ${at}: frames change when pictures fail: ${lost}`);
    await failing.page.close();
    return before.length;
}

/** Every page with pictures in frames, on a phone and a desktop. `games`: the game pages to open. */
export async function checkFrames(browser, siteBase, { engine, games }, expect) {
    const still = async () => {};
    /* left open: each measured page is closed whole, and never goes on to another */
    const window = async page =>
        expect(await openWindow(page), "SITE-37: Doom's window does not open");
    const pages = [
        ['the front page', '', still],
        ["Doom's window", '', window],
        ...games.map(g => [g, g, still]),
    ];
    let frames = 0;
    for (const size of SIZES)
        for (const [name, rel, open] of pages) {
            const at = `${engine} at ${size.width}px, ${name}`;
            frames += await checkOne(
                browser,
                { url: new URL(rel, siteBase).href, size, open, at },
                expect,
            );
        }
    return frames;
}

const TYPES = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
};
/* below a folder, as GitHub Pages serves it: at the root an address one folder too high still finds its file */
const BELOW = '/mabel';
/** A built site on a port of its own, at `siteUrl`: below a folder, or at the root with `below` ''. */
export function serveFolder(root, below = BELOW) {
    const server = http.createServer((req, res) => {
        const asked = new URL(req.url ?? '/', 'http://x').pathname;
        const rel = asked.startsWith(`${below}/`) ? asked.slice(below.length) : 'outside the site';
        const file = path.join(root, rel.endsWith('/') ? `${rel}index.html` : rel);
        if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
            res.writeHead(404).end();
            return;
        }
        /* as Pages answers a folder's address without its last stroke */
        if (fs.statSync(file).isDirectory()) {
            res.writeHead(301, { location: `${asked}/` }).end();
            return;
        }
        const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
        res.writeHead(200, { 'content-type': type }).end(fs.readFileSync(file));
    });
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

export const siteUrl = (server, below = BELOW) =>
    `http://127.0.0.1:${server.address().port}${below}/`;

/** Every game page of a built site that has pictures. Beside their folders is a file, `/games` itself (SITE-59). */
export const gamesWithPictures = folder =>
    fs
        .readdirSync(path.join(folder, 'games'), { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => `games/${entry.name}/`)
        .filter(at =>
            /class="gal"/.test(fs.readFileSync(path.join(folder, at, 'index.html'), 'utf8')),
        );

async function main(folder) {
    const failures = [];
    const expect = (ok, said) => {
        if (!ok) failures.push(said);
    };
    const games = gamesWithPictures(folder);
    const server = await serveFolder(folder);
    const base = siteUrl(server);
    try {
        for (const [engine, launch] of [
            ['chromium', () => chromium.launch()],
            ['webkit', () => launchWebkit(webkit)],
        ]) {
            const browser = await launch();
            const frames = await checkFrames(browser, base, { engine, games }, expect);
            await browser.close();
            console.log(`${engine}: ${frames} frames measured, ${games.length} game pages`);
        }
    } finally {
        server.close();
    }
    for (const f of failures) console.error(`FAIL ${f}`);
    console.log(failures.length === 0 ? 'frames: ok' : `frames: ${failures.length} failed`);
    process.exitCode = failures.length === 0 ? 0 : 1;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] === fileURLToPath(import.meta.url))
    await main(path.resolve(process.argv[2] ?? path.join(ROOT, 'packages/web/dist-demo')));
