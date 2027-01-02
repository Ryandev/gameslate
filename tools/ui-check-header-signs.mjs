#!/usr/bin/env node
/*
 * Offline check, in the real built CSS and font and in Chromium and WebKit, that the signs of the
 * header's buttons stand level (docs/specs/shell.md, SHELL-82): the middle of what is drawn in the
 * "+" and in the cog is the middle of its own button, and the "+" is level with the cog and with
 * every tab, at a phone (390 x 844) and an iPad (820 x 1180), with the app's tab icons, a pack's own
 * pictures, a guide's tab and no game. The × of the two strips that close (another address for the PC,
 * maps to rebuild) is measured the same way. It reads the drawn pixels, not the boxes: a typed sign's box is level while the sign in it is not.
 * Pictures go to --out (default: the system temp folder). Run `yarn build:web` first.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const FONTS = path.join(ROOT, 'packages/web/dist/fonts');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const ORIGIN = 'http://header.test';
const outAt = process.argv.indexOf('--out');
const OUT = outAt > 0 ? process.argv[outAt + 1] : os.tmpdir();
const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 820, height: 1180 },
];
/* in a remote demo the laptop's WebKit takes one client, the demo's own (REMOTE-12) */
const ENGINES = [
    ['chromium', () => chromium.launch()],
    ...(process.env[WEBKIT_PATH_ENV] ? [] : [['webkit', () => launchWebkit(webkit)]]),
];
const SCALE = 2;
const LEVEL_PX = 1;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { TopBar } from './packages/web/src/panels/ShellChrome.tsx';
import { HostSwitchToast } from './packages/web/src/banners/HostSwitchToast.tsx';
import { RebuildStrip } from './packages/web/src/banners/RebuildStrip.tsx';

const noop = () => {};
/* a pack's tab picture: a disc, whose middle is its box's */
const PICTURE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="#e0b040"/></svg>');
/* nothing was dismissed on this device */
const store = { getItem: () => null, setItem: noop };
window.mount = ({ pictures, noGame, guides }) => {
    document.body.innerHTML = '<div id="root"></div>';
    flushSync(() =>
        createRoot(document.getElementById('root')).render(
            <>
                <TopBar enabledPanels={['map', 'inventory', 'missions', 'reference']} current={noGame ? null : 'map'}
                    tabsDisabled={noGame} onSelect={noop} onOpenSettings={noop} needsCount={0} logo={null}
                    tabIconSrc={() => (pictures ? PICTURE : null)} titles={{}} guides={guides} onAddGuide={noop} />
                <HostSwitchToast state={{ kind: 'offer', names: ['mabel.local'] }} popUpOpen={false}
                    onCheck={noop} onDismiss={noop} inline />
                <RebuildStrip gameId="a-game" title="A game" version="1.0.0" mayChange onOpen={noop} store={store} />
            </>,
        ),
    );
};
`;
/* one guide's tab, drawn as its site's first letter: with a second, a phone's row scrolls and cuts it */
const GUIDES = [
    { id: 'atlas', name: 'Atlas', url: 'https://atlas.test/', frame: 'allowed', icon: false },
];
const VARIANTS = [
    { name: 'icons', pictures: false, noGame: false, guides: [] },
    { name: 'pictures', pictures: true, noGame: false, guides: [] },
    { name: 'guide', pictures: false, noGame: false, guides: GUIDES },
    { name: 'no-game', pictures: false, noGame: true, guides: [] },
];
/* four tabs, the "+", the cog and each strip's × */
const BUTTONS = 8;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'header-signs.tsx' },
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

/* runs in the page: where the pixels that aren't the background reach, in each box given (CSS px) */
async function inkMiddles([shot, boxes]) {
    const image = new window.Image();
    image.src = shot;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const scale = image.width / window.innerWidth;
    /* inside the button's border and rounded corners */
    const inset = 6;
    return boxes.map(box => {
        const left = Math.round((box.left + inset) * scale);
        const top = Math.round((box.top + inset) * scale);
        const wide = Math.round((box.width - inset * 2) * scale);
        const high = Math.round((box.height - inset * 2) * scale);
        const { data } = context.getImageData(left, top, wide, high);
        const rows = [];
        const columns = [];
        for (let at = 0; at < data.length; at += 4) {
            const apart = [0, 1, 2].reduce(
                (sum, part) => sum + Math.abs(data[at + part] - data[part]),
                0,
            );
            if (apart < 60) continue;
            rows.push(Math.floor(at / 4 / wide));
            columns.push((at / 4) % wide);
        }
        const middle = (list, from) =>
            (from + (Math.min(...list) + Math.max(...list) + 1) / 2) / scale;
        return rows.length === 0 ? null : { x: middle(columns, left), y: middle(rows, top) };
    });
}

/* runs in the page */
const fontLoaded = () =>
    [...document.fonts].some(
        font => font.family.includes('Plus Jakarta Sans') && font.status === 'loaded',
    );

/* runs in the page */
const buttonsOf = () =>
    [
        ...document.querySelectorAll(
            '.fm-tab, [data-add-guide], .fm-topbar-cog, .host-switch-close',
        ),
    ].map(button => {
        const box = button.getBoundingClientRect();
        return {
            name: button.getAttribute('aria-label'),
            left: box.left,
            top: box.top,
            width: box.width,
            height: box.height,
        };
    });

function judge(at, { buttons, signs, wanted }, ok) {
    const signOf = name => signs[buttons.findIndex(button => button.name === name)];
    const plus = signOf('Add a guide');
    for (const [index, button] of buttons.entries()) {
        const sign = signs[index];
        if (!sign) {
            ok(false, `${at}: nothing is drawn in "${button.name}"`);
            continue;
        }
        const off = sign.y - (button.top + button.height / 2);
        const side = sign.x - (button.left + button.width / 2);
        console.log(`  ${at}, "${button.name}": ${off.toFixed(1)} down, ${side.toFixed(1)} right`);
        ok(
            Math.abs(off) <= LEVEL_PX && Math.abs(side) <= LEVEL_PX,
            `${at}: the sign of "${button.name}" is ${off.toFixed(1)} px down and ${side.toFixed(1)} px right of its button's middle (SHELL-82)`,
        );
        if (plus && button.name !== 'Dismiss')
            ok(
                Math.abs(plus.y - sign.y) <= LEVEL_PX,
                `${at}: the "+" stands ${(plus.y - sign.y).toFixed(1)} px lower than "${button.name}" (SHELL-82)`,
            );
    }
    /* fewer, and something here measured nothing */
    ok(buttons.length === wanted, `${at}: ${buttons.length} buttons to measure, wanted ${wanted}`);
}

