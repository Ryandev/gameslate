#!/usr/bin/env node
/*
 * Offline check, in the real built CSS and a real browser, at a phone (390 x 844) and an iPad
 * (820 x 1180), of Settings → Needs you (docs/specs/settings.md, SETTINGS-341 to 350): one column,
 * breadcrumbs, each row's amber dot with its word, one solid red next step and an outlined Dismiss,
 * every tap at least 44 px, no tooltip, lettering at 4.5:1. The real SettingsPage is drawn at
 * `#settings/needs` with made-up props: a first-time read question and a failed build. Pictures go
 * to --out (default: the system temp folder), `--before` takes pictures and asserts nothing. No
 * baseline is read or written. Run `yarn build:web` first. (Written on a machine with no Chromium:
 * its first run is the Thinkpad's or the PC's.)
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
const SRC_CSS = path.join(ROOT, 'packages/web/src/panels/settings-shell.css');
const arg = name => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : undefined;
};
const OUT = arg('--out') ?? os.tmpdir();
const ONLY_PICTURES = process.argv.includes('--before');
const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 820, height: 1180 },
];
const BRAND_RED = 'rgb(200, 62, 43)';
const AMBER = 'rgb(242, 179, 61)';
const TAP_PX = 44;
const COLUMN_PX = 560;
const TEXT_CONTRAST = 4.5;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SettingsPage } from './packages/web/src/panels/SettingsPage.tsx';

const noop = () => undefined;
const everything = base => new Proxy(base, { get: (t, k) => (k in t ? t[k] : noop) });
const game = { id: 'mm', title: 'Majora', blocked: false, sources: [], maps: { state: 'none', lastBuildFailed: true } };
const plugin = { id: 'soh', name: 'Ship of Harkinian', version: '1.0.0', untested: false, updateNotices: [],
    notices: false, author: null, installed: null, games: [game] };
const consent = { type: 'consent:state', problem: null, paused: [], blockedAllowed: [], waiting: [], reading: [],
    prompts: [{ promptId: 'q1', kind: 'first', game: { id: 'oot', name: 'Ocarina of Time' },
        plugin: { id: 'soh', name: 'Ship of Harkinian', version: '1.0.0' }, program: { name: null, pid: null },
        file: null, build: null, started: 'through-mabel', warnings: [], builds: [], canAnswer: true }] };
window.mountNeeds = () => {
    localStorage.clear();
    window.location.hash = '#settings/needs';
    document.body.replaceChildren();
    const host = document.createElement('div');
    host.style.cssText = 'min-height:100vh;display:flex;flex-direction:column';
    document.body.append(host);
    const props = {
        titleStrip: null, connStatus: 'live', isGameRunning: false, gameId: 'oot', gameTitle: 'Ocarina of Time',
        connectedClients: 1, stayAwakeOn: false, onToggleStayAwake: noop, consent,
        llmSettings: { kind: 'anthropic', apiKey: '', baseUrl: '', model: '', tokensPerDay: 0 }, onChangeLlmSettings: noop,
        aiUsage: { day: '', tokens: 0 }, chatOptions: { hintTier: 1, drawMapTrails: false },
        onChangeChatOptions: noop,
        plugins: everything({ data: { plugins: [plugin], job: null, hidden: [], known: [], reading: [] }, error: null }),
        pairing: everything({ view: { asker: 'pc', hasMain: true, devices: [], pending: [] }, error: null, code: null }),
        spoilers: { gameTitle: 'Ocarina of Time', level: 'left', revealed: 0, onLevel: noop, onHideRevealed: noop },
    };
    flushSync(() => createRoot(host).render(<SettingsPage {...props} />));
};
`;

async function script() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'settings-needs.tsx',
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

/** In the page: the rows and what they hold. */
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
    const page = document.querySelector('.settings-page');
    return {
        widest: Math.max(...[...page.children].map(c => box(c).w)),
        crumbs: document.querySelector('nav')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
        titled: document.querySelectorAll('[title]').length,
        rows: [...document.querySelectorAll('.needs-row')].map(row => {
            const next = row.querySelector('.settings-btn-next');
            const plain = row.querySelector('.settings-btn-plain');
            const dot = row.querySelector('.settings-dot');
            return {
                state: row.querySelector('.needs-state')?.textContent.trim() ?? '',
                dot: dot ? css(dot, 'color') : null,
                next: next && {
                    ...box(next),
                    bg: css(next, 'backgroundColor'),
                    text: next.textContent,
                },
                plain: plain && {
                    ...box(plain),
                    bg: css(plain, 'backgroundColor'),
                    border: css(plain, 'borderTopColor'),
                    text: plain.textContent,
                },
                nextW: next ? box(next).w : 0,
                plainW: plain ? box(plain).w : 0,
                texts: [...row.querySelectorAll('.needs-state, .needs-title, .needs-why')].map(
                    el => ({
                        what: el.textContent.trim().slice(0, 40),
                        colour: css(el, 'color'),
                        on: behind(row),
                    }),
                ),
            };
        }),
    };
};

