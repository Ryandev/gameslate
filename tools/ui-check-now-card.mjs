#!/usr/bin/env node
/*
 * Offline check of the card at the top of Settings (docs/specs/settings.md, SETTINGS-167, 896 to
 * 900), in the built CSS with the app's own typeface, in Chromium and WebKit, on three phones and an
 * iPad: the real page under the real strip, in each thing the card can say. It measures that nothing
 * leaves the card or covers its neighbour, that the two buttons stand side by side on an iPad and
 * one under the other on a phone, that each can be read and tapped, and that the strip above is
 * empty. `--out <folder>` keeps a picture of each; `--and-css <rules>` adds rules to the built CSS,
 * to prove that a breakage fails. Run `yarn build:web` first.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';
import { contrast } from './css-colour.mjs';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const FONTS = path.join(ROOT, 'packages/web/dist/fonts');
const SRC_SHELL_CSS = path.join(ROOT, 'packages/web/src/panels/settings-shell.css');
const SITE = 'http://settings.test';
const arg = name => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : undefined;
};
const WINDOWS = [
    { width: 320, height: 568, stacked: true },
    { width: 360, height: 780, stacked: true },
    { width: 412, height: 915, stacked: true },
    { width: 820, height: 1180, stacked: false },
];
const TAP_PX = 44;
const BUTTON_GAP_PX = 8;
const TEXT_CONTRAST = 4.5;
const EDGE_CONTRAST = 3;
const FONT = 'Plus Jakarta Sans';

/* what the card is asked to say, and the words and buttons it must then hold */
const ADD = 'Add a phone or tablet';
const SET_UP = 'How to set up a game';
const UNREAD = 'A game is running, but Mabel isn’t reading it';
const LONG_NAME = 'The Legend of Zelda: The Wind Waker, Supercalifragilisticexpialidocious Edition';
const CASES = [
    { name: 'none', title: 'No game running', buttons: [SET_UP, ADD], devices: true },
    { name: 'playing', title: 'Playing Super Metroid', buttons: [ADD], devices: true },
    { name: 'long-name', title: `Playing ${LONG_NAME}`, buttons: [ADD], devices: true },
    { name: 'silent', title: UNREAD, buttons: [ADD], devices: true },
    { name: 'asking', title: 'Checking for a game…', buttons: [ADD], devices: true },
    { name: 'unlisted', title: 'Can’t tell if a game is running', buttons: [ADD], devices: true },
    {
        name: 'unread',
        title: UNREAD,
        buttons: [SET_UP, ADD],
        devices: true,
    },
    { name: 'unreachable', title: 'Can’t reach your PC', buttons: [ADD], devices: false },
    { name: 'no-plugins', title: 'No game plugins', buttons: ['Open Plugins', ADD], devices: true },
];

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { NoGameBanner } from './packages/web/src/banners/NoGameBanner.tsx';
import { SettingsPage } from './packages/web/src/panels/SettingsPage.tsx';
import { TopBar } from './packages/web/src/panels/ShellChrome.tsx';
import { listProps } from './tools/ui-check-settings-list-fixture.mjs';

const noop = () => undefined;
const base = { ...listProps(true), connectedClients: 3, gameTitle: 'Super Metroid' };
const now = { stream: 'not-streaming', live: true, pageStale: false, unreadNotice: null, readingStopped: false,
    gameSilent: false, consent: null, devices: 3 };
