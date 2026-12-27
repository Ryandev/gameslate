#!/usr/bin/env node
/*
 * Offline check of an objective's number in its gold square (docs/specs/map.md, MAP-513, MAP-517),
 * in the real built CSS: the real map pin and the real Missions row, mounted in a browser with the
 * app's own colours and again with a pale theme's. The two squares match in number, size, corners
 * and colours, and the number reads on the gold; the found tick leaves the number uncovered. A way
 * out keeps its door, the square on its corner off the door and the tick (MAP-516), where the
 * spread of numbers expects it (MAP-514). A two-digit number fits its square, on all three.
 * Run `yarn build:web` first, then `node tools/ui-check-number-squares.mjs`; --append-css FILE adds
 * rules after the built ones (to prove the check fails on a breakage).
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
const MIN_CONTRAST = 4.5;
/* how much of the door's picture the square on its corner may lie on */
const MAX_ON_DOOR = 0.2;
/* a theme with pale surfaces and dark ink, where the app's own is the reverse */
const PALE = `:root { --app-bg: #f7f4ec; --panel-bg: #fbf9f3; --map-bg: #efeadd; --surface: #ffffff;
    --surface-subtle: #f1ede2; --ink: #26231c; --ink-strong: #000000; --muted: #6b6558;
    --accent: #7a4fc9; --border: #cfc8b8; --border-strong: #9a927f; }`;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MapPinButton, pinNumber } from './packages/web/src/map/MapPins.tsx';
import { CORNER_NUMBER_PX } from './packages/web/src/map/numbered-pins.ts';
import { ObjectiveRow } from './packages/web/src/panels/MissionsPanel.tsx';
const noop = () => undefined;
window.CORNER_NUMBER_PX = CORNER_NUMBER_PX;
const lm = { id: 's', label: 'Secret', world: [0, 0, 0], kind: 'poi', requiresObjective: 'o' };
let root = null;
window.mountSquares = (found, number = '3') => {
    const obj = { id: 'o', label: 'Secret ' + number + ' of 12', completedByFlags: ['f'] };
    const host = document.getElementById('host');
    root?.unmount();
    root = createRoot(host);
    const state = { phase: 'in_stage', provenance: { source: 'ram', asOf: 0 }, locationId: 'l',
        position: null, objectives: {}, flags: { f: found } };
    flushSync(() => root.render(<>
        <div className="map-viewport" style={{ position: 'relative', width: 300, height: 200 }}>
            <MapPinButton lm={lm} label={obj.label} objective={pinNumber(lm, [obj])} kind="poi"
                left="50%" top="50%" tokenUrl={null} isSpotlighted={false} doneWord="Found"
                done={{ done: found, auto: found, manual: false }} onOpen={noop}
                glyph={{ glyph: 'secret', role: 'secret' }} />
            <MapPinButton lm={lm} label="5. Get away" kind="exit" left="20%" top="50%"
                objective={{ number: number === '3' ? '5' : number, words: 'Exit: Get away' }} tokenUrl={null}
                isSpotlighted={false} doneWord="Opened" onOpen={noop}
                done={{ done: found, auto: found, manual: false }}
                glyph={{ glyph: 'exit', role: 'place' }} />
        </div>
        <ObjectiveRow obj={obj} gameState={state} locationTitle="L" canPinBase isPinned={false}
            shuffled={false} sendSpotlight={noop} askCompanion={() => Promise.resolve()} />
    </>));
};
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'squares.tsx' },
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

/* in the page: how each square is drawn, and the number's own box against the tick's */
function measure() {
    const look = el => {
        if (!el) return null;
        const s = window.getComputedStyle(el);
        const box = el.getBoundingClientRect();
        return {
            number: el.firstChild?.textContent ?? '',
            look: {
                width: box.width,
                height: box.height,
                corners: s.borderRadius,
                gold: s.backgroundColor,
                ink: s.color,
                edge: s.borderColor,
                edgeWidth: s.borderTopWidth,
                font: `${s.fontSize} ${s.fontWeight}`,
            },
        };
    };
    const pin = document.querySelector('.map-landmark.kind-poi .number-square');
    const row = document.querySelector('.goal-item .number-square');
    const tick = pin?.querySelector('.token-done-pip')?.getBoundingClientRect();
    let covered = null;
    if (tick) {
        const range = document.createRange();
        range.selectNodeContents(pin.firstChild);
        const n = range.getBoundingClientRect();
        /* the digit is as wide as its box and about 0.72 em tall in the middle of it */
        const cap = 0.36 * parseFloat(window.getComputedStyle(pin).fontSize);
        const mid = (n.top + n.bottom) / 2;
        const wide = Math.min(n.right, tick.right) - Math.max(n.left, tick.left);
        const tall = Math.min(mid + cap, tick.bottom) - Math.max(mid - cap, tick.top);
        covered = Math.max(0, wide) * Math.max(0, tall);
    }
    /* the door's lines cross the middle of its picture: the square may lie on no more than an edge */
    const over = (a, b) =>
        Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
        Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const boxOf = sel => document.querySelector(`.kind-exit ${sel}`)?.getBoundingClientRect();
    const [corner, door, exitTick] = ['.number-square', 'svg', '.token-done-pip'].map(boxOf);
    const exit = corner &&
        door && {
            onDoor: over(corner, door) / (door.width * door.height),
            onTick: exitTick ? over(corner, exitTick) : 0,
            /* the number's centre from the pin's, which is where the spread puts it */
            offsets: ['left', 'top'].map((side, i) => {
                const size = i === 0 ? 'width' : 'height';
                const pinBox = document.querySelector('.kind-exit').getBoundingClientRect();
                return pinBox[side] + pinBox[size] / 2 - corner[side] - corner[size] / 2;
            }),
            expected: window.CORNER_NUMBER_PX,
            looks: window.getComputedStyle(document.querySelector('.kind-exit .number-square'))
                .backgroundColor,
        };
    /* what is drawn beside each square (MAP-515): the row's whole label is there for a screen reader */
    const words = [
        '.map-landmark.kind-poi .landmark-tag',
        '.goal-item-main > span:first-child',
    ].map(sel => document.querySelector(sel)?.textContent ?? null);
    return { pin: look(pin), row: look(row), covered, exit, words };
}

