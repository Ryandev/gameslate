#!/usr/bin/env node
/*
 * Offline check, in the real built CSS and a real browser, at a phone (390 x 844) and an iPad
 * (820 x 1180), of the enemy tile's tick (docs/specs/quest.md, QUEST-93, QUEST-95): the tick or
 * ring, and the unknown mark, sit in the picture's top right corner at every width, the name is
 * centred on its own line, and the mark has a fill of its own so it reads over a light picture and
 * a dark one. The real ActorSection is drawn over two made-up pictures, one light and one dark
 * (the demo builds no game art). Two more lists are drawn over made-up creatures: one whose every
 * enemy is opened by the story (QUEST-103), which has no mark, no grey picture and no count, and a
 * mixed one, whose count and marks are of those that can be met (QUEST-104). A third has bosses that are
 * absent until they may be named (QUEST-108). Pictures go to --out (default: the system temp folder), named
 * tile-tick-<label>-<phone|ipad>.png, `-named`, `-mixed` or `-absent` before the size for the others, the
 * label `after` unless `--label before`; `--before` only
 * takes the pictures and asserts nothing. No baseline is read or written.
 * Run `yarn build:web` first.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const arg = name => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : undefined;
};
const OUT = arg('--out') ?? os.tmpdir();
const LABEL = arg('--label') ?? 'after';
const ONLY_PICTURES = process.argv.includes('--before');
const WINDOWS = [
    { name: 'phone', width: 390, height: 844, scale: 0.7, inset: 6 },
    { name: 'ipad', width: 820, height: 1180, scale: 1, inset: 8 },
];
const SLACK = 1.5;

/** A plain opaque square PNG of one colour with a diagonal stripe of another. */
function png(px, base, stripe) {
    const crc = buf => {
        let c = ~0;
        for (const b of buf) {
            c ^= b;
            for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
        }
        return ~c >>> 0;
    };
    const chunk = (type, data) => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(data.length);
        const body = Buffer.concat([Buffer.from(type), data]);
        const sum = Buffer.alloc(4);
        sum.writeUInt32BE(crc(body));
        return Buffer.concat([len, body, sum]);
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(px, 0);
    head.writeUInt32BE(px, 4);
    head.set([8, 2, 0, 0, 0], 8);
    const rows = [];
    for (let y = 0; y < px; y++) {
        const row = Buffer.alloc(1 + px * 3);
        for (let x = 0; x < px; x++) {
            const on = Math.abs(x - y) < px / 8;
            row.set(on ? stripe : base, 1 + x * 3);
        }
        rows.push(row);
    }
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', head),
        chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}
const dataUrl = buf => `data:image/png;base64,${buf.toString('base64')}`;
const PICTURES = {
    light: dataUrl(png(128, [246, 244, 236], [226, 220, 200])),
    dark: dataUrl(png(128, [18, 20, 30], [48, 52, 70])),
};

