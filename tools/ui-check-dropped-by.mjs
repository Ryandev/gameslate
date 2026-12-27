#!/usr/bin/env node
/*
 * Offline check (docs/specs/items.md, ITEMS-96), in the real built CSS and a real browser at 320,
 * 390 and 820 px wide: an item's "Dropped by" line reads as a tidy wrapped list. The real FactLines
 * and DroppedByText draw five names and "and 3 more", and
 *  - no row of the line starts with a comma (a name keeps its comma in its own group);
 *  - each name is a button at least 44 px high, and no two buttons' touch areas overlap;
 *  - "and N more" is an item of its own in the same flow;
 *  - rows sit at most 48 px apart (the 44 px target and nothing more);
 *  - nothing overflows sideways.
 * Pictures go to --out (default: the system temp folder). No baseline is read or written. Run
 * `yarn build:web` first.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const at = process.argv.indexOf('--out');
const OUT = at > 0 ? process.argv[at + 1] : os.tmpdir();
/* --old-css: a stylesheet appended after the built one, to prove the check fails on the old rules */
const oldAt = process.argv.indexOf('--append-css');
const APPENDED = oldAt > 0 ? fs.readFileSync(process.argv[oldAt + 1], 'utf8') : '';
const WIDTHS = [320, 390, 820];
const TAP_PX = 44;
const MAX_ROW_PITCH = 48;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { FactLines } from './packages/web/src/widgets/FactLines.tsx';
import { DroppedByText } from './packages/web/src/widgets/DroppedByLine.tsx';

const names = ['Stalfos', 'Poe Sisters', 'Wallmaster', 'Dead Hand', 'Big Octorok'].map(name => ({
    key: name,
    name,
}));
const line = { kind: 'names', names, more: 3 };
const host = document.createElement('div');
host.style.cssText = 'padding:12px';
document.body.append(host);
flushSync(() =>
    createRoot(host).render(
        <FactLines where="The vault." droppedBy={<DroppedByText line={line} show={() => undefined} />} />,
    ),
);
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'dropped-by.tsx' },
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

/** In the page: the line's items (its children), each measured, and the page's own width. */
const measure = () => {
    const dd = document.querySelector('.fact.is-droppedBy');
    const box = el => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height };
    };
    const items = [...dd.children].map(el => ({
        text: el.textContent.trim(),
        ...box(el),
        button: el.matches('button') ? box(el) : null,
    }));
    const buttons = [...dd.querySelectorAll('button')].map(b => {
        const r = b.getBoundingClientRect();
        const cx = (r.left + r.right) / 2;
        const cy = (r.top + r.bottom) / 2;
        const h = Math.max(r.height, 44);
        const w = Math.max(r.width, 44);
        return {
            top: cy - h / 2,
            bottom: cy + h / 2,
            left: cx - w / 2,
            right: cx + w / 2,
            h: r.height,
        };
    });
    return {
        items,
        buttons,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        ddOverflow: dd.scrollWidth - dd.clientWidth,
    };
};

/** The rows of `items`: the items sharing a top (within 3 px), in order. */
function rowsOf(items) {
    const rows = [];
    for (const it of items) {
        const row = rows.find(r => Math.abs(r.top - it.top) < 3);
        if (row) row.items.push(it);
        else rows.push({ top: it.top, items: [it] });
    }
    return rows;
}

const overlaps = (a, b) =>
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5;

function judge(width, m, ok) {
    const rows = rowsOf(m.items);
    for (const row of rows)
        ok(!/^[,.;]/.test(row.items[0].text), `${width}: a row starts with "${row.items[0].text}"`);
    for (const b of m.buttons)
        ok(b.h >= TAP_PX - 0.5, `${width}: ITEMS-96 a name is ${Math.round(b.h)} px high`);
    for (let i = 0; i < m.buttons.length; i++)
        for (let j = i + 1; j < m.buttons.length; j++)
            ok(
                !overlaps(m.buttons[i], m.buttons[j]),
                `${width}: ITEMS-96 touch areas ${i} and ${j} overlap`,
            );
    ok(
        m.items.some(it => /^and 3 more$/.test(it.text)),
        `${width}: ITEMS-96 "and 3 more" is not an item of its own (${m.items.map(i => i.text).join(' | ')})`,
    );
    for (let i = 1; i < rows.length; i++)
        ok(
            rows[i].top - rows[i - 1].top <= MAX_ROW_PITCH,
            `${width}: ITEMS-96 rows ${i - 1} and ${i} are ${Math.round(rows[i].top - rows[i - 1].top)} px apart`,
        );
    ok(m.overflow <= 0 && m.ddOverflow <= 0, `${width}: ITEMS-96 the line overflows sideways`);
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS) + APPENDED;
    const live = await script();
    const failures = [];
    const ok = (cond, msg) => cond || failures.push(msg);
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const width of WIDTHS) {
            const page = await browser.newPage({ viewport: { width, height: 700 } });
            await page.route('http://dropped.test/', r =>
                r.fulfill({
                    status: 200,
                    contentType: 'text/html',
                    body: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                }),
            );
            await page.goto('http://dropped.test/');
            await page.addScriptTag({ content: live });
            const m = await page.evaluate(measure);
            ok(m.items.length > 0, `${width}: the line drew nothing`);
            judge(width, m, ok);
            await page.screenshot({ path: path.join(OUT, `dropped-by-${width}.png`) });
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-dropped-by: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log('ui-check-dropped-by: the Dropped by line is a tidy list at 320, 390 and 820 px');
}

await main();
