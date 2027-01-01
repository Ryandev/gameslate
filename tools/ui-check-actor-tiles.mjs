#!/usr/bin/env node
/*
 * Offline check (docs/specs/quest.md, QUEST-102), in the real built CSS and a real browser at a
 * phone (390 px) and an iPad (820 px): in Ref's grid of enemies a picture never touches its tile's
 * frame. The real ActorSection draws a wide, a tall and a square picture (SVG stand-ins the size a
 * sprite sheet's cuts are: 160 x 80, 80 x 160, 100 x 100), and for each tile
 *  - the picture as drawn (the image fitted inside the frame) keeps at least 5% of the frame's
 *    width, and 3 px, clear of the frame's inner edge on every side it can (its long side);
 *  - the frame's own margin is 7% of its width on all four sides (within 0.5 px), and the frame
 *    never sticks out past its tile's content box (it once did, by its padding and border);
 * and the small picture beside an enemy's row (40 x 40 with 2 px) and the map card's picture (8 px)
 * are as before: the margin belongs to the grid's frame, not the picture.
 * Pictures go to --out (default: the system temp folder). No baseline is read or written. Run
 * `yarn build:web` first; --append-css FILE adds rules after the built ones (to prove the check
 * fails on the old CSS).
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
const cssAt = process.argv.indexOf('--append-css');
const APPENDED = cssAt > 0 ? fs.readFileSync(process.argv[cssAt + 1], 'utf8') : '';
const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 820, height: 1180 },
];
/* QUEST-102: the margin each side of the frame, a share of its width */
const SHARE = 0.07;
const MIN_SHARE = 0.05;
const MIN_PX = 3;

/* the long side of a picture is what reaches the frame; a square's both */
function gapsToCheck(tile) {
    if (tile.wide) return [tile.gapX];
    return tile.tall ? [tile.gapY] : [tile.gapX, tile.gapY];
}

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { scopeAt, underSpoilers } from './packages/web/src/testing/spoilers.tsx';
import { ActorSection } from './packages/web/src/widgets/ActorSection.tsx';

const svg = (w, h, fill) =>
    'data:image/svg+xml,' +
    encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '">' +
            '<rect width="100%" height="100%" fill="' + fill + '"/></svg>',
    );
const PICTURES = { wide: svg(160, 80, '#c33'), tall: svg(80, 160, '#3c3'), square: svg(100, 100, '#33c') };
const notes = Object.fromEntries(
    ['wide', 'tall', 'square', 'wide2', 'tall2', 'square2', 'wide3', 'tall3'].map(k => [
        k,
        { name: 'Enemy ' + k, picture: k.replace(/[0-9]/g, '') },
    ]),
);
const host = document.createElement('div');
host.style.cssText = 'padding:12px';
document.body.append(host);
flushSync(() =>
    createRoot(host).render(
        underSpoilers(
            <>
                <ActorSection
                    section={{ id: 'enemies', title: 'Enemies', namesSafe: true }}
                    notes={notes}
                    state={null}
                    open
                    onToggle={() => undefined}
                    pictureSrc={picture => PICTURES[picture]}
                />
                <img id="row-thumb" className="actor-thumb" src={PICTURES.square} alt="" />
                <img id="card-pic" className="actor-picture" src={PICTURES.square} alt="" />
            </>,
            scopeAt('all'),
        ),
    ),
);
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'actor-tiles.tsx' },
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

