#!/usr/bin/env node
/*
 * Offline check, in the real built CSS and a real browser, at a phone (390 x 844) and an iPad
 * (820 x 1180), of Settings → Games and a game's page (docs/specs/settings.md, SETTINGS-233, with
 * 222 to 232): one column, the breadcrumbs, everything tapped at least 44 px, buttons of one width,
 * Delete in the red outline, a state as a mark and a word, no tooltip, and text at 4.5:1. The real
 * SettingsPage is drawn at `#settings/games` and `#settings/games/<id>` with made-up games: two
 * plugins, one game running, one with its maps built. Pictures go to --out (default: the system
 * temp folder), named s546-games-<phone|ipad>-<list|game>.png. No baseline is read or written. Run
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
const SRC_CSS = ['settings-shell.css', 'settings-games.css'].map(f =>
    path.join(ROOT, 'packages/web/src/panels', f),
);
const arg = name => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : undefined;
};
const OUT = arg('--out') ?? os.tmpdir();
const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 820, height: 1180 },
];
const BRAND_RED = 'rgb(200, 62, 43)';
const TAP_PX = 44;
const COLUMN_PX = 560;
const TEXT_CONTRAST = 4.5;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SettingsPage } from './packages/web/src/panels/SettingsPage.tsx';

const noop = () => undefined;
const everything = base => new Proxy(base, { get: (t, k) => (k in t ? t[k] : noop) });
const game = (id, title, maps) => ({
    id, title, sources: [{ label: 'Game folder', folder: '/games/' + id, blocked: false }],
    blocked: false, unoffered: [], maps,
    build: { folder: null, missing: false, declined: false, ended: null },
});
const BUILT = { state: 'built', at: '2026-12-01T10:00:00Z', code: { state: 'current' } };
const plugin = (id, name, games) => ({
    id, name, version: '0.159.33', untested: false, updateNotices: [], notices: false, author: null,
    installed: null, mayRead: [], credits: { items: [] },
    features: { live: { available: true, on: true }, assets: { available: true, on: true } },
    files: { accepted: true, lines: [], grants: [], problem: null }, games,
});
const plugins = [
    plugin('n64', 'Nintendo 64', [
        game('ys', 'Yoshi’s Story', BUILT),
        game('mk', 'Mario Kart 64', { state: 'none' }),
    ]),
    plugin('pc', 'PC', [game('doom', 'Doom', { state: 'none' })]),
];
const make = () => ({
    titleStrip: null, connStatus: 'live', isGameRunning: true, gameId: 'doom', gameTitle: 'Doom',
    connectedClients: 1, stayAwakeOn: false, onToggleStayAwake: noop,
    llmSettings: { kind: 'anthropic', apiKey: '', tokensPerDay: 0 }, onChangeLlmSettings: noop,
    aiUsage: { day: '', tokens: 0 }, chatOptions: { hintTier: 1, drawMapTrails: false },
    onChangeChatOptions: noop,
    plugins: everything({ data: { plugins, job: null, known: [], reading: [] }, error: null }),
    pairing: everything({ view: { asker: 'pc', hasMain: true, devices: [], pending: [] }, error: null, code: null }),
    spoilers: { gameTitle: 'Doom', level: 'left', revealed: 0, onLevel: noop, onHideRevealed: noop },
});
window.mountGames = hash => {
    localStorage.clear();
    window.location.hash = hash;
    document.body.replaceChildren();
    const host = document.createElement('div');
    host.style.cssText = 'min-height:100vh;display:flex;flex-direction:column';
    document.body.append(host);
    flushSync(() => createRoot(host).render(<SettingsPage {...make()} />));
};
`;

async function script() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'settings-games.tsx',
        },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: {
            'process.env.NODE_ENV': '"production"',
            __GAMESLATE_VERSION__: '"check"',
            'import.meta.env.BASE_URL': '"/"',
        },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    return out.outputFiles[0].text;
}

/** In the page: what is drawn, how big, and what it says. */
const measure = () => {
    const css = (el, p) => window.getComputedStyle(el)[p];
    const box = el => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
    };
    const behind = el => {
        for (let e = el; e; e = e.parentElement) {
            const c = css(e, 'backgroundColor');
            if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
        }
        return 'rgb(0, 0, 0)';
    };
    const tapped = [
        ...document.querySelectorAll(
            '.settings-page a, .settings-page button, .settings-page input',
        ),
    ].map(el => ({
        what: (el.textContent.trim() || el.getAttribute('placeholder') || el.tagName).slice(0, 30),
        ...box(el),
    }));
    return {
        widest: Math.max(
            ...[...document.querySelector('.settings-page').children].map(c => box(c).w),
        ),
        crumbs: [...document.querySelectorAll('.settings-crumbs li')].map(li => li.textContent),
        title: document.querySelector('.settings-page-title')?.textContent ?? '',
        tapped,
        tooltips: document.querySelectorAll('[title]').length,
        groupHeads: [...document.querySelectorAll('.games-group-head')].map(b => b.textContent),
        playing: document.querySelector('[aria-label="Playing now"]')?.textContent ?? '',
        buttons: [...document.querySelectorAll('.games-card .settings-btn')].map(b => ({
            text: b.textContent,
            w: box(b).w,
            h: box(b).h,
            border: css(b, 'borderTopColor'),
            colour: css(b, 'color'),
            disabled: b.disabled,
        })),
        state: [...document.querySelectorAll('.settings-state')].map(s => s.textContent),
        texts: [
            ...document.querySelectorAll(
                '.settings-row-title, .settings-state, .games-count, .games-system, .games-headline, .games-now dt, .games-now dd, .games-note, .settings-group-title',
            ),
        ].map(el => ({
            what: el.textContent.trim().slice(0, 40),
            colour: css(el, 'color'),
            on: behind(el),
        })),
    };
};

