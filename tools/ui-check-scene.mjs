/*
 * What a check needs that draws the app's real components on a page of their own, in the built CSS with
 * the app's own typeface, in Chromium and WebKit (ui-check-now-card.mjs, ui-check-help.mjs). A library:
 * the check says what to draw and judges it.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const FONTS = path.join(ROOT, 'packages/web/dist/fonts');
const SITE = 'http://settings.test';
export const FONT = 'Plus Jakarta Sans';
const WEIGHTS = ['400', '600', '700'];

/** The value after `--name` on the command line. */
export const arg = name => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : undefined;
};

/** A scene's source (TSX, imports from the repo's root) as one script for a page. */
export async function bundleScene(contents, sourcefile) {
    const out = await build({
        stdin: { contents, resolveDir: ROOT, loader: 'tsx', sourcefile },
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

/** A page with the sheet, the typeface and the scene's script; `/api/…` answers from `api`, else `{}`. */
export async function openScene(browser, win, { sheet, live, api = {} }) {
    const page = await browser.newPage({
        viewport: { width: win.width, height: win.height },
        deviceScaleFactor: 2,
    });
    await page.route(`${SITE}/**`, route => {
        const { pathname } = new URL(route.request().url());
        if (pathname.startsWith('/fonts/'))
            return route.fulfill({ path: path.join(FONTS, path.basename(pathname)) });
        if (pathname.startsWith('/api/')) return route.fulfill({ json: api[pathname] ?? {} });
        return route.fulfill({
            contentType: 'text/html',
            body: `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/fonts/fonts.css"><style>${sheet}</style></head><body></body></html>`,
        });
    });
    await page.goto(`${SITE}/`);
    await page.addScriptTag({ content: live });
    return page;
}

/** Loads the typeface for what is drawn; false when it did not come, so nothing measured is as drawn. */
export async function typefaceLoaded(page) {
    await page.evaluate(
        ([font, weights]) =>
            Promise.all(weights.map(w => document.fonts.load(`${w} 20px "${font}"`))),
        [FONT, WEIGHTS],
    );
    return page.evaluate(
        font => [...document.fonts].some(f => f.family.includes(font) && f.status === 'loaded'),
        FONT,
    );
}

/** Runs `check(browser, engine)` in each engine; the engines' names. In a remote demo the laptop's
 * WebKit takes one client, the demo's own (REMOTE-12), so only Chromium runs there. */
export async function inEachEngine(check) {
    const engines = [
        ['chromium', () => chromium.launch()],
        ...(process.env[WEBKIT_PATH_ENV] ? [] : [['webkit', () => launchWebkit(webkit)]]),
    ];
    for (const [engine, launch] of engines) {
        const browser = await launch();
        try {
            await check(browser, engine);
        } finally {
            await browser.close();
        }
    }
    return engines.map(e => e[0]);
}
