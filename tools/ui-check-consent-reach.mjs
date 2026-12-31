#!/usr/bin/env node
/*
 * Offline check (docs/specs/settings.md, SETTINGS-174), in the real built CSS and a real browser at
 * a phone (390 x 844) and an iPad (820 x 1180): the first-time read question is reachable at once.
 * The real SettingsPage is opened where a banner's link opens it (the Plugins page, at the plugin
 * the question is about) with eight plugins listed, the question being about the last one, and
 *  - the Allow button is inside the window with no scrolling, at least 44 px high and wide;
 *  - the question is above the plugin's page;
 *  - with Plugins scrolled away, pressing the link again brings Allow back into view;
 *  - the question starts inside the window too (the card the link opens does not scroll it away).
 * Pictures go to --out (default: the system temp folder). No baseline is read or written. Run
 * `yarn build:web` first.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { untilStill } from './ui-check-still.mjs';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const at = process.argv.indexOf('--out');
const OUT = at > 0 ? process.argv[at + 1] : os.tmpdir();
const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 820, height: 1180 },
];
const TAP_PX = 44;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SettingsPage } from './packages/web/src/panels/SettingsPage.tsx';

const noop = () => undefined;
const everything = base => new Proxy(base, { get: (t, k) => (k in t ? t[k] : noop) });
const game = id => ({ id, title: 'Game ' + id, sources: [], unoffered: [], blocked: false, maps: { state: 'none' } });
const plugin = n => ({
    id: 'p' + n, name: 'Plugin ' + n, version: '1.0.0', untested: false, updateNotices: [],
    installed: null, notices: false, author: null, credits: [],
    features: { live: { available: true, on: true }, assets: { available: true, on: true } },
    mayRead: ['Read the memory of game' + n + '.exe (Game ' + n + ', build abcdef12…), when you start it, and Mabel asks'],
    files: { lines: [], grants: [], accepted: true, problem: null },
    games: [game('g' + n)],
});
/* the plugin the link opens has a long page (many games), so that scrolling it away is possible */
const plugins = [1, 2, 3, 4, 5, 6, 7, 8].map(n =>
    n === 8 ? { ...plugin(n), games: Array.from({ length: 100 }, (_, i) => game('g8-' + i)) } : plugin(n),
);
const prompt = {
    promptId: 'q1', kind: 'first', game: { id: 'g8', name: 'Ship of Harkinian' },
    plugin: { id: 'p8', name: 'Plugin 8', version: '1.0.0' },
    program: { name: 'soh.exe', pid: 4123 }, file: '~/Games/ShipOfHarkinian/soh.exe',
    build: { id: 'b1', name: '9.3.3', matchedBy: 'build-id' }, started: 'found-running',
    warnings: [{ kind: 'found-running' }], builds: [], canAnswer: true,
};
let root;
let props;
let seq = 1;
window.mountAsked = () => {
    window.location.hash = '#settings/plugins';
    document.body.replaceChildren();
    const host = document.createElement('div');
    host.style.cssText = 'height:100vh;display:flex;flex-direction:column';
    document.body.append(host);
    props = {
        titleStrip: null, connStatus: 'live', isGameRunning: false, gameId: null, gameTitle: undefined,
        connectedClients: 1, stayAwakeOn: false, onToggleStayAwake: noop,
        llmSettings: { kind: 'anthropic', apiKey: '', baseUrl: '', model: '', tokensPerDay: 0 }, onChangeLlmSettings: noop,
        aiUsage: { day: '', tokens: 0 }, chatOptions: { hintTier: 1, drawMapTrails: false },
        onChangeChatOptions: noop,
        plugins: everything({ data: { plugins, job: null, hidden: [], known: [], refused: [],
            installError: null, foldersError: null, reading: [],
            blocks: { problem: null, games: [], folders: [] } }, error: null }),
        pairing: everything({ view: { asker: 'pc', hasMain: true, devices: [], pending: [] }, error: null, code: null }),
        spoilers: { gameTitle: null, level: 'left', revealed: 0, onLevel: noop, onHideRevealed: noop },
        consent: { type: 'consent:state', problem: null, prompts: [prompt], paused: [], blockedAllowed: [], waiting: [], reading: [] },
        onAnswerConsent: noop,
        pluginFocus: { pluginId: 'p8', seq: 1 },
    };
    root = createRoot(host);
    flushSync(() => root.render(<SettingsPage {...props} />));
};
/* the banner's link pressed again: the same plugin, the next number */
window.pressLink = () => {
    seq += 1;
    props = { ...props, pluginFocus: { pluginId: 'p8', seq } };
    flushSync(() => root.render(<SettingsPage {...props} />));
};
`;

async function script() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'consent-reach.tsx',
        },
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

/** In the page: scrolls whatever scrolls the question away, to its end. */
const scrollAway = () => {
    for (let el = document.querySelector('.consent-dialog'); el; el = el.parentElement)
        if (el.scrollHeight > el.clientHeight + 1) el.scrollTop = el.scrollHeight;
};

/** In the page: where the question and its Allow are. */
const measure = () => {
    const box = el => {
        const r = el.getBoundingClientRect();
        return {
            top: r.top,
            bottom: r.bottom,
            left: r.left,
            right: r.right,
            w: r.width,
            h: r.height,
        };
    };
    const allow = [...document.querySelectorAll('.consent-dialog button')].find(
        b => b.textContent.trim() === 'Allow',
    );
    const dialog = document.querySelector('.consent-dialog');
    /* the plugin's page, which the link opens (SETTINGS-319), where its card used to be */
    const card = document.querySelector('.plugin-page');
    return {
        allow: allow ? box(allow) : null,
        dialogTop: dialog ? box(dialog).top : null,
        cardTop: card ? box(card).top : null,
        width: window.innerWidth,
        height: window.innerHeight,
    };
};

/** Plugins open and scrolled away, then the banner's link pressed again (SETTINGS-174). */
async function scrollAndPress(page) {
    await page.evaluate(scrollAway);
    await page.waitForTimeout(100);
    const away = await page.evaluate(measure);
    await page.evaluate(() => window.pressLink());
    /* the page scrolls smoothly: read where it arrives, which on a long page takes over a second */
    const back = await untilStill(() => page.evaluate(measure));
    return { away, back };
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const live = await script();
    const failures = [];
    const ok = (cond, msg) => cond || failures.push(msg);
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const win of WINDOWS) {
            const page = await browser.newPage({
                viewport: { width: win.width, height: win.height },
            });
            await page.route('http://consent.test/', r =>
                r.fulfill({
                    status: 200,
                    contentType: 'text/html',
                    body: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                }),
            );
            await page.route('http://consent.test/api/**', r =>
                r.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: '{"updater":false}',
                }),
            );
            await page.goto('http://consent.test/');
            await page.addScriptTag({ content: live });
            await page.evaluate(() => window.mountAsked());
            await page.waitForTimeout(300);
            const m = await page.evaluate(measure);
            await page.screenshot({ path: path.join(OUT, `consent-reach-${win.name}.png`) });
            const { away, back } = await scrollAndPress(page);
            const at = `${win.name}:`;
            ok(m.allow !== null, `${at} SETTINGS-174 no Allow button on the page`);
            if (m.allow) {
                ok(
                    m.allow.top >= 0 && m.allow.bottom <= win.height,
                    `${at} SETTINGS-174 Allow is at ${Math.round(m.allow.top)}-${Math.round(m.allow.bottom)} px in a ${win.height} px window`,
                );
                ok(
                    m.allow.h >= TAP_PX - 0.5 && m.allow.w >= TAP_PX - 0.5,
                    `${at} SETTINGS-174 Allow is ${Math.round(m.allow.w)} x ${Math.round(m.allow.h)} px`,
                );
            }
            ok(
                m.cardTop === null || (m.dialogTop !== null && m.dialogTop < m.cardTop),
                `${at} SETTINGS-174 the question is not above the plugin's page`,
            );
            ok(
                m.dialogTop !== null && m.dialogTop >= 0,
                `${at} SETTINGS-174 the question starts above the window (${m.dialogTop})`,
            );
            ok(
                away.allow !== null && (away.allow.top < 0 || away.allow.bottom > win.height),
                `${win.name}: the check scrolled nothing away, so it proves nothing`,
            );
            ok(
                back.allow !== null && back.allow.top >= 0 && back.allow.bottom <= win.height,
                `${win.name}: SETTINGS-174 the link pressed again left Allow at ${back.allow?.top}-${back.allow?.bottom} in a ${win.height} px window`,
            );
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-consent-reach: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        'ui-check-consent-reach: the question and its Allow are in view at once, phone and iPad',
    );
}

await main();