function judgeCommon(at, m, ok) {
    ok(m.widest <= COLUMN_PX + 1, `${at} SETTINGS-233 a block is ${m.widest}px wide`);
    ok(m.tooltips === 0, `${at} SETTINGS-233 ${m.tooltips} elements have a tooltip`);
    for (const t of m.tapped)
        ok(t.h >= TAP_PX - 0.5, `${at} SETTINGS-233 "${t.what}" is ${t.h}px high`);
    for (const t of m.texts)
        ok(
            contrast(t.colour, t.on) >= TEXT_CONTRAST,
            `${at} SETTINGS-233 "${t.what}" is ${contrast(t.colour, t.on).toFixed(2)}:1`,
        );
}

function judgeList(at, m, ok) {
    judgeCommon(at, m, ok);
    ok(
        JSON.stringify(m.crumbs) === JSON.stringify(['Settings', 'Games']),
        `${at} SETTINGS-233 breadcrumbs: ${JSON.stringify(m.crumbs)}`,
    );
    ok(m.title === 'Games', `${at} SETTINGS-222 title "${m.title}"`);
    ok(m.groupHeads.length === 2, `${at} SETTINGS-223 ${m.groupHeads.length} groups`);
    ok(
        m.groupHeads.every(h => /Closed/.test(h)),
        `${at} SETTINGS-223 a group does not say it is closed: ${JSON.stringify(m.groupHeads)}`,
    );
    ok(
        /Doom/.test(m.playing) && /● ?Playing/.test(m.playing),
        `${at} SETTINGS-225 playing now: ${m.playing}`,
    );
}

function judgeGame(at, m, ok) {
    judgeCommon(at, m, ok);
    ok(
        JSON.stringify(m.crumbs) === JSON.stringify(['Settings', 'Games', 'Yoshi’s Story']),
        `${at} SETTINGS-233 breadcrumbs: ${JSON.stringify(m.crumbs)}`,
    );
    const names = m.buttons.map(b => b.text);
    ok(
        JSON.stringify(names) === JSON.stringify(['Rebuild', 'Delete']),
        `${at} SETTINGS-227 buttons: ${JSON.stringify(names)}`,
    );
    const widths = new Set(m.buttons.map(b => Math.round(b.w)));
    ok(widths.size <= 1, `${at} SETTINGS-163 buttons of different widths: ${[...widths]}`);
    const del = m.buttons.find(b => b.text === 'Delete');
    ok(
        del !== undefined && del.border === BRAND_RED && del.disabled,
        `${at} SETTINGS-230 Delete is not the red outline and off`,
    );
    ok(
        m.state.some(s => /● ?Reading allowed/.test(s)),
        `${at} SETTINGS-231 no "● Reading allowed": ${JSON.stringify(m.state)}`,
    );
}

async function open(browser, { sheet, live }, win, hash) {
    const page = await browser.newPage({ viewport: { width: win.width, height: win.height } });
    await page.route('http://settings.test/', r =>
        r.fulfill({
            status: 200,
            contentType: 'text/html',
            body: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
        }),
    );
    await page.route('http://settings.test/api/**', r =>
        r.fulfill({ status: 200, contentType: 'application/json', body: '{"updater":false}' }),
    );
    await page.goto('http://settings.test/');
    await page.addScriptTag({ content: live });
    await page.evaluate(h => window.mountGames(h), hash);
    await page.waitForTimeout(150);
    return page;
}

async function main() {
    const sheet = SRC_CSS.map(css => builtStylesheet(ASSETS, css)).at(-1);
    const built = { sheet, live: await script() };
    const failures = [];
    const ok = (cond, msg) => cond || failures.push(msg);
    fs.mkdirSync(OUT, { recursive: true });
    let measured = 0;
    const browser = await chromium.launch();
    try {
        for (const win of WINDOWS) {
            const list = await open(browser, built, win, '#settings/games');
            await list.screenshot({ path: path.join(OUT, `s546-games-${win.name}-list.png`) });
            judgeList(`${win.name} list:`, await list.evaluate(measure), ok);
            /* a group opened: its game rows are tapped too, and say what is playing */
            await list.locator('.games-group-head').nth(1).click();
            judgeCommon(`${win.name} open group:`, await list.evaluate(measure), ok);
            await list.close();
            const game = await open(browser, built, win, '#settings/games/ys');
            await game.screenshot({ path: path.join(OUT, `s546-games-${win.name}-game.png`) });
            judgeGame(`${win.name} game:`, await game.evaluate(measure), ok);
            await game.close();
            measured += 2;
        }
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-settings-games: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(`ui-check-settings-games: ${measured} layouts measured at phone and iPad size`);
}

await main();
