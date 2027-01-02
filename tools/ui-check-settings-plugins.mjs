#!/usr/bin/env node
/*
 * Offline check, in the real built CSS and a real browser, at a phone (390 x 844) and an iPad
 * (820 x 1180), of Settings → Plugins (docs/specs/settings.md, SETTINGS-310 to 321): the list of
 * installed and not installed plugins, a plugin's page and its credits. The real SettingsPage is
 * drawn with made-up props at each address. It judges: one column, breadcrumbs, no tooltip, no icon
 * in a button, every tapped thing 44 px at least, text 4.5:1 or better, and a state as a mark and a
 * word. Pictures go to --out (default: the system temp folder), named
 * s546-plugins-<phone|ipad>-<list|page|credits|known>-<label>.png (`--label before|after`);
 * `--before` takes pictures and asserts nothing. No baseline is read or written. Run
 * `yarn build:web` first.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { contrast } from './css-colour.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_SHELL_CSS = path.join(ROOT, 'packages/web/src/panels/settings-shell.css');
const arg = name => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : undefined;
};
const OUT = arg('--out') ?? os.tmpdir();
const LABEL = arg('--label') ?? 'after';
const ONLY_PICTURES = process.argv.includes('--before');
const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 820, height: 1180 },
];
/* the narrowest phone the row is held on, beside the two above (SETTINGS-893) */
const NARROW = { name: 'narrow', width: 360, height: 780 };
const ROW_TEXT_PX = 180;
const CARD_INSET_PX = 12;
const PLACES = [
    { name: 'list', hash: '#settings/plugins', crumbs: ['Settings', 'Plugins'] },
    {
        name: 'page',
        hash: '#settings/plugins/quest',
        crumbs: ['Settings', 'Plugins', 'Example Quest'],
    },
    {
        name: 'credits',
        hash: '#settings/plugins/quest/credits',
        crumbs: ['Settings', 'Plugins', 'Example Quest', 'Credits'],
    },
    { name: 'known', hash: '#settings/plugins/sonic', crumbs: ['Settings', 'Plugins', 'Sonic'] },
];
const TAP_PX = 44;
const COLUMN_PX = 560;
const TEXT_CONTRAST = 4.5;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SettingsPage } from './packages/web/src/panels/SettingsPage.tsx';

const noop = () => undefined;
const everything = base => new Proxy(base, { get: (t, k) => (k in t ? t[k] : noop) });
const wants = [{ key: 'read-more', label: 'Read more files' }];
const plugin = (id, name, author, installed, over = {}) => ({
    id, name, version: '1.0.0', untested: false, updateNotices: [], notices: true, author,
    credits: [{ name: 'Some Project', for: 'the decoder', url: 'https://example.test/x' }],
    features: { live: { available: true, on: true }, assets: { available: false, on: false } },
    mayRead: ['Read the game while it runs'],
    files: { lines: [], grants: [], accepted: true, problem: null },
    games: [{ id: id + '-g', title: name + ' game', sources: [], unoffered: [], blocked: false, maps: { state: 'none' } }],
    installed, ...over,
});
const info = update => ({ url: 'https://example.test/m.json', updates: true, autoUpdate: false,
    previous: '0.9.0', update, checkError: null, index: null });
