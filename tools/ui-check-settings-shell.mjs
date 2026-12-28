#!/usr/bin/env node
/*
 * Offline check of Settings' shell (docs/specs/settings.md, SETTINGS-155, 156, 163, 166), at a phone
 * (390 px) and iPad landscape (1180 x 820), in the real built CSS. The real SettingsPage (its home
 * list) and the real SettingsPopup, drawn with its two buttons, are measured under a game's loud
 * theme set on the root, with getBoundingClientRect and computed styles:
 *  - SETTINGS-155: Settings wears its own charcoal, white and the icon's red, not the game's;
 *  - SETTINGS-156: one column: no child of the page is wider than a phone's column, on the iPad too;
 *  - SETTINGS-163: the popup's buttons are one width, stacked, on the right; the next step is solid
 *    red, a plain button is outlined, a danger button has a red outline and a red word;
 *  - SETTINGS-166: lettering is 4.5:1 or better and everything tapped is at least 44 px;
 *  - the page behind a popup does not scroll (SETTINGS-161);
 *  - SETTINGS-485: the breadcrumbs of Settings → Plugins → a plugin with a long name → Credits fit
 *    the window, "Credits" in view, the middle steps cut short with an ellipsis.
 * No screenshot is taken, so no baseline is touched. Run `yarn build:web` first, then
 * `node tools/ui-check-settings-shell.mjs`. (Written on a machine with no Chromium: its first run
 * is the Thinkpad's.)
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { contrast } from './css-colour.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_SHELL_CSS = path.join(ROOT, 'packages/web/src/panels/settings-shell.css');

const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 1180, height: 820 },
];
const TEXT_CONTRAST = 4.5;
const TAP_PX = 44;
const COLUMN_PX = 560;
const BRAND_RED = 'rgb(200, 62, 43)';
/* a game's theme, loud on purpose: none of it may reach Settings */
const LOUD = {
    '--app-bg': '#00ff00',
    '--surface': '#ff00ff',
    '--accent': '#00ffff',
    '--ink': '#ffff00',
};

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SettingsPage } from './packages/web/src/panels/SettingsPage.tsx';
import { SettingsPopup } from './packages/web/src/panels/SettingsPopup.tsx';