/** In the page: each tile's picture as drawn, and the two small pictures' own boxes. */
const measure = async () => {
    const imgs = [...document.querySelectorAll('.actor-tile .actor-tile-pic')];
    await Promise.all(imgs.map(i => i.decode()));
    const px = v => parseFloat(v);
    const tiles = imgs.map(img => {
        const r = img.getBoundingClientRect();
        const cs = window.getComputedStyle(img);
        /* the tile's content box: what the frame has to fit in */
        const tb = img.closest('.actor-tile-btn');
        const tr = tb.getBoundingClientRect();
        const tcs = window.getComputedStyle(tb);
        const room = {
            left: tr.left + px(tcs.borderLeftWidth) + px(tcs.paddingLeft),
            right: tr.right - px(tcs.borderRightWidth) - px(tcs.paddingRight),
        };
        const inner = {
            left: r.left + px(cs.borderLeftWidth),
            top: r.top + px(cs.borderTopWidth),
            right: r.right - px(cs.borderRightWidth),
            bottom: r.bottom - px(cs.borderBottomWidth),
        };
        const box = {
            left: inner.left + px(cs.paddingLeft),
            top: inner.top + px(cs.paddingTop),
            right: inner.right - px(cs.paddingRight),
            bottom: inner.bottom - px(cs.paddingBottom),
        };
        const bw = box.right - box.left;
        const bh = box.bottom - box.top;
        const k = Math.min(bw / img.naturalWidth, bh / img.naturalHeight);
        const w = img.naturalWidth * k;
        const h = img.naturalHeight * k;
        const cx = (box.left + box.right) / 2;
        const cy = (box.top + box.bottom) / 2;
        return {
            frame: r.width,
            natural: img.naturalWidth + 'x' + img.naturalHeight,
            pads: [cs.paddingLeft, cs.paddingRight, cs.paddingTop, cs.paddingBottom].map(px),
            over: Math.max(r.right - room.right, room.left - r.left),
            gapX: cx - w / 2 - inner.left,
            gapY: cy - h / 2 - inner.top,
            wide: img.naturalWidth > img.naturalHeight,
            tall: img.naturalHeight > img.naturalWidth,
        };
    });
    const small = id => {
        const el = document.getElementById(id);
        const r = el.getBoundingClientRect();
        const cs = window.getComputedStyle(el);
        return { w: r.width, h: r.height, pad: cs.paddingLeft };
    };
    return { tiles, rowThumb: small('row-thumb'), cardPic: small('card-pic') };
};

function judge(win, m, ok) {
    ok(m.tiles.length === 8, `${win}: ${m.tiles.length} tiles drawn, not 8`);
    for (const t of m.tiles) {
        for (const [i, side] of ['left', 'right', 'top', 'bottom'].entries())
            ok(
                Math.abs(t.pads[i] - SHARE * t.frame) <= 0.5,
                `${win}: QUEST-102 the ${side} margin of a ${Math.round(t.frame)} px frame is ${t.pads[i].toFixed(1)} px, not ${(SHARE * 100).toFixed(0)}% (${(SHARE * t.frame).toFixed(1)})`,
            );
        ok(
            t.over <= 0.5,
            `${win}: QUEST-102 a ${Math.round(t.frame)} px frame sticks out ${t.over.toFixed(1)} px past its tile`,
        );
        const need = Math.max(MIN_SHARE * t.frame, MIN_PX);
        const gaps = gapsToCheck(t);
        for (const g of gaps)
            ok(
                g >= need - 0.1,
                `${win}: QUEST-102 a ${t.natural} picture is ${g.toFixed(1)} px from its ${Math.round(t.frame)} px frame's edge, under ${need.toFixed(1)}`,
            );
    }
    ok(
        Math.abs(m.rowThumb.w - 40) < 0.5 && m.rowThumb.pad === '2px',
        `${win}: QUEST-102 the row's small picture is ${m.rowThumb.w} px with ${m.rowThumb.pad}, not 40 px with 2px`,
    );
    ok(
        m.cardPic.pad === '8px',
        `${win}: QUEST-102 the map card's picture has ${m.cardPic.pad} inside its frame, not 8px`,
    );
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS) + APPENDED;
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
            await page.route('http://tiles.test/', r =>
                r.fulfill({
                    status: 200,
                    contentType: 'text/html',
                    body: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                }),
            );
            await page.goto('http://tiles.test/');
            await page.addScriptTag({ content: live });
            const m = await page.evaluate(measure);
            judge(win.name, m, ok);
            await page.screenshot({ path: path.join(OUT, `actor-tiles-${win.name}.png`) });
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-actor-tiles: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log('ui-check-actor-tiles: a picture keeps clear of its tile frame, phone and iPad');
}

await main();