const waiting = { version: '1.1.0', sha256: 'a'.repeat(64), shown: 'c'.repeat(64), wants, automatic: false, waitingForGame: false };
const data = {
    plugins: [plugin('quest', 'Example Quest', 'Ada Example', info(waiting)), plugin('gc', 'GameCube', null, null),
        plugin('snes', 'Super Nintendo', 'Example', { ...info(null), updates: false })],
    known: [{ id: 'sonic', name: 'Sonic', version: '0.3.0', games: [{ id: 's1', title: 'Sonic the Hedgehog' }],
        permissions: [{ key: 'read-sonic', label: 'Read Sonic while it runs' }], files: [], sha256: 'b'.repeat(64), blocked: null }],
    job: null, hidden: [], refused: [], installError: null, foldersError: null, reading: [],
    blocks: { problem: null, games: [], folders: [] },
};
const make = () => ({
    titleStrip: null, connStatus: 'live', isGameRunning: true, gameId: 'snes-g', gameTitle: 'Some game',
    connectedClients: 1, stayAwakeOn: false, onToggleStayAwake: noop,
    llmSettings: { kind: 'anthropic', apiKey: '', baseUrl: '', model: '', tokensPerDay: 0 }, onChangeLlmSettings: noop,
    aiUsage: { day: '', tokens: 0 }, chatOptions: { hintTier: 1, drawMapTrails: false },
    onChangeChatOptions: noop,
    plugins: everything({ data, error: null }),
    pairing: everything({ view: { asker: 'pc', hasMain: true, devices: [], pending: [] }, error: null, code: null }),
    spoilers: { gameTitle: null, level: 'left', revealed: 0, onLevel: noop, onHideRevealed: noop },
});
window.mountPlugins = hash => {
    localStorage.clear();
    window.location.hash = hash;
    document.body.replaceChildren();
    const host = document.createElement('div');
    host.style.cssText = 'min-height:100vh;display:flex;flex-direction:column';
    document.body.append(host);
    flushSync(() => createRoot(host).render(<SettingsPage {...make()} />));
};
`;

const answer = (id, plugin, game) => ({
    plugin: { id, name: plugin },
    game: { id: `${id}-g`, name: game },
    answer: 'allow',
    offered: true,
});
const ANSWERS = JSON.stringify({
    problem: null,
    answers: [
        answer('snes', 'Super Nintendo', 'An example game with quite a long name'),
        answer('quest', 'Example Quest', 'Example Quest'),
    ],
});

async function script() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'settings-plugins.tsx',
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

/** In the page: what the judge needs from the Plugins pages. */
const measure = () => {
    const css = (el, p) => window.getComputedStyle(el)[p];
    const behind = el => {
        for (let e = el; e; e = e.parentElement) {
            const c = css(e, 'backgroundColor');
            if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
        }
        return 'rgb(0, 0, 0)';
    };
    const size = el => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
    };
    const tapped = [
        ...document.querySelectorAll(
            '.settings-page a, .settings-page button, .settings-page summary',
        ),
    ].map(el => ({
        what: el.textContent.trim().slice(0, 40),
        /* a credit's link takes taps across its whole row (THEME-05): that row is its area */
        ...size(el.matches('a.credit-name') ? (el.closest('.credit') ?? el) : el),
        icon: el.tagName === 'BUTTON' && el.querySelector('svg, img') !== null,
        hidden: css(el, 'display') === 'none' || el.getClientRects().length === 0,
    }));
    const inset = (el, card) => el.getBoundingClientRect().left - card.getBoundingClientRect().left;
    const add = [...document.querySelectorAll('.plugin-add button')].find(
        b => b.textContent === 'Add',
    );
    return {
        rows: [...document.querySelectorAll('.plugin-row .plugin-row-text')].map(el => ({
            what: el.textContent.slice(0, 40),
            ...size(el),
        })),
        playing: document.querySelectorAll('.plugin-row .plugin-playing').length,
        answers: [...document.querySelectorAll('.consent-answers .settings-row-title')].map(el => ({
            what: el.textContent,
            inset: inset(el, el.closest('.settings-list')),
        })),
        add: add && { off: add.disabled, opacity: Number(css(add, 'opacity')) },
        widest: Math.max(
            ...[...document.querySelector('.settings-page').children].map(c => size(c).w),
        ),
        crumbs: [...document.querySelectorAll('.settings-crumbs li')].map(li => li.textContent),
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        tooltips: document.querySelectorAll('.settings-page [title]').length,
        tapped: tapped.filter(t => !t.hidden),
        states: [...document.querySelectorAll('.settings-state, .plugin-page-state')].map(el => ({
            text: el.textContent.trim(),
            /* a mark: filled for a state, hollow for not installed (SETTINGS-165) */
            mark: /[●○]/.test(el.textContent),
        })),
        texts: [
            ...document.querySelectorAll(
                '.settings-row-title, .plugin-row-line, .settings-state, .plugin-page-state, .plugin-fact dt, .plugin-fact dd, .plugin-page-title, .settings-group-title, .settings-btn',
            ),
        ].map(el => ({
            what: el.textContent.trim().slice(0, 40),
            colour: css(el, 'color'),
            on: behind(el),
        })),
    };
};

function judge(win, place, m, ok) {
    const at = `${win.name} ${place.name}:`;
    ok(
        JSON.stringify(m.crumbs) === JSON.stringify(place.crumbs),
        `${at} SETTINGS-313 breadcrumbs ${JSON.stringify(m.crumbs)}`,
    );
    ok(m.widest <= COLUMN_PX + 1, `${at} SETTINGS-156 a block is ${m.widest}px wide`);
    ok(!m.overflow, `${at} SETTINGS-321 the page scrolls sideways`);
    ok(m.tooltips === 0, `${at} SETTINGS-164 ${m.tooltips} tooltips`);
    for (const t of m.tapped) {
        ok(t.h >= TAP_PX - 0.5, `${at} SETTINGS-166 "${t.what}" is ${t.h}px high`);
        ok(t.w >= TAP_PX - 0.5, `${at} SETTINGS-166 "${t.what}" is ${t.w}px wide`);
        ok(!t.icon, `${at} SETTINGS-163 "${t.what}" has an icon`);
    }
    for (const s of m.states) ok(s.mark, `${at} SETTINGS-165 "${s.text}" has a word and no mark`);
    for (const t of m.texts)
        ok(
            contrast(t.colour, t.on) >= TEXT_CONTRAST,
            `${at} SETTINGS-166 "${t.what}" is ${contrast(t.colour, t.on).toFixed(2)}:1`,
        );
    if (place.name === 'list') judgeList(at, m, ok);
}

function judgeList(at, m, ok) {
    ok(m.states.length >= 3, `${at} SETTINGS-310 ${m.states.length} states for three plugins`);
    ok(m.playing === 1, `${at} SETTINGS-893 ${m.playing} rows say Playing, the check needs one`);
    for (const r of m.rows)
        ok(r.w >= ROW_TEXT_PX, `${at} SETTINGS-893 "${r.what}" has ${r.w}px for its name`);
    ok(m.answers.length === 2, `${at} SETTINGS-894 ${m.answers.length} answers drawn, not 2`);
    for (const a of m.answers)
        ok(a.inset >= CARD_INSET_PX, `${at} SETTINGS-894 "${a.what}" is ${a.inset}px in`);
    ok(m.add?.off === true, `${at} SETTINGS-895 Add is not off with nothing typed`);
    ok((m.add?.opacity ?? 1) < 1, `${at} SETTINGS-895 Add is off and doesn't look it`);
}

