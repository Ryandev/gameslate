#!/usr/bin/env node
/*
 * Offline check of the two addresses on the Add page (docs/specs/plugins-separate.md, PLUGINS-104)
 * at a phone (390 px) and an iPad (820 x 1180), in the real built CSS, with Chromium and WebKit. The
 * real Add part is drawn with the PC's answer stood in for: an ordinary plugin, one whose name,
 * games and lists are as long and as odd as they come, and one with addresses of 2,000 characters.
 * With Install scrolled to the foot of the screen, both addresses must be on the screen over it,
 * begin with their hosts, and stay inside the card. Run `yarn build:web` first, then
 * `node tools/ui-check-add-address.mjs` (`--shots <folder>` also saves each look as a picture).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt === -1 ? null : process.argv[shotsAt + 1];

const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 820, height: 1180 },
];
/* the demo's one WebKit client is the demo itself in a remote run (REMOTE-12) */
const ENGINES = [
    ['chromium', () => chromium.launch()],
    ...(process.env[WEBKIT_PATH_ENV] ? [] : [['webkit', () => launchWebkit(webkit)]]),
];

const OLD = 'https://github.com/example/mabel-demo/releases/latest/download/manifest.json';
const NEW = 'https://plugins.example.net/demo/manifest.json';
const HOSTILE = `Demo\n\n\u202e${'A long name '.repeat(60)}\u2066${'W'.repeat(300)}`;
const PLAIN = {
    id: 'demo',
    url: NEW,
    name: 'Demo plugin',
    version: '2.0.0',
    games: [{ id: 'g', title: 'A Game' }],
    permissions: [{ key: 'memory:g', label: "Read A Game's memory while it runs" }],
    files: [{ folder: '~/Games/A Game', files: 'every .z64 file' }],
    sha256: 'a'.repeat(64),
    kind: 'manifest',
    checksum: 'manifest',
    replaces: { version: '1.0.0', preset: false },
    knownAs: null,
    cameFrom: { url: OLD },
};
const LOOKS = {
    ordinary: PLAIN,
    'came with Mabel': { ...PLAIN, cameFrom: 'built-in' },
    'no address': { ...PLAIN, cameFrom: 'unknown' },
    'hostile text': {
        ...PLAIN,
        name: HOSTILE,
        games: Array.from({ length: 30 }, (_, index) => ({ id: `g${index}`, title: HOSTILE })),
        permissions: Array.from({ length: 30 }, (_, index) => ({
            key: `memory:${index}`,
            label: HOSTILE,
        })),
    },
    'long addresses': {
        ...PLAIN,
        url: NEW + '?' + 'n'.repeat(1900),
        cameFrom: { url: OLD + '?' + 'o'.repeat(1900) },
    },
};

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { AddPlugin } from './packages/web/src/panels/PluginInstall.tsx';
window.show = async preview => {
    document.body.replaceChildren();
    const host = document.createElement('div');
    host.className = 'settings-page';
    document.body.append(host);
    const api = { preview: async () => preview, install: async () => {} };
    flushSync(() => createRoot(host).render(
        <section className="settings-section"><AddPlugin api={api} /></section>));
    const input = host.querySelector('input[type="url"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, preview.url.slice(0, 60));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(done => setTimeout(done, 0));
    [...host.querySelectorAll('button')].find(b => b.textContent === 'Add').click();
};
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'add-address.tsx' },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"' },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    return out.outputFiles[0].text;
}

/* runs in the page: Install at the foot of the screen, as a player who scrolled just far enough */
function measure() {
    const card = document.querySelector('.plugin-preview');
    const install = [...card.querySelectorAll('button')].find(
        button => button.textContent === 'Install',
    );
    install.scrollIntoView({ block: 'end' });
    const box = el => {
        const { top, bottom, left, right } = el.getBoundingClientRect();
        return { top, bottom, left, right };
    };
    return {
        vw: document.documentElement.clientWidth,
        vh: window.innerHeight,
        pageWidth: document.documentElement.scrollWidth,
        card: box(card),
        install: box(install),
        title: [...card.querySelectorAll('.plugin-address-title')].map(box),
        addresses: [...card.querySelectorAll('.plugin-address')].map(run => ({
            ...box(run),
            text: run.textContent,
            scrolled: run.scrollTop,
            runsOut: run.scrollWidth > run.clientWidth,
        })),
    };
}

function judge(at, look, seen) {
    const bad = [];
    if (seen.title.length !== 1) bad.push(`${at}: ${seen.title.length} headings, wanted 1`);
    const shown = seen.addresses.map(run => run.text);
    /* a copy with no address recorded is named in words, so only the new address is there */
    const wanted = look.cameFrom.url ? [look.cameFrom.url, look.url] : [look.url];
    if (JSON.stringify(shown) !== JSON.stringify(wanted))
        bad.push(`${at}: the addresses shown aren't the old one, then the new one`);
    for (const part of [...seen.title, ...seen.addresses]) {
        if (part.top < 0 || part.bottom > seen.vh)
            bad.push(`${at}: off the screen with Install on it (${part.top}..${part.bottom})`);
        if (part.bottom > seen.install.top) bad.push(`${at}: not over Install`);
        if (part.left < seen.card.left || part.right > seen.card.right)
            bad.push(`${at}: out of the card (${part.left}..${part.right})`);
        if (part.bottom - part.top < 10) bad.push(`${at}: too flat to read`);
    }
    if (seen.addresses.some(run => run.scrolled !== 0))
        bad.push(`${at}: an address hides its host`);
    if (seen.addresses.some(run => run.runsOut)) bad.push(`${at}: an address runs out of its box`);
    if (seen.pageWidth > seen.vw) bad.push(`${at}: the page is wider than the screen`);
    return bad;
}

/** Draws and measures every look on one page; how many it measured. */
async function looksOn(page, where, failures) {
    let measured = 0;
    for (const [name, look] of Object.entries(LOOKS)) {
        await page.evaluate(preview => window.show(preview), look);
        await page.waitForSelector('.plugin-preview');
        failures.push(...judge(`${where}, ${name}`, look, await page.evaluate(measure)));
        measured++;
        if (SHOTS !== null)
            await page.screenshot({ path: path.join(SHOTS, `${where}-${name}.png`) });
    }
    return measured;
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const live = await script();
    const failures = [];
    let measured = 0;
    for (const [engine, launch] of ENGINES) {
        const browser = await launch();
        try {
            for (const win of WINDOWS) {
                const page = await browser.newPage({
                    viewport: { width: win.width, height: win.height },
                });
                await page.setContent(
                    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${sheet}</style></head><body></body></html>`,
                );
                await page.addScriptTag({ content: live });
                measured += await looksOn(page, `${engine}-${win.name}`, failures);
                await page.close();
            }
        } finally {
            await browser.close();
        }
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-add-address: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-add-address: ${measured} looks measured: both addresses are on the screen over Install, whatever the plugin says of itself (PLUGINS-104)`,
    );
}

await main();