/* in the page: how far each square's number is from its edge's inside, the nearer side */
function numberRoom() {
    return [...document.querySelectorAll('.number-square')].map(el => {
        const range = document.createRange();
        range.selectNodeContents(el.firstChild);
        const n = range.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        const edge = parseFloat(window.getComputedStyle(el).borderLeftWidth);
        return {
            number: el.firstChild.textContent,
            room: Math.min(n.left - box.left, box.right - n.right) - edge,
        };
    });
}

const channels = rgb => (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
const luminance = rgb => {
    const [r, g, b] = channels(rgb).map(c => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

function judge(theme, m, fail) {
    fail(m.pin && m.row, `${theme}: a square is missing (pin ${!!m.pin}, row ${!!m.row})`);
    if (!m.pin || !m.row) return;
    fail(m.pin.number === '3' && m.row.number === '3', `${theme}: the numbers are not both 3`);
    for (const key of Object.keys(m.pin.look))
        fail(
            m.pin.look[key] === m.row.look[key],
            `${theme}: ${key} differs: pin ${m.pin.look[key]}, row ${m.row.look[key]}`,
        );
    fail(
        m.words.every(w => w === 'Secret'),
        `${theme}: MAP-515: beside the squares are ${JSON.stringify(m.words)}, not "Secret"`,
    );
    const { width, height, corners, gold, ink } = m.pin.look;
    fail(width === height, `${theme}: ${width} by ${height} is no square`);
    fail(parseFloat(corners) < width / 3, `${theme}: corners of ${corners} read as a circle`);
    const c = contrast(gold, ink);
    fail(c >= MIN_CONTRAST, `${theme}: the number is ${c.toFixed(2)}:1 on the gold`);
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const live = await script();
    const failures = [];
    const fail = (ok, msg) => ok || failures.push(msg);
    const looks = [];
    const browser = await chromium.launch();
    try {
        for (const [theme, css] of [
            ['own colours', ''],
            ['pale theme', PALE],
        ]) {
            const page = await browser.newPage({ viewport: VIEWPORT });
            await page.setContent(
                `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}${css}${APPENDED}</style></head><body><div id="host"></div></body></html>`,
            );
            await page.addScriptTag({ content: live });
            /* MAP-513 */
            await page.evaluate(() => window.mountSquares(false));
            const open = await page.evaluate(measure);
            judge(theme, open, fail);
            looks.push(JSON.stringify(open.pin?.look));
            /* MAP-517 */
            await page.evaluate(() => window.mountSquares(true));
            const found = await page.evaluate(measure);
            fail(found.covered !== null, `${theme}: a found pin has no tick`);
            /* MAP-516 */
            fail(found.exit, `${theme}: a way out has no door or no square`);
            fail(found.exit?.onDoor < MAX_ON_DOOR, `${theme}: the square hides the door`);
            fail(found.exit?.onTick === 0, `${theme}: the square lies on the exit's tick`);
            fail(found.exit?.looks === open.pin?.look.gold, `${theme}: the exit's gold differs`);
            fail(found.covered === 0, `${theme}: the tick covers ${found.covered} px² of the 3`);
            fail(
                found.exit?.offsets.every(o => Math.abs(o - found.exit.expected) < 1),
                `${theme}: the exit's number is ${found.exit?.offsets} px off its pin's centre, not ${found.exit?.expected}`,
            );
            await page.evaluate(() => window.mountSquares(false, '10'));
            const rooms = await page.evaluate(numberRoom);
            fail(rooms.length === 3, `${theme}: ${rooms.length} squares with a 10, not 3`);
            for (const r of rooms)
                fail(r.number === '10' && r.room >= 0, `${theme}: a ${r.number} has ${r.room} px`);
            await page.close();
        }
    } finally {
        await browser.close();
    }
    fail(new Set(looks).size === 1, `the square changes with the theme: ${looks.join(' / ')}`);
    if (failures.length > 0) {
        console.error(
            `ui-check-number-squares: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        'ui-check-number-squares: the pin and the row draw one square, in two themes (MAP-513), the tick leaves the number clear (MAP-517), and a way out keeps its door (MAP-516)',
    );
}

await main();