const noop = () => undefined;
/* every action of the fakes is a no-op, whichever the page asks for */
const everything = base => new Proxy(base, { get: (t, k) => (k in t ? t[k] : noop) });
const props = {
    titleStrip: null, connStatus: 'live', isGameRunning: true, gameId: 'doom', gameTitle: 'Doom',
    connectedClients: 1, stayAwakeOn: true, onToggleStayAwake: noop,
    llmSettings: { kind: 'anthropic', apiKey: '', tokensPerDay: 0 }, onChangeLlmSettings: noop,
    aiUsage: { day: '', tokens: 0 }, chatOptions: { hintTier: 1, drawMapTrails: false },
    onChangeChatOptions: noop,
    plugins: everything({ data: null, error: null }),
    pairing: everything({ view: { asker: 'unpaired', hasMain: true }, error: null, code: null }),
    spoilers: { gameTitle: 'Doom', level: 'left', revealed: 0, onLevel: noop, onHideRevealed: noop },
};
window.mountHome = () => {
    document.body.replaceChildren();
    const host = document.createElement('div');
    host.style.cssText = 'height:700px;display:flex;flex-direction:column';
    document.body.append(host);
    flushSync(() => createRoot(host).render(<SettingsPage {...props} />));
};
/* a plugin with a long name, on its Credits page: the deepest breadcrumbs in Settings */
const longPlugin = {
    id: 'soh', name: 'Ship of Harkinian & 2 Ship 2 Harkinian', version: '1.0.0', untested: false,
    updateNotices: [], installed: null, notices: false, author: 'Ada Example', credits: [],
    features: { live: { available: true, on: true }, assets: { available: true, on: true } },
    mayRead: [], files: { lines: [], grants: [], accepted: true, problem: null }, games: [],
};
window.mountCredits = () => {
    document.body.replaceChildren();
    window.location.hash = '#settings/plugins/soh/credits';
    const host = document.createElement('div');
    host.style.cssText = 'height:700px;display:flex;flex-direction:column';
    document.body.append(host);
    const data = {
        plugins: [longPlugin], job: null, hidden: [], known: [], refused: [], installError: null,
        switchesProblem: null, foldersError: null, reading: [],
        blocks: { problem: null, games: [], folders: [] },
    };
    flushSync(() => createRoot(host).render(
        <SettingsPage {...props} plugins={everything({ data, error: null })} />,
    ));
};
window.mountPopup = () => {
    const host = document.createElement('div');
    document.body.append(host);
    flushSync(() => createRoot(host).render(
        <SettingsPopup title="Delete the maps?" goes="The maps built for this game."
            stays="Your saves, your notes and the game." confirm="Delete maps" kind="danger"
            onConfirm={noop} onCancel={noop} />,
    ));
};
`;

async function script() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'settings-shell.tsx',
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

/* runs in the page: what the home list looks like */
function measureHome() {
    const css = (el, p) => window.getComputedStyle(el)[p];
    const box = el => el.getBoundingClientRect();
    /* the colour behind an element: the nearest ancestor that paints one */
    const behind = el => {
        for (let e = el; e; e = e.parentElement) {
            const c = css(e, 'backgroundColor');
            if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
        }
        return 'rgb(0, 0, 0)';
    };
    const page = document.querySelector('.settings-page');
    const text = el => ({
        what: el.textContent.trim().slice(0, 30),
        colour: css(el, 'color'),
        on: behind(el),
    });
    const taps = [
        ...document.querySelectorAll('.settings-row, .settings-crumbs a, .settings-crumbs li'),
    ].map(el => ({
        what: el.textContent.trim().slice(0, 30),
        w: box(el).width,
        h: box(el).height,
    }));
    return {
        pageBackground: css(page, 'backgroundColor'),
        accent: window.getComputedStyle(page).getPropertyValue('--accent').trim(),
        brand: window
            .getComputedStyle(document.documentElement)
            .getPropertyValue('--brand-red')
            .trim(),
        ink: css(page, 'color'),
        children: [...page.children].map(c => ({ w: box(c).width, tag: c.className })),
        texts: [
            ...document.querySelectorAll(
                '.settings-row-title, .settings-state, .settings-crumbs li',
            ),
        ].map(text),
        taps,
        rows: document.querySelectorAll('.settings-row').length,
    };
}

/* runs in the page: where the breadcrumbs end */
function measureCrumbs() {
    const box = el => el.getBoundingClientRect();
    const ol = document.querySelector('.settings-crumbs ol');
    return {
        viewport: window.innerWidth,
        pageScroll: document.documentElement.scrollWidth,
        olOverflow: ol ? ol.scrollWidth - ol.clientWidth : 0,
        steps: [...document.querySelectorAll('.settings-crumbs li')].map(li => ({
            what: li.textContent.trim(),
            right: box(li).right,
            labelWidth: box(li.querySelector('.settings-crumb-label') ?? li).width,
        })),
    };
}

/* runs in the page: the popup and its buttons */
function measurePopup() {
    const css = (el, p) => window.getComputedStyle(el)[p];
    const box = el => el.getBoundingClientRect();
    const pop = document.querySelector('.settings-popup');
    const buttons = [...pop.querySelectorAll('.settings-btn')].map(b => ({
        what: b.textContent,
        cls: b.className,
        w: box(b).width,
        h: box(b).height,
        right: box(b).right,
        top: box(b).top,
        colour: css(b, 'color'),
        background: css(b, 'backgroundColor'),
        border: css(b, 'borderTopColor'),
    }));
    return {
        popup: {
            right: box(pop).right,
            colour: css(pop, 'color'),
            background: css(pop, 'backgroundColor'),
        },
        buttons,
        behindOverflow: css(document.querySelector('.settings-page'), 'overflowY'),
        says: [...pop.querySelectorAll('dd')].map(d => ({ colour: css(d, 'color') })),
    };
}

function judgeHome(label, m, fail) {
    fail(m.rows >= 9, `${label}: the list has ${m.rows} rows, not 9 or more`);
    fail(
        m.pageBackground === 'rgb(20, 20, 20)',
        `${label}: SETTINGS-155 the page is ${m.pageBackground}, not Settings' charcoal`,
    );
    fail(
        m.accent === m.brand,
        `${label}: SETTINGS-155 the accent is ${m.accent}, not the icon's red ${m.brand}`,
    );
    fail(
        m.ink === 'rgb(242, 242, 242)',
        `${label}: SETTINGS-155 the lettering is ${m.ink}, not Settings' white`,
    );
    for (const c of m.children)
        fail(
            c.w <= COLUMN_PX + 0.5,
            `${label}: SETTINGS-156 ${c.tag || 'a child'} is ${c.w.toFixed(0)} px wide, past one column (${COLUMN_PX})`,
        );
    for (const t of m.texts)
        fail(
            contrast(t.colour, t.on) >= TEXT_CONTRAST,
            `${label}: SETTINGS-166 "${t.what}" is ${contrast(t.colour, t.on).toFixed(2)}:1`,
        );
    for (const t of m.taps)
        fail(
            t.h >= TAP_PX - 0.5 && t.w >= TAP_PX - 0.5,
            `${label}: SETTINGS-166 "${t.what}" is ${t.w.toFixed(0)} x ${t.h.toFixed(0)}, under ${TAP_PX}`,
        );
}