const PROPS = {
    none: { isGameRunning: false, now },
    playing: { isGameRunning: true },
    'long-name': { isGameRunning: true, gameTitle: ${JSON.stringify(LONG_NAME)} },
    silent: { isGameRunning: false, now: { ...now, gameSilent: true } },
    asking: { isGameRunning: false, now, plugins: { ...base.plugins, data: null, error: null } },
    unlisted: { isGameRunning: false, now, plugins: { ...base.plugins, data: null, error: 'HTTP 500' } },
    unread: { isGameRunning: false, now: { ...now, unreadNotice: 'Launch Super Metroid through Mabel to read it: x' } },
    unreachable: { isGameRunning: false, connStatus: 'offline', now: { ...now, live: false, devices: null } },
    'no-plugins': { isGameRunning: false, now, plugins: { ...base.plugins, data: { ...base.plugins.data, plugins: [], hidden: [], refused: [] } } },
};
let root;
window.mountCard = name => {
    root?.unmount();
    localStorage.clear();
    history.replaceState(null, '', '#settings');
    document.body.replaceChildren();
    const host = document.createElement('div');
    host.id = 'root';
    document.body.append(host);
    const props = { ...base, ...PROPS[name] };
    root = createRoot(host);
    flushSync(() => root.render(
        <div className="fm-shell is-tabbed-shell">
            <TopBar enabledPanels={[]} current="settings" tabsDisabled onSelect={noop}
                onOpenSettings={noop} needsCount={0} logo={null} tabIconSrc={() => null}
                titles={{}} guides={[]} onAddGuide={noop} />
            <div className="shell-banners" data-banners>
                <NoGameBanner stream={props.isGameRunning ? 'streaming' : 'not-streaming'}
                    connStatus={props.connStatus} gameUnread={name === 'unread'} pageStale={false}
                    noPlugins={name === 'no-plugins' ? 'add' : null}
                    onOpenPlugins={noop} settings="front" />
            </div>
            <SettingsPage {...props} />
        </div>,
    ));
};
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'now-card.tsx' },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: {
            'process.env.NODE_ENV': '"production"',
            __MABEL_VERSION__: '"check"',
            'import.meta.env.BASE_URL': '"/"',
        },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    return out.outputFiles[0].text;
}

/** In the page: the card, its lines and buttons as drawn, and the strip above it. */
const measure = () => {
    const box = el => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    const behind = el => {
        for (let e = el; e; e = e.parentElement) {
            const c = window.getComputedStyle(e).backgroundColor;
            if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
        }
        return 'rgb(0, 0, 0)';
    };
    /* the words' own box, not their paragraph's */
    const words = el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return box(range);
    };
    const drawn = el => ({
        text: el.textContent.trim(),
        box: box(el),
        words: words(el),
        colour: window.getComputedStyle(el).color,
        edge: window.getComputedStyle(el).borderTopColor,
        on: behind(el),
        around: behind(el.parentElement),
    });
    const head = document.querySelector('.settings-head');
    const strip = document.querySelector('.no-game');
    return {
        head: head && box(head),
        lines: head ? [...head.querySelectorAll('p')].map(drawn) : [],
        buttons: head ? [...head.querySelectorAll('button')].map(drawn) : [],
        strip: strip && { text: strip.textContent, height: strip.getBoundingClientRect().height },
        overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
};

const inside = (a, b) =>
    a.left >= b.left - 0.5 &&
    a.right <= b.right + 0.5 &&
    a.top >= b.top - 0.5 &&
    a.bottom <= b.bottom + 0.5;
const apart = (a, b) =>
    a.right <= b.left + 0.5 ||
    b.right <= a.left + 0.5 ||
    a.bottom <= b.top + 0.5 ||
    b.bottom <= a.top + 0.5;

/** The page's strip and width, and the words the card holds. */
function judgeWords(m, want) {
    const out = [];
    const title = m.lines[0]?.text;
    if (title !== want.title) out.push(`the card says "${title}", not "${want.title}"`);
    const labels = m.buttons.map(b => b.text);
    if (JSON.stringify(labels) !== JSON.stringify(want.buttons))
        out.push(`its buttons are ${JSON.stringify(labels)}`);
    const devices = m.lines.some(l => l.text === '3 devices connected');
    if (devices !== want.devices) out.push(`the devices line is ${devices ? '' : 'not '}there`);
    if (!want.title.startsWith('Playing') && m.strip === null)
        out.push('the strip was not on the page');
    if (m.strip && (m.strip.text !== '' || m.strip.height > 0))
        out.push(`the strip above says "${m.strip.text}" and is ${m.strip.height}px high`);
    if (m.overflow > 0) out.push(`the page is ${m.overflow}px wider than the window`);
    return out;
}

