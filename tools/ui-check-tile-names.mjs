#!/usr/bin/env node
/*
 * Offline check of the names under small pictures (QUEST-107), in Chromium and WebKit, in the real
 * built CSS, at two phone widths and an iPad's. The real grid and the real name of a slot are drawn
 * with made-up names of each awkward kind. A line may end at a space, at a hyphen or before a
 * capital inside a word; letters get smaller first, and never below the limit. In the smallest letters
 * a word may still break: in a slot, and with names of your own. No made-up name may in a grid.
 *
 * Run `yarn build:web` first. `--names <file>` (one name a line) tries other names, such as a
 * game's own from the player's PC; `--out <folder>` keeps pictures; `--before` judges nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = name => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : undefined;
};
const OUT = arg('--out');
const NAMES_FILE = arg('--names');
const ONLY_PICTURES = process.argv.includes('--before');
const PHONES = [360, 390];
const WIDTHS = [...PHONES, 820];
const SMALLEST_PX = 8;

const MADE_UP = [
    'Woodgrinder',
    'ShadowHound',
    'Elder McWarden',
    'Half-Lanternfish',
    'Lanternfish·Bailiff',
    'Lanternfish(Upper)',
    'GloomwardenKnight',
    'Reed Newt',
    'Moss',
];
const NAMES = NAMES_FILE
    ? fs
          .readFileSync(NAMES_FILE, 'utf8')
          .split('\n')
          .filter(line => line.trim() !== '')
    : MADE_UP;

/* In a remote demo the PC has no WebKit, and the laptop's takes one client, the demo (REMOTE-12) */
const ENGINES = [
    ['chromium', () => chromium.launch()],
    ...(process.env[WEBKIT_PATH_ENV] ? [] : [['webkit', () => launchWebkit(webkit)]]),
];

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { PictureGrid } from './packages/web/src/widgets/PictureGrid.tsx';
import { SlotName } from './packages/web/src/widgets/ReferenceSlots.tsx';

const NAMES = ${JSON.stringify(NAMES)};
window.mount = () => {
    document.body.innerHTML = '<div id="root" style="padding:24px"></div>';
    flushSync(() =>
        createRoot(document.getElementById('root')).render(
            <>
                <PictureGrid
                    tiles={NAMES.map((name, i) => ({ key: String(i), dom: String(i), name, mark: 'done', picture: null }))}
                    openKey={null} onOpen={() => {}} showMark={false} details={() => null} />
                <div className="mm-mask-grid" style={{ marginTop: 24 }}>
                    {NAMES.map(name => (
                        <div className="slot-cell" key={name}>
                            <button type="button" className="mm-mask-slot is-owned" />
                            <SlotName title={name} />
                        </div>
                    ))}
                </div>
            </>,
        ),
    );
};
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'tile-names.tsx' },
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

/** Each name as the lines it is drawn in, with its letters' size, in the page. */
const measure = () =>
    [...document.querySelectorAll('.actor-tile-name, .slot-name')].map(el => {
        const letters = [];
        const walker = document.createTreeWalker(el, window.NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode())
            for (let at = 0; at < node.data.length; at++) {
                const range = document.createRange();
                range.setStart(node, at);
                range.setEnd(node, at + 1);
                letters.push({ letter: node.data[at], top: range.getBoundingClientRect().top });
            }
        const lines = [];
        let top = null;
        for (const { letter, top: letterTop } of letters) {
            /* a space that ends a line may have no box of its own */
            if (letter.trim() !== '' && (top === null || letterTop > top + 3)) {
                lines.push('');
                top = letterTop;
            }
            lines[lines.length - 1] += letter;
        }
        return {
            kind: el.className,
            lines,
            px: parseFloat(window.getComputedStyle(el).fontSize),
            isWide: el.scrollWidth > el.clientWidth + 1,
        };
    });

const mayBreak = (line, next) =>
    /[\s·-]$/.test(line) ||
    next.startsWith('(') ||
    (/\p{Ll}$/u.test(line) && /^\p{Lu}/u.test(next));
const isWhole = ({ lines }) => lines.every((line, i) => i === 0 || mayBreak(lines[i - 1], line));

/* the made-up names must really have met each rule, or a pass says nothing */
function judgeMet(where, drawn) {
    const tiles = drawn.filter(name => name.kind === 'actor-tile-name');
    const isDrawn = lines => tiles.some(name => name.lines.join('/') === lines);
    const sizes = tiles.map(name => name.px);
    return [
        [isDrawn('Gloomwarden/Knight'), 'no name went to a new line before its capital'],
        [
            tiles.some(name => /^Elder \/Mc/.test(name.lines.join('/'))),
            'a name with a space did not break there first',
        ],
        [Math.min(...sizes) < Math.max(...sizes), 'no name was drawn smaller'],
    ].flatMap(([isMet, problem]) => (isMet ? [] : [`${where}: ${problem}`]));
}

function judge(where, drawn) {
    const wrong = drawn
        .filter(name => {
            /* a slot is so small that a long word may still break, in its smallest letters only */
            const isLastResort =
                name.px === SMALLEST_PX && (NAMES_FILE || name.kind === 'slot-name');
            return (!isWhole(name) && !isLastResort) || name.isWide || name.px < SMALLEST_PX;
        })
        .map(name => `${where}: ${name.kind} drew "${name.lines.join(' / ')}" at ${name.px}px`);
    return drawn.length === NAMES.length * 2
        ? wrong
        : [...wrong, `${where}: ${drawn.length} names drawn, wanted ${NAMES.length * 2}`];
}

async function main() {
    const sheet = builtStylesheet(
        path.join(ROOT, 'packages/web/dist/assets'),
        path.join(ROOT, 'packages/web/src/styles.css'),
    );
    const live = await script();
    const failures = [];
    for (const [engine, launch] of ENGINES) {
        const browser = await launch();
        try {
            for (const width of WIDTHS) {
                const page = await browser.newPage({
                    viewport: { width, height: 844 },
                    deviceScaleFactor: 2,
                });
                await page.setContent(
                    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                );
                await page.addScriptTag({ content: live });
                await page.evaluate(() => window.mount());
                const drawn = await page.evaluate(measure);
                const where = `${engine} ${width}`;
                if (OUT)
                    await page.screenshot({
                        path: path.join(OUT, `tile-names-${engine}-${width}.png`),
                        fullPage: true,
                    });
                if (!ONLY_PICTURES) failures.push(...judge(where, drawn));
                if (!ONLY_PICTURES && !NAMES_FILE && PHONES.includes(width))
                    failures.push(...judgeMet(where, drawn));
                await page.close();
            }
        } finally {
            await browser.close();
        }
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-tile-names: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-tile-names: ${ENGINES.map(([engine]) => engine).join(' and ')}, ${NAMES.length} names, no word broken in its middle (QUEST-107)`,
    );
}

await main();