function judge(win, m, ok) {
    const at = `${win.name}:`;
    ok(m.rows.length === 2, `${at} SETTINGS-342 ${m.rows.length} rows, not 2`);
    ok(/Settings.*Needs you/.test(m.crumbs), `${at} SETTINGS-341 breadcrumbs: "${m.crumbs}"`);
    ok(m.titled === 0, `${at} SETTINGS-350 ${m.titled} tooltips (title)`);
    ok(m.widest <= COLUMN_PX + 1, `${at} SETTINGS-350 a block is ${m.widest}px wide`);
    for (const r of m.rows) {
        ok(
            /Waiting on you/.test(r.state) && r.state.includes('●'),
            `${at} SETTINGS-344 state "${r.state}"`,
        );
        ok(r.dot === AMBER, `${at} SETTINGS-344 the dot is ${r.dot}, not amber`);
        ok(
            r.next?.bg === BRAND_RED,
            `${at} SETTINGS-344 the next step is ${r.next?.bg}, not solid red`,
        );
        ok(
            r.plain?.bg === 'rgba(0, 0, 0, 0)' &&
                r.plain.text === 'Dismiss' &&
                r.plain.border !== BRAND_RED,
            `${at} SETTINGS-345 Dismiss is not an outlined button`,
        );
        for (const b of [r.next, r.plain])
            ok(
                b && b.w >= TAP_PX - 0.5 && b.h >= TAP_PX - 0.5,
                `${at} SETTINGS-350 a button is ${b?.w}x${b?.h}`,
            );
        ok(
            Math.abs(r.nextW - r.plainW) < 1,
            `${at} SETTINGS-163 the buttons are ${r.nextW} and ${r.plainW} wide`,
        );
        for (const t of r.texts)
            ok(
                contrast(t.colour, t.on) >= TEXT_CONTRAST,
                `${at} SETTINGS-350 "${t.what}" is ${contrast(t.colour, t.on).toFixed(2)}:1`,
            );
    }
}

async function main() {
    const sheet = `${builtStylesheet(ASSETS, SRC_CSS)}\n${fs.readFileSync(
        path.join(ROOT, 'packages/web/src/panels/needs-you.css'),
        'utf8',
    )}`;
    const live = await script();
    const failures = [];
    const ok = (cond, msg) => cond || failures.push(msg);
    fs.mkdirSync(OUT, { recursive: true });
    let measured = 0;
    const browser = await chromium.launch();
    try {
        for (const win of WINDOWS) {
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
            await page.goto('http://settings.test/');
            await page.addScriptTag({ content: live });
            await page.evaluate(() => window.mountNeeds());
            await page.waitForTimeout(150);
            const m = await page.evaluate(measure);
            await page.screenshot({
                path: path.join(OUT, `s546-needs-${win.name}.png`),
                fullPage: true,
            });
            if (!ONLY_PICTURES) {
                judge(win, m, ok);
                measured++;
            }
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (!ONLY_PICTURES && measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-settings-needs-you: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(`ui-check-settings-needs-you: ${measured} layouts measured at phone and iPad size`);
}

await main();