/** A made-up creature: a round body of one colour with eyes, ears or horns. */
const creature = (body, top) =>
    `data:image/svg+xml;base64,${Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="${top}" fill="${body}"/><ellipse cx="32" cy="38" rx="21" ry="19" fill="${body}"/><circle cx="25" cy="34" r="4" fill="#fff"/><circle cx="39" cy="34" r="4" fill="#fff"/><circle cx="26" cy="35" r="2" fill="#111"/><circle cx="38" cy="35" r="2" fill="#111"/><path d="M24 46q8 6 16 0" stroke="#111" stroke-width="2" fill="none"/></svg>`,
    ).toString('base64')}`;
const EARS = 'M14 30 16 8 30 22zM50 30 48 8 34 22z';
const HORNS = 'M18 26Q6 20 10 6 16 16 26 20zM46 26Q58 20 54 6 48 16 38 20z';
Object.assign(PICTURES, {
    crab: creature('#d9573f', HORNS),
    wolf: creature('#7d8fa8', EARS),
    moth: creature('#c9a13b', EARS),
    slime: creature('#4fa36a', 'M32 8 42 26H22z'),
    ogre: creature('#8a63b5', HORNS),
    newt: creature('#3f9fb8', 'M32 10 38 24H26z'),
});

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ActorSection } from './packages/web/src/widgets/ActorSection.tsx';
import { SpoilersProvider } from './packages/web/src/widgets/Spoilers.tsx';
import { buildSpoilerScope } from './packages/web/src/spoilers/spoiler-scope.ts';

const PICS = ${JSON.stringify(PICTURES)};
/* light and dark pictures; the first four are seen (a tick), Owl is tracked and not yet seen (the ring), the last two are not tracked (the unknown mark) */
const NOTES = {
    ant: { name: 'Ant', hp: 3, picture: 'light', seenWhen: { flag: 'ant' } },
    bee: { name: 'Bee', hp: 3, picture: 'dark', seenWhen: { flag: 'bee' } },
    merman: { name: 'Merman', hp: 3, picture: 'light', seenWhen: { flag: 'merman' } },
    imp: { name: 'Long Named Imp', hp: 3, picture: 'dark', seenWhen: { flag: 'imp' } },
    owl: { name: 'Owl', hp: 3, picture: 'light', seenWhen: { flag: 'owl' } },
    cat: { name: 'Cat', hp: 3, picture: 'light' },
    dog: { name: 'Dog', hp: 3, picture: 'dark' },
};
const flags = { ant: true, bee: true, merman: true, imp: true, owl: false, shore: true, peak: false };
const told = (name, picture, flag) => ({ name, hp: 3, picture, where: ['The shore'], namedWhen: { flag } });
const met = (name, picture, flag) => ({ name, hp: 3, picture, seenWhen: { flag } });
const boss = facts => ({ ...facts, absentUntilNamed: true });
const LISTS = {
    tick: { level: 'all', notes: NOTES },
    named: { level: 'left', notes: {
        crab: told('Tide Crab', 'crab', 'shore'), wolf: told('Dune Wolf', 'wolf', 'shore'),
        moth: told('Lamp Moth', 'moth', 'shore'), slime: told('Moss Slime', 'slime', 'shore'),
        ogre: told('Peak Ogre', 'ogre', 'peak'), newt: told('Reed Newt', 'newt', 'shore') } },
    mixed: { level: 'left', notes: {
        crab: told('Tide Crab', 'crab', 'shore'), wolf: met('Dune Wolf', 'wolf', 'ant'),
        moth: told('Lamp Moth', 'moth', 'shore'), slime: met('Moss Slime', 'slime', 'bee'),
        ogre: met('Peak Ogre', 'ogre', 'owl'), newt: told('Reed Newt', 'newt', 'peak') } },
    absent: { level: 'left', notes: {
        crab: told('Tide Crab', 'crab', 'shore'), ogre: boss(told('Peak Ogre', 'ogre', 'peak')),
        wolf: met('Dune Wolf', 'wolf', 'ant'), newt: boss(met('Reed Newt', 'newt', 'owl')),
        slime: met('Moss Slime', 'slime', 'owl'), moth: boss(told('Lamp Moth', 'moth', 'shore')) } },
};
window.mount = list => {
    const { level, notes } = LISTS[list];
    const scope = buildSpoilerScope({ level, reveals: [], catalogue: undefined, state: null, manifest: null, visited: new Set(), here: undefined });
    document.body.innerHTML = '<div id="root" style="padding:12px"></div>';
    flushSync(() =>
        createRoot(document.getElementById('root')).render(
            <SpoilersProvider value={{ scope, reveal: () => {} }}>
                <ActorSection section={{ id: 'enemies', title: 'Enemies' }} notes={notes}
                    state={{ gameId: 'g', locationId: null, flags, inventory: [], position: null }}
                    open onToggle={() => {}} pictureSrc={p => (p ? PICS[p] : null)} />
            </SpoilersProvider>,
        ),
    );
};
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'tile-tick.tsx' },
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

/** Each tile's mark, name and box, in the page. */
const measure = () =>
    [...document.querySelectorAll('.actor-tile')].map(tile => {
        const box = el => {
            const r = el.getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width };
        };
        const mark = tile.querySelector('.guide-mark, .unknown-mark');
        const name = tile.querySelector('.actor-tile-name');
        const btn = tile.querySelector('.actor-tile-btn');
        const pic = tile.querySelector('.actor-tile-pic');
        const ms = mark ? window.getComputedStyle(mark) : null;
        return {
            text: name?.textContent ?? '',
            tile: box(btn),
            pic: pic ? box(pic) : null,
            mark: mark ? box(mark) : null,
            name: name ? box(name) : null,
            fill: ms ? ms.backgroundColor : null,
            transform: ms ? ms.transform : null,
            kind: mark?.className ?? null,
        };
    });

/** What the heading counts, and each named tile's mark and picture, in the page. */
const measureList = () => ({
    badge: document.querySelector('.ref-acc-badge')?.textContent ?? null,
    untracked: document.querySelectorAll('.ref-acc-head .unknown-mark').length,
    heldBack: document.querySelectorAll('.actor-tile-blank.is-unseen').length,
    tiles: [...document.querySelectorAll('.actor-tile')]
        .filter(tile => tile.querySelector('.actor-tile-name'))
        .map(tile => {
            const style = window.getComputedStyle(tile.querySelector('.actor-tile-pic'));
            const mark = tile.querySelector('.guide-mark, .unknown-mark');
            return [
                tile.querySelector('.actor-tile-name').textContent,
                mark?.getAttribute('aria-label') ?? 'no mark',
                `${style.filter} ${style.opacity} ${style.borderTopStyle}`,
            ];
        }),
});
const IN_COLOUR = 'none 1 solid';
const plain = name => [name, 'no mark', IN_COLOUR];
/* QUEST-103, QUEST-104: what each of the two lists must say */
const WANTED = {
    named: {
        badge: null,
        untracked: 0,
        heldBack: 1,
        tiles: ['Tide Crab', 'Dune Wolf', 'Lamp Moth', 'Moss Slime', 'Reed Newt'].map(plain),
    },
    mixed: {
        badge: '2/3',
        untracked: 0,
        heldBack: 2,
        tiles: [
            plain('Tide Crab'),
            ['Dune Wolf', 'Met', IN_COLOUR],
            plain('Lamp Moth'),
            ['Moss Slime', 'Met', IN_COLOUR],
        ],
    },
    /* QUEST-108: two bosses nobody may name are not there, and the third is */
    absent: {
        badge: '1/2',
        untracked: 0,
        heldBack: 1,
        tiles: [plain('Tide Crab'), ['Dune Wolf', 'Met', IN_COLOUR], plain('Lamp Moth')],
    },
};

const alphaOf = rgb => {
    const m = /rgba?\(([^)]+)\)/.exec(rgb ?? '');
    if (!m) return 0;
    const parts = m[1].split(',').map(s => parseFloat(s));
    return parts.length === 4 ? parts[3] : 1;
};

function judge(win, tiles, ok) {
    ok(tiles.length === 7, `${win.name}: ${tiles.length} tiles drawn, wanted 7`);
    for (const t of tiles) {
        const { mark, tile, name } = t;
        if (!mark || !name) {
            ok(false, `${win.name} "${t.text}": no mark or no name`);
            continue;
        }
        /* the mark's visible box (a scale is about its top right corner) sits in the corner */
        ok(
            Math.abs(tile.right - mark.right - win.inset - 1) <= SLACK + 1,
            `${win.name} "${t.text}": the mark is ${tile.right - mark.right}px from the right, wanted ${win.inset + 1}`,
        );
        ok(
            Math.abs(mark.top - tile.top - win.inset - 1) <= SLACK + 1,
            `${win.name} "${t.text}": the mark is ${mark.top - tile.top}px from the top, wanted ${win.inset + 1}`,
        );
        /* the name is centred on its own line: the mark is not beside it */
        const centre = (name.left + name.right) / 2;
        ok(
            Math.abs(centre - (tile.left + tile.right) / 2) <= SLACK + 1,
            `${win.name} "${t.text}": the name is not centred in the tile`,
        );
        ok(
            mark.bottom <= (t.pic?.bottom ?? tile.bottom),
            `${win.name} "${t.text}": the mark is below the picture`,
        );
        /* full size on the wide tile: the scaled phone mark is 0.7 of it */
        const size = mark.width;
        t.size = size;
    }
    const full = tiles.find(t => t.mark && t.kind?.includes('guide-mark'));
    if (full?.mark)
        ok(
            win.scale === 1 ? full.mark.width >= 20 : full.mark.width < 20,
            `${win.name}: the tick is ${full.mark.width}px wide, wanted ${win.scale === 1 ? 'full size (22)' : 'small'}`,
        );
    /* a fill of its own, so it reads over a light picture and a dark one: the tick, the not-done
     * ring and the unknown mark alike */
    ok(
        tiles.some(t => t.kind?.includes('is-not_done')),
        `${win.name}: no not-done ring was drawn, so the ring's fill is not measured`,
    );
    for (const t of tiles)
        ok(
            alphaOf(t.fill) === 1,
            `${win.name} "${t.text}": the mark has no solid fill (${t.fill})`,
        );
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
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
            await page.route('http://tile.test/', r =>
                r.fulfill({
                    status: 200,
                    contentType: 'text/html',
                    body: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                }),
            );
            await page.goto('http://tile.test/');
            await page.addScriptTag({ content: live });
            await page.evaluate(() => window.mount('tick'));
            await page.waitForTimeout(200);
            const tiles = await page.evaluate(measure);
            await page.screenshot({ path: path.join(OUT, `tile-tick-${LABEL}-${win.name}.png`) });
            if (!ONLY_PICTURES) judge(win, tiles, ok);
            for (const [list, wanted] of Object.entries(WANTED)) {
                await page.evaluate(name => window.mount(name), list);
                await page.waitForTimeout(200);
                const drawn = JSON.stringify(await page.evaluate(measureList));
                await page.screenshot({
                    path: path.join(OUT, `tile-tick-${LABEL}-${list}-${win.name}.png`),
                });
                ok(
                    ONLY_PICTURES || drawn === JSON.stringify(wanted),
                    `${win.name}: the ${list} list drew ${drawn}, wanted ${JSON.stringify(wanted)}`,
                );
            }
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-tile-tick: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        'ui-check-tile-tick: the tick sits in the top right corner of every tile that can be met and on no other, at phone and iPad size',
    );
}

await main();
