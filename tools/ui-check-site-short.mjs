#!/usr/bin/env node
/*
 * The site at the root of a domain and below a folder (docs/specs/site.md, SITE-58), and its short addresses
 * (SITE-59): each is opened as it is typed, with scripts on and off, and must arrive where it says. Part of
 * the demo page's check; by itself, over any built copy of the site, in Chromium and WebKit:
 *
 *   node tools/ui-check-site-short.mjs [folder, default packages/web/dist-demo]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { launchWebkit } from './demo-webkit.mjs';
import { SHORT } from './site/short.mjs';
import { serveFolder, siteUrl } from './ui-check-frames.mjs';
import { besidePages } from './ui-check-site-pages.mjs';

const WAIT_MS = 10_000;
const PLACES = ['', '/mabelguide'];

/* whether the place is on the screen, looked at until it is: the page may still be coming. Asked from here, for
 * with scripts off nothing on the page can wait */
async function comesToScreen(page, place) {
    const until = Date.now() + WAIT_MS;
    const { height } = page.viewportSize();
    while (Date.now() < until) {
        const box = await page.evaluate(id => {
            const at = document.getElementById(id)?.getBoundingClientRect();
            return at && { top: at.top, bottom: at.bottom };
        }, place);
        if (box && box.top < height && box.bottom > 0) return true;
        await page.waitForTimeout(100);
    }
    return false;
}

async function checkArrival(page, { path: short, goes, scripts, base, at }, expect) {
    const typed = new URL(short.replace(/\/$/, ''), base).href;
    const wanted = new URL(goes, new URL(short, base)).href;
    /* an address on another site is asked for and never reached */
    await page.route(
        url => url.origin !== new URL(base).origin,
        route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>elsewhere' }),
    );
    await page.goto(typed, { waitUntil: 'commit' }).catch(() => {
        /* Recovered: going on by itself can cut the first page short; where it ends is looked at below */
    });
    await page.waitForURL(wanted, { timeout: WAIT_MS, waitUntil: 'commit' }).catch(() => {
        /* Recovered: the line below says where it is */
    });
    expect(page.url() === wanted, `SITE-59: ${at}: /${short} opened ${page.url()}, not ${wanted}`);
    if (new URL(wanted).origin !== new URL(base).origin || page.url() !== wanted) return;
    const popup = page.locator('dialog[open] article.get');
    const wantsPopup = scripts && goes.endsWith('#get');
    if (wantsPopup)
        await popup.waitFor({ timeout: WAIT_MS }).catch(() => {
            /* Recovered: the line below says it didn't open */
        });
    expect(
        await comesToScreen(page, new URL(wanted).hash.slice(1)),
        `SITE-59: ${at}: /${short} leads to a place that isn't on the screen`,
    );
    const open = (await popup.count()) > 0;
    expect(
        open === wantsPopup,
        `SITE-59: ${at}: /${short} has the popup ${open ? 'open' : 'shut'}`,
    );
}

/** Each page at a domain's root and below a folder, with nothing missing, and each short address. */
export async function checkShort(browser, folder, engine, expect) {
    for (const below of PLACES) {
        const server = await serveFolder(folder, below);
        const base = siteUrl(server, below);
        const at = `${engine}, ${below || 'the root'}`;
        try {
            const missing = [];
            /* a page of its own each: one left while it loads asks for the rest from the next one's address */
            for (const rel of ['', 'demo/', ...besidePages(folder)]) {
                const page = await browser.newPage();
                page.on('response', r => r.status() >= 400 && missing.push(r.url()));
                await page.goto(new URL(rel, base).href);
                await page.close();
            }
            expect(missing.length === 0, `SITE-58: ${at}: not there: ${missing.join(', ')}`);
            for (const scripts of [true, false])
                for (const short of SHORT) {
                    const context = await browser.newContext({ javaScriptEnabled: scripts });
                    const how = `${at}, scripts ${scripts ? 'on' : 'off'}`;
                    const page = await context.newPage();
                    await checkArrival(page, { ...short, scripts, base, at: how }, expect);
                    await context.close();
                }
        } finally {
            server.close();
        }
    }
}

async function main(folder) {
    const failures = [];
    for (const [engine, launch] of [
        ['chromium', () => chromium.launch()],
        ['webkit', () => launchWebkit(webkit)],
    ]) {
        const browser = await launch();
        await checkShort(browser, folder, engine, (ok, said) => {
            if (!ok) failures.push(said);
        });
        await browser.close();
    }
    for (const f of failures) console.error(`FAIL ${f}`);
    console.log(failures.length === 0 ? 'short: ok' : `short: ${failures.length} failed`);
    process.exitCode = failures.length === 0 ? 0 : 1;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] === fileURLToPath(import.meta.url))
    await main(path.resolve(process.argv[2] ?? path.join(ROOT, 'packages/web/dist-demo')));