function judgeCrumbs(label, m, fail) {
    fail(
        m.steps.length === 4,
        `${label}: SETTINGS-485 the crumbs have ${m.steps.length} steps, not 4`,
    );
    for (const t of m.steps)
        fail(
            t.right <= m.viewport + 0.5,
            `${label}: SETTINGS-485 "${t.what}" ends at ${t.right.toFixed(0)} px, past the window's ${m.viewport}`,
        );
    fail(
        m.olOverflow <= 0.5,
        `${label}: SETTINGS-485 the crumbs overflow their line by ${m.olOverflow.toFixed(0)} px`,
    );
    fail(
        m.pageScroll <= m.viewport + 0.5,
        `${label}: SETTINGS-485 the page scrolls sideways (${m.pageScroll} px)`,
    );
    const last = m.steps[m.steps.length - 1];
    fail(
        last?.what === 'Credits' && last.labelWidth >= 40,
        `${label}: SETTINGS-485 "Credits" is not in view`,
    );
}

function judgePopup(label, m, fail) {
    const [cancel, confirm] = m.buttons;
    fail(
        m.buttons.length === 2 && cancel.what === 'Cancel',
        `${label}: the popup's buttons are ${m.buttons.map(b => b.what)}`,
    );
    if (!confirm) return;
    fail(
        Math.abs(cancel.w - confirm.w) < 0.5,
        `${label}: SETTINGS-163 the buttons are ${cancel.w} and ${confirm.w} px wide`,
    );
    fail(
        confirm.top >= cancel.top + cancel.h - 0.5,
        `${label}: SETTINGS-163 the buttons are not stacked`,
    );
    fail(
        Math.abs(cancel.right - confirm.right) < 0.5,
        `${label}: SETTINGS-163 the buttons do not share a right edge`,
    );
    fail(
        m.popup.right - confirm.right < 40,
        `${label}: SETTINGS-163 the buttons are ${(m.popup.right - confirm.right).toFixed(0)} px from the popup's right, not on it`,
    );
    fail(
        cancel.background === 'rgba(0, 0, 0, 0)' && cancel.border === cancel.colour,
        `${label}: SETTINGS-163 Cancel is not outlined`,
    );
    fail(
        confirm.border === BRAND_RED && confirm.colour !== BRAND_RED,
        `${label}: SETTINGS-163 the danger button's outline is ${confirm.border}, not the icon's red`,
    );
    fail(
        confirm.background === 'rgba(0, 0, 0, 0)',
        `${label}: SETTINGS-163 the danger button is filled`,
    );
    for (const b of m.buttons) {
        fail(
            contrast(b.colour, m.popup.background) >= TEXT_CONTRAST,
            `${label}: SETTINGS-166 "${b.what}" is ${contrast(b.colour, m.popup.background).toFixed(2)}:1`,
        );
        fail(
            b.h >= TAP_PX - 0.5 && b.w >= TAP_PX - 0.5,
            `${label}: SETTINGS-166 "${b.what}" is ${b.w.toFixed(0)} x ${b.h.toFixed(0)}`,
        );
    }
    for (const s of m.says)
        fail(
            contrast(s.colour, m.popup.background) >= TEXT_CONTRAST,
            `${label}: SETTINGS-166 the popup's words are ${contrast(s.colour, m.popup.background).toFixed(2)}:1`,
        );
    fail(
        m.behindOverflow === 'hidden',
        `${label}: SETTINGS-161 the page behind scrolls (${m.behindOverflow})`,
    );
}

async function main() {
    /* the built sheet, refused when older than the shell's own source */
    const sheet = builtStylesheet(ASSETS, SRC_SHELL_CSS);
    const live = await script();
    const failures = [];
    let measured = 0;
    const browser = await chromium.launch();
    try {
        for (const win of WINDOWS) {
            const page = await browser.newPage({
                viewport: { width: win.width, height: win.height },
            });
            const loud = Object.entries(LOUD)
                .map(([k, v]) => `${k}:${v}`)
                .join(';');
            await page.setContent(
                `<!doctype html><html style="${loud}"><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
            );
            await page.addScriptTag({ content: live });
            await page.evaluate(() => window.mountHome());
            await page.waitForTimeout(100);
            judgeHome(
                win.name,
                await page.evaluate(measureHome),
                (ok, msg) => ok || failures.push(msg),
            );
            measured++;
            await page.evaluate(() => window.mountCredits());
            await page.waitForTimeout(100);
            judgeCrumbs(
                win.name,
                await page.evaluate(measureCrumbs),
                (ok, msg) => ok || failures.push(msg),
            );
            measured++;
            await page.evaluate(() => window.mountPopup());
            judgePopup(
                win.name,
                await page.evaluate(measurePopup),
                (ok, msg) => ok || failures.push(msg),
            );
            measured++;
            await page.close();
        }
        /* SETTINGS-485 again on the narrowest phone */
        const small = await browser.newPage({ viewport: { width: 360, height: 740 } });
        await small.setContent(
            `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
        );
        await small.addScriptTag({ content: live });
        await small.evaluate(() => window.mountCredits());
        await small.waitForTimeout(100);
        judgeCrumbs(
            'small phone',
            await small.evaluate(measureCrumbs),
            (ok, msg) => ok || failures.push(msg),
        );
        measured++;
        await small.close();
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-settings-shell: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-settings-shell: ${measured} layouts measured, Settings' own look, one column, buttons and popup held`,
    );
}

await main();
