#!/usr/bin/env node
/*
 * Offline check of the Map's tabs for another place (docs/specs/map.md, MAP-489, MAP-310), at a
 * phone (390 px) in the real built CSS: the real MapTopBar, mounted in a browser, with the tabs
 * '1F', '1F', 'B1' and the place's name. At every width of the last name, letter by letter, the
 * row is either one line of tabs whose text is whole and whose last tab stops short of the buttons
 * beside it, or it is the dropdown; never a tab cut against a button (#781).
 * Run `yarn build:web` first, then `node tools/ui-check-map-tabs.mjs`; --append-css FILE adds
 * rules after the built ones (to prove the check fails on the old rules).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const appendAt = process.argv.indexOf('--append-css');
const APPENDED = appendAt > 0 ? fs.readFileSync(process.argv[appendAt + 1], 'utf8') : '';
const VIEWPORT = { width: 390, height: 844 };
/* a rounding of a sub-pixel is not a cut */
const SLACK = 0.5;
const NAMES = ['1F', '1F', 'B1'];
const LAST = 'Zora Cape and the Great Bay Coast of Termina Field';

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MapTopBar } from './packages/web/src/map/MapChrome.tsx';
const noop = () => undefined;
let root = null;
window.mountTabs = (names, title) => {
    const host = document.getElementById('host');
    root?.unmount();
    root = createRoot(host);
    const tabs = names.map((label, i) => ({ id: 't' + i, label }));
    flushSync(() => root.render(
        <div className="fm-map-panel"><div className="map-stage">
            <MapTopBar floors={[]} activeFloorId="a" onSelectFloor={noop} noteActive={false} onNote={noop}
                nudgeActive={false} onNudge={noop} optionsOpen={false} onToggleOptions={noop}
                place={{ title, viewed: { tabs, onPick: noop } }} />
        </div></div>,
    ));
};
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'map-tabs.tsx' },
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

/* in the page: the tabs' text against their boxes, the last tab against the buttons beside it */
function measure() {
    const box = el => el.getBoundingClientRect();
    const select = document.querySelector('.map-floors .fl-select');
    const space = document.querySelector('.map-floors');
    const tabs = [...document.querySelectorAll('.seg-viewed [role=tab]')];
    const buttons = [
        ...document.querySelectorAll('.panel-tools button, .panel-tools [role=button]'),
    ];
    return {
        select: select ? { w: box(select).width, right: box(select).right } : null,
        spaceRight: space ? box(space).right : null,
        tabs: tabs.map(el => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return {
                text: el.textContent,
                textW: range.getBoundingClientRect().width,
                boxW: box(el).width,
                left: box(el).left,
                right: box(el).right,
                clipped: el.scrollWidth > el.clientWidth + 0.5,
            };
        }),
        row: tabs.length ? box(tabs[0].parentElement).right : null,
        toolsLeft: buttons.length ? Math.min(...buttons.map(b => box(b).left)) : null,
        tools: buttons.length,
        viewport: window.innerWidth,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
}

function judge(label, m, fail) {
    fail(m.tools > 0, `${label}: the check found no buttons beside the tabs`);
    if (m.select) {
        fail(m.tabs.length === 0, `${label}: a dropdown and tabs both`);
        fail(m.select.right <= m.toolsLeft + SLACK, `${label}: the dropdown reaches the buttons`);
        return;
    }
    fail(m.tabs.length === NAMES.length + 1, `${label}: ${m.tabs.length} tabs, not the four`);
    for (const t of m.tabs) {
        fail(!t.clipped, `${label}: the tab "${t.text}" is cut`);
        fail(t.textW <= t.boxW + SLACK, `${label}: the text of "${t.text}" is wider than its tab`);
        fail(t.right <= m.toolsLeft + SLACK, `${label}: the tab "${t.text}" reaches the buttons`);
        fail(t.right <= m.spaceRight + SLACK, `${label}: the tab "${t.text}" leaves its room`);
    }
    fail(m.overflow <= 0, `${label}: the page overflows sideways`);
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS) + APPENDED;
    const live = await script();
    const failures = [];
    const fail = (ok, msg) => ok || failures.push(msg);
    let measured = 0;
    let dropdowns = 0;
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ viewport: VIEWPORT });
        await page.setContent(
            `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body><div id="host"></div></body></html>`,
        );
        await page.addScriptTag({ content: live });
        for (let n = 1; n <= LAST.length; n++) {
            const title = LAST.slice(0, n);
            await page.evaluate(([names, t]) => window.mountTabs(names, t), [NAMES, title]);
            await page.waitForTimeout(30);
            const m = await page.evaluate(measure);
            measured++;
            if (m.select) dropdowns++;
            judge(`"${title}"`, m, fail);
        }
        /* the picture's own four names */
        await page.evaluate(([names, t]) => window.mountTabs(names, t), [NAMES, 'Zora Cape']);
        await page.waitForTimeout(30);
        judge('"Zora Cape"', await page.evaluate(measure), fail);
        measured++;
    } finally {
        await browser.close();
    }
    fail(dropdowns > 0, 'the names never grew into the dropdown: the loop measured nothing');
    if (failures.length > 0) {
        console.error(
            `ui-check-map-tabs: ${failures.length} failures\n  ${failures.slice(0, 12).join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-map-tabs: ${measured} widths of the last tab at 390 px, each one line of whole tabs or the dropdown (MAP-489)`,
    );
}

await main();
