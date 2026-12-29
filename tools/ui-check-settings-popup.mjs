#!/usr/bin/env node
/*
 * Offline check of a Settings popup's buttons (docs/specs/settings.md, SETTINGS-585, SETTINGS-586), in
 * the real built CSS at 360 and 390 px: the real SettingsPopup is drawn with a short action word and
 * measured with getBoundingClientRect, then with a label too long for one row.
 *  - side by side: the action's left edge is at or past Cancel's right edge, on the same row, Cancel
 *    on the left, the same height, the action's right edge on the popup's inner right edge;
 *  - stacked, only when they do not fit: Cancel above the action, both on the popup's right.
 * The same group on a page (SETTINGS-163) is not drawn here: its rule is held by the shell check.
 * No screenshot is taken, so no baseline is touched. Run `yarn build:web` first, then
 * `node tools/ui-check-settings-popup.mjs`. (Written on a machine with no Chromium: its first run
 * is the Thinkpad's.)
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_SHELL_CSS = path.join(ROOT, 'packages/web/src/panels/settings-shell.css');
const WIDTHS = [360, 390];
const LONG = 'Delete every map built for every game on this PC';

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SettingsPopup } from './packages/web/src/panels/SettingsPopup.tsx';

const noop = () => undefined;
let root = null;
window.mountPopup = confirm => {
    /* the one before is unmounted first: a second popup is a bug the popup itself guards against */
    if (root) flushSync(() => root.unmount());
    document.body.replaceChildren();
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    flushSync(() => root.render(
        <SettingsPopup title="Delete the maps?" goes="The maps built for this game."
            stays="Your saves, your notes and the game." confirm={confirm} kind="danger"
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
            sourcefile: 'settings-popup.tsx',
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

/* runs in the page: where the popup and its two buttons are */
function measure() {
    const box = el => el.getBoundingClientRect();
    const pop = document.querySelector('.settings-popup');
    if (!pop) return { missing: '.settings-popup (the real SettingsPopup, drawn by the check)' };
    const style = window.getComputedStyle(pop);
    /* the inner edge is inside the border and the padding */
    const pad = parseFloat(style.paddingRight) + parseFloat(style.borderRightWidth);
    const [cancel, action] = [...pop.querySelectorAll('.settings-btn')].map(b => ({
        what: b.textContent,
        left: box(b).left,
        right: box(b).right,
        top: box(b).top,
        bottom: box(b).bottom,
        h: box(b).height,
    }));
    return {
        cancel,
        action,
        inner: box(pop).right - pad,
        popupLeft: box(pop).left,
        viewport: window.innerWidth,
    };
}

/** The failures of one measure; `stacked` says which of the two layouts it must be. */
export function judge(label, m, stacked) {
    const failures = [];
    const fail = (ok, msg) => ok || failures.push(`${label}: ${msg}`);
    if (m.missing) return [`${label}: SETTINGS-585 the check found no ${m.missing}`];
    if (!m.cancel || !m.action) return [`${label}: SETTINGS-585 the popup has no two buttons`];
    fail(
        m.cancel.what === 'Cancel',
        `SETTINGS-585 the first button is "${m.cancel.what}", not Cancel`,
    );
    fail(
        Math.abs(m.action.right - m.inner) < 1,
        `SETTINGS-585 the action ends ${(m.inner - m.action.right).toFixed(1)} px from the popup's right inner edge`,
    );
    if (stacked) {
        fail(m.action.top >= m.cancel.bottom - 0.5, 'SETTINGS-585 a long label is not stacked');
        fail(
            Math.abs(m.cancel.right - m.inner) < 1,
            'SETTINGS-585 stacked, Cancel is not on the right with the action',
        );
    } else {
        fail(
            Math.abs(m.action.top - m.cancel.top) < 0.5,
            `SETTINGS-585 the buttons are on two rows (${m.cancel.top.toFixed(0)}, ${m.action.top.toFixed(0)})`,
        );
        fail(
            m.action.left >= m.cancel.right + 4,
            `SETTINGS-585 the action starts at ${m.action.left.toFixed(0)}, Cancel ends at ${m.cancel.right.toFixed(0)}`,
        );
        fail(
            Math.abs(m.action.h - m.cancel.h) < 0.5,
            `SETTINGS-585 the heights are ${m.cancel.h} and ${m.action.h}`,
        );
        fail(
            m.action.right - m.cancel.left < m.inner - m.popupLeft,
            'SETTINGS-585 the pair is wider than the popup',
        );
    }
    fail(m.action.right <= m.viewport + 0.5, 'SETTINGS-585 the action is past the window');
    return failures;
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_SHELL_CSS);
    const live = await script();
    const failures = [];
    let measured = 0;
    /* In a remote demo the laptop's WebKit takes one client, the demo's own browsers (REMOTE-12):
     * there ui-check-screens.mjs measures WebKit with the demo's. */
    const engines = [
        ['chromium', () => chromium.launch()],
        ...(process.env[WEBKIT_PATH_ENV] ? [] : [['webkit', () => launchWebkit(webkit)]]),
    ];
    for (const [engine, launch] of engines) {
        const browser = await launch();
        try {
            for (const width of WIDTHS) {
                const page = await browser.newPage({ viewport: { width, height: 740 } });
                await page.setContent(
                    `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                );
                await page.addScriptTag({ content: live });
                for (const [what, confirm, stacked] of [
                    ['short label', 'Delete maps', false],
                    ['long label', LONG, true],
                ]) {
                    await page.evaluate(c => window.mountPopup(c), confirm);
                    await page.waitForTimeout(50);
                    failures.push(
                        ...judge(
                            `${engine}, ${width} px, ${what}`,
                            await page.evaluate(measure),
                            stacked,
                        ),
                    );
                    measured++;
                }
                await page.close();
            }
        } finally {
            await browser.close();
        }
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-settings-popup: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-settings-popup: ${measured} layouts measured, the popup's buttons side by side, stacked only when long`,
    );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