/* the answers come from a request of their own, which a busy machine answers after any fixed wait */
async function answersDrawn(page) {
    try {
        await page.locator('.consent-answers .settings-row-title').nth(1).waitFor();
    } catch {
        /* never drawn: judgeList counts them and says so */
    }
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_SHELL_CSS);
    const live = await script();
    const failures = [];
    const ok = (cond, msg) => cond || failures.push(msg);
    fs.mkdirSync(OUT, { recursive: true });
    let measured = 0;
    const browser = await chromium.launch();
    try {
        for (const win of [...WINDOWS, NARROW]) {
            const page = await browser.newPage({
                viewport: { width: win.width, height: win.height },
            });
            await page.route('http://settings.test/', r =>
                r.fulfill({
                    status: 200,
                    contentType: 'text/html',
                    body: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                }),
            );
            await page.route('http://settings.test/api/**', r =>
                r.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: '{"updater":false}',
                }),
            );
            await page.route('http://settings.test/api/plugins/answers', r =>
                r.fulfill({ status: 200, contentType: 'application/json', body: ANSWERS }),
            );
            await page.goto('http://settings.test/');
            await page.addScriptTag({ content: live });
            for (const place of PLACES) {
                await page.evaluate(hash => window.mountPlugins(hash), place.hash);
                await page.waitForTimeout(150);
                if (place.name === 'list') await answersDrawn(page);
                const m = await page.evaluate(measure);
                const full = await page.evaluate(
                    () => document.querySelector('.settings-page').scrollHeight,
                );
                await page.setViewportSize({
                    width: win.width,
                    height: Math.max(win.height, full),
                });
                await page.screenshot({
                    path: path.join(OUT, `s546-plugins-${win.name}-${place.name}-${LABEL}.png`),
                    fullPage: true,
                });
                if (!ONLY_PICTURES) {
                    judge(win, place, m, ok);
                    measured++;
                }
            }
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (!ONLY_PICTURES && measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-settings-plugins: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(`ui-check-settings-plugins: ${measured} layouts measured at phone and iPad size`);
}

await main();
