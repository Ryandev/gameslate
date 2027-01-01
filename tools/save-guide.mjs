#!/usr/bin/env node
/*
 * Saves guide pages for fact-checking a pack's guide, through a real Chrome window the
 * maintainer can sign in to (data-licensing.md, "Walkthroughs and guides"). The tool saves the
 * page text; the guide-writer agent then works from it in its own words. Pages go only under a
 * `private/` folder, which every repo git-ignores.
 *
 *   node tools/save-guide.mjs login <url>...
 *       Opens the profile's Chrome on each url; sign in or clear a check, then close the window.
 *   node tools/save-guide.mjs save <outDir> [--links <regex>] [--limit N] <url>...
 *       Saves each url's text to <outDir>/<slug>.txt. With --links, the first url is an index:
 *       the links on it whose address matches <regex> are saved, in page order.
 *
 * The Chrome profile (cookies of a sign-in) lives at MABEL_BROWSER_PROFILE (.env.local).
 * Pages are read a few seconds apart. A check page ("Just a moment…") waits up to 15 minutes
 * for someone to clear it in the window. A page saved before is skipped, so a run resumes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireLocalEnv } from './local-env.mjs';

const PAGE_GAP_MS = { min: 4000, max: 8000 };
const CHALLENGE_WAIT_MS = 15 * 60 * 1000;
const CHALLENGE_POLL_MS = 5000;
const CHALLENGE_TITLE =
    /just a moment|attention required|access denied|verify you are human|are you a robot|captcha/i;

/** A file name for a page: its path's words, lower-case, joined by dashes. */
export function pageSlug(url) {
    const u = new URL(url);
    const words = `${u.pathname} ${u.search}`
        .toLowerCase()
        .replace(/\.(html?|php|aspx?)\b/g, '')
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
    return words.join('-').slice(0, 120) || 'index';
}

/** Whether a response is a bot check rather than the page. */
export function isChallenge(status, title) {
    return status === 403 || status === 429 || status === 503 || CHALLENGE_TITLE.test(title);
}

/** The absolute links of `hrefs` matching `pattern`, first occurrence kept, fragments dropped. */
export function pickLinks(hrefs, pattern, base) {
    const seen = new Set();
    const out = [];
    for (const href of hrefs) {
        let u;
        try {
            u = new URL(href, base);
        } catch {
            continue; /* a javascript: or malformed href is no page to save */
        }
        u.hash = '';
        const s = u.toString();
        if (pattern.test(s) && !seen.has(s)) {
            seen.add(s);
            out.push(s);
        }
    }
    return out;
}

/** Refuses an output folder outside a `private/` folder: sources are never committed. */
export function checkOutDir(dir) {
    const parts = path.resolve(dir).split(path.sep);
    if (!parts.includes('private')) {
        throw new Error(`${dir} is not inside a private/ folder; guide sources stay there`);
    }
}

function parseArgs(argv) {
    const [command, ...rest] = argv;
    const opts = { command, urls: [], links: undefined, limit: Infinity, outDir: undefined };
    for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if (a === '--links') opts.links = new RegExp(rest[++i]);
        else if (a === '--limit') opts.limit = Number(rest[++i]);
        else if (command === 'save' && opts.outDir === undefined) opts.outDir = a;
        else opts.urls.push(a);
    }
    return opts;
}

async function openProfile() {
    const { chromium } = await import('playwright');
    const profile = requireLocalEnv('MABEL_BROWSER_PROFILE', "save-guide's Chrome profile");
    fs.mkdirSync(profile, { recursive: true });
    return chromium.launchPersistentContext(profile, {
        channel: 'chrome',
        headless: false,
        viewport: null,
    });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const gap = () => sleep(PAGE_GAP_MS.min + Math.random() * (PAGE_GAP_MS.max - PAGE_GAP_MS.min));

async function loadPage(page, url) {
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    let status = res?.status() ?? 0;
    const started = Date.now();
    while (isChallenge(status, await page.title())) {
        if (Date.now() - started > CHALLENGE_WAIT_MS) {
            throw new Error(`${url}: still a check page (${status}) after 15 minutes`);
        }
        console.log(`  waiting: ${url} shows a check page; clear it in the Chrome window`);
        await sleep(CHALLENGE_POLL_MS);
        status = 200; /* after a cleared check the page reloads itself; judge by its title */
    }
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {
        /* ad-heavy pages never go idle; the text is there by now */
    });
}

async function pageText(page) {
    return page.evaluate(() => {
        const main = document.querySelector('main, article, #content, .content') ?? document.body;
        return main.innerText;
    });
}

async function save(opts) {
    if (!opts.outDir || opts.urls.length === 0)
        throw new Error('save <outDir> [--links <regex>] <url>...');
    checkOutDir(opts.outDir);
    fs.mkdirSync(opts.outDir, { recursive: true });
    const context = await openProfile();
    const page = context.pages()[0] ?? (await context.newPage());
    try {
        let urls = opts.urls;
        if (opts.links) {
            await loadPage(page, urls[0]);
            const hrefs = await page.$$eval('a[href]', as =>
                as.map(a => a.getAttribute('href') ?? ''),
            );
            urls = pickLinks(hrefs, opts.links, urls[0]);
            console.log(`index ${opts.urls[0]}: ${urls.length} matching links`);
        }
        let saved = 0;
        for (const url of urls.slice(0, opts.limit)) {
            const file = path.join(opts.outDir, `${pageSlug(url)}.txt`);
            if (fs.existsSync(file)) continue;
            await gap();
            await loadPage(page, url);
            const text = await pageText(page);
            fs.writeFileSync(file, `${url}\n\n${text}\n`);
            saved++;
            console.log(`  saved ${path.basename(file)} (${text.length} chars)`);
        }
        console.log(`done: ${saved} saved to ${opts.outDir}`);
    } finally {
        await context.close();
    }
}

async function login(opts) {
    const context = await openProfile();
    const first = context.pages()[0] ?? (await context.newPage());
    for (const [i, url] of opts.urls.entries()) {
        const page = i === 0 ? first : await context.newPage();
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(e => {
            console.log(`  ${url}: ${e.message}`);
        });
    }
    console.log('Chrome is open: sign in or clear any checks, then close the window.');
    await new Promise(resolve => context.on('close', resolve));
    console.log('window closed; the profile keeps the sign-in');
}

function commandFor(command) {
    if (command === 'login') return login;
    return command === 'save' ? save : undefined;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const opts = parseArgs(process.argv.slice(2));
    const run = commandFor(opts.command);
    if (!run) {
        console.error(
            'usage: save-guide.mjs login <url>... | save <outDir> [--links <regex>] [--limit N] <url>...',
        );
        process.exit(2);
    }
    run(opts).catch(e => {
        console.error(e instanceof Error ? e.message : e);
        process.exit(1);
    });
}