/** Where the card's parts stand, and whether each can be read and tapped. */
function judgeDrawing(m, want, stacked) {
    const out = [];
    const parts = [...m.lines, ...m.buttons];
    parts.forEach((p, i) => {
        if (!inside(p.words, m.head)) out.push(`"${p.text}" leaves the card`);
        const c = contrast(p.colour, p.on);
        if (c < TEXT_CONTRAST) out.push(`"${p.text}" is ${c.toFixed(2)}:1`);
        for (const q of parts.slice(i + 1))
            if (!apart(p.box, q.box)) out.push(`"${p.text}" lies over "${q.text}"`);
    });
    for (const b of m.buttons) {
        const [w, h] = [b.box.right - b.box.left, b.box.bottom - b.box.top];
        if (w < TAP_PX - 0.5 || h < TAP_PX - 0.5) out.push(`"${b.text}" is ${w}x${h}px`);
        if (!inside(b.words, b.box)) out.push(`"${b.text}" leaves its button`);
        const edge = contrast(b.edge, b.around);
        if (edge < EDGE_CONTRAST) out.push(`the edge of "${b.text}" is ${edge.toFixed(2)}:1`);
    }
    const [first, second] = m.buttons;
    if (want.buttons.length === 2 && first && second) {
        const under = second.box.top >= first.box.bottom;
        const gap = under ? second.box.top - first.box.bottom : second.box.left - first.box.right;
        if (gap < BUTTON_GAP_PX) out.push(`the two buttons are ${gap}px apart`);
        if (under !== stacked)
            out.push(`the two buttons are ${under ? 'one under the other' : 'side by side'}`);
    }
    return out;
}

async function openPage(browser, win, { sheet, live }) {
    const page = await browser.newPage({
        viewport: { width: win.width, height: win.height },
        deviceScaleFactor: 2,
    });
    await page.route(`${SITE}/**`, route => {
        const { pathname } = new URL(route.request().url());
        if (pathname.startsWith('/fonts/'))
            return route.fulfill({ path: path.join(FONTS, path.basename(pathname)) });
        if (pathname.startsWith('/api/'))
            return route.fulfill({ json: { updater: false }, status: 200 });
        return route.fulfill({
            contentType: 'text/html',
            body: `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/fonts/fonts.css"><style>${sheet}</style></head><body></body></html>`,
        });
    });
    await page.goto(`${SITE}/`);
    await page.addScriptTag({ content: live });
    return page;
}

/** One case on one page: what is wrong with it. */
async function checkCase(page, want, win, shot) {
    await page.evaluate(name => window.mountCard(name), want.name);
    await page.evaluate(
        font =>
            Promise.all(['400', '600', '700'].map(w => document.fonts.load(`${w} 20px "${font}"`))),
        FONT,
    );
    await page.waitForTimeout(100);
    if (shot) await page.screenshot({ path: shot });
    const loaded = await page.evaluate(
        font => [...document.fonts].some(f => f.family.includes(font) && f.status === 'loaded'),
        FONT,
    );
    const m = await page.evaluate(measure);
    if (m.head === null) return ['no card'];
    return [
        ...(loaded ? [] : [`${FONT} was not loaded, so nothing is measured as drawn`]),
        ...judgeWords(m, want),
        ...judgeDrawing(m, want, win.stacked),
    ];
}

async function main() {
    const made = {
        sheet: builtStylesheet(ASSETS, SRC_SHELL_CSS) + (arg('--and-css') ?? ''),
        live: await script(),
    };
    const out = arg('--out');
    if (out) fs.mkdirSync(out, { recursive: true });
    /* in a remote demo the laptop's WebKit takes one client, the demo's own (REMOTE-12) */
    const engines = [
        ['chromium', () => chromium.launch()],
        ...(process.env[WEBKIT_PATH_ENV] ? [] : [['webkit', () => launchWebkit(webkit)]]),
    ];
    const failures = [];
    let measured = 0;
    for (const [engine, launch] of engines) {
        const browser = await launch();
        try {
            for (const win of WINDOWS) {
                const page = await openPage(browser, win, made);
                for (const want of CASES) {
                    const at = `${engine}-${win.width}-${want.name}`;
                    const shot = out && path.join(out, `card-built-${at}.png`);
                    const wrong = await checkCase(page, want, win, shot);
                    failures.push(...wrong.map(w => `${at}: ${w}`));
                    measured++;
                }
                await page.close();
            }
        } finally {
            await browser.close();
        }
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-now-card (SETTINGS-896 to 900): ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-now-card: ${measured} cards measured in ${engines.map(e => e[0]).join(' and ')}`,
    );
}

await main();