async function openPage(browser, win, sheet) {
    const page = await browser.newPage({
        viewport: { width: win.width, height: win.height },
        deviceScaleFactor: SCALE,
    });
    await page.route(`${ORIGIN}/**`, route => {
        const { pathname } = new URL(route.request().url());
        if (pathname.startsWith('/fonts/'))
            return route.fulfill({ path: path.join(FONTS, path.basename(pathname)) });
        const body = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/fonts/fonts.css"><style>${sheet}</style></head><body></body></html>`;
        return route.fulfill({ contentType: 'text/html', body });
    });
    await page.goto(`${ORIGIN}/`);
    return page;
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const live = await script();
    const failures = [];
    const ok = (cond, msg) => cond || failures.push(msg);
    fs.mkdirSync(OUT, { recursive: true });
    for (const [engine, launch] of ENGINES) {
        const browser = await launch();
        try {
            for (const win of WINDOWS) {
                const page = await openPage(browser, win, sheet);
                await page.addScriptTag({ content: live });
                for (const variant of VARIANTS) {
                    await page.evaluate(wanted => window.mount(wanted), variant);
                    await page.evaluate(() => document.fonts.ready.then(() => undefined));
                    await page.waitForTimeout(200);
                    const at = `${engine}, ${win.name}, ${variant.name}`;
                    const shot = await page.screenshot({
                        path: path.join(
                            OUT,
                            `header-signs-${engine}-${win.name}-${variant.name}.png`,
                        ),
                    });
                    /* in another font a typed sign stands elsewhere: a "+" 4 px low passed here in one */
                    ok(await page.evaluate(fontLoaded), `${at}: the app's own font isn't loaded`);
                    const buttons = await page.evaluate(buttonsOf);
                    const src = `data:image/png;base64,${shot.toString('base64')}`;
                    const signs = await page.evaluate(inkMiddles, [src, buttons]);
                    judge(at, { buttons, signs, wanted: BUTTONS + variant.guides.length }, ok);
                }
                await page.close();
            }
        } finally {
            await browser.close();
        }
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-header-signs: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        "ui-check-header-signs: every sign in the header stands in its button's middle, and the + is level with the tabs and the cog",
    );
}

await main();
