/*
 * MAP-582 in the browser: a place none of whose floors shows anything yet says so in words, and the
 * words are what a player sees: nothing the map draws is on top of them, they cover no pin, place
 * name or door marker, and they lie inside the screen. The words once sat under
 * the map drawing's own full-size background and read as no words at all while every check found
 * the element (#1119), so this asks what is on top at the middle of the words (the way a finger
 * would meet it), not only that the words are there.
 *
 * The demo's Water Temple is made the empty place by hand: its map manifest is served through a
 * route with every cell of its drawing named by an `exploredWhen` that never holds, at the spoiler
 * level "Found". The drawing keeps its full-size background rectangle (the case that hid the words).
 * Run alone: `node tools/ui-check-map-no-map.mjs`; ui:demo runs it with the Map's other checks.
 */
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { closeRouted } from './close-routed.mjs';
import { reach, reachedBy } from './demo-reach.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { withRoom } from './demo-room.mjs';
import { openPanel } from './ui-check-nav.mjs';

export const NO_MAP_GAME = 'ship-of-harkinian';
const SIZES = [
    ['phone', { width: 390, height: 844 }],
    ['iPad', { width: 820, height: 1180 }],
];
const ENGINES = ['chrome', 'webkit'];
const WORDS = '.map-no-map-yet .empty-note';
/* the pins, the place names and the door markers of the Map, which the words may not cover */
const MARKS = '.map-landmark, .map-place-name';
const WAIT_MS = 10_000;
const where = (engine, size) => `${engine}, ${size}`;

/** The run's failures when, in a full run, an engine at a size never met the empty Map (MAP-582). */
export function mapNoMapUnreached(onlyGames, reached = reachedBy('map-no-map')) {
    if (onlyGames) return [];
    return ENGINES.flatMap(engine => SIZES.map(([size]) => where(engine, size)))
        .filter(at => !reached.has(at))
        .map(at => `ui-check-map-no-map never met the empty Map's words, ${at} (MAP-582)`);
}

/** Every path of a drawing is a cell of its own, so a held-back cell takes the whole drawing. */
const tagCells = svg => {
    let n = 0;
    return svg.replace(/<path (?![^>]*data-cell)/g, () => `<path data-cell="room${++n}" `);
};

/* in the page: what is on top at the middle of the words (their box made hittable: it takes no taps,
 * which elementFromPoint would skip over), which pins, place names and door markers the words'
 * box overlaps, and whether the words lie inside the viewport's width */
function measureWords([wordsSelector, marksSelector]) {
    const words = document.querySelector(wordsSelector);
    if (!words) return null;
    const holder = words.closest('.map-no-map-yet') ?? words;
    const saved = [holder.style.pointerEvents, words.style.pointerEvents];
    holder.style.pointerEvents = 'auto';
    words.style.pointerEvents = 'auto';
    const r = words.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    [holder.style.pointerEvents, words.style.pointerEvents] = saved;
    const marks = [...document.querySelectorAll(marksSelector)]
        .map(el => ({
            name: el.textContent?.trim() || el.className,
            box: el.getBoundingClientRect(),
        }))
        .filter(m => m.box.width > 0 && m.box.height > 0);
    const overlapped = marks
        .filter(
            ({ box }) =>
                box.left < r.right - 0.5 &&
                box.right > r.left + 0.5 &&
                box.top < r.bottom - 0.5 &&
                box.bottom > r.top + 0.5,
        )
        .map(m => m.name);
    return {
        text: words.textContent?.trim() ?? '',
        onTop: top !== null && holder.contains(top),
        topIs: top
            ? `${top.tagName.toLowerCase()} ${String(top.getAttribute('class') ?? '')}`.trim()
            : 'nothing',
        marks: marks.length,
        overlapped,
        inside: r.left >= -0.5 && r.right <= window.innerWidth + 0.5,
        box: `${Math.round(r.left)} to ${Math.round(r.right)} of ${window.innerWidth}`,
    };
}

export async function checkMapNoMap({ browser, engine, game, url, expect }) {
    if (game !== NO_MAP_GAME) return;
    for (const [size, viewport] of SIZES) {
        const at = `[${game}] the empty Map, ${engine}, ${size}`;
        const ctx = await (browser.raw ?? browser).newContext({ viewport });
        try {
            await seedSpoilers(ctx, spoilerPrefs([game], 'found'));
            const page = await ctx.newPage();
            await page.route(`**/local-assets/${game}/maps/*.svg`, async route => {
                const res = await route.fetch();
                await route.fulfill({ response: res, body: tagCells(await res.text()) });
            });
            await page.route(`**/local-assets/${game}/manifest.json`, async route => {
                const res = await route.fetch();
                const manifest = await res.json();
                for (const place of Object.values(manifest.locations))
                    for (const layer of place.map?.layers ?? []) {
                        const svg = tagCells(
                            await (
                                await fetch(new URL(`local-assets/${game}/${layer.svg}`, url))
                            ).text(),
                        );
                        const cells = new Set(
                            [...svg.matchAll(/data-cell="([^"]+)"/g)].map(m => m[1]),
                        );
                        layer.exploredWhen = Object.fromEntries(
                            [...cells].map(c => [c, { at: 'nowhere_at_all' }]),
                        );
                        delete layer.secretWhen;
                        delete layer.drawnWhen;
                    }
                await route.fulfill({ response: res, json: manifest });
            });
            await page.goto(url);
            await page.waitForSelector('[data-panel-tab]');
            await openPanel(page, 'Map');
            const met = await page
                .waitForSelector(WORDS, { timeout: WAIT_MS })
                .then(() => true)
                .catch(() => false);
            expect(
                game,
                met,
                `${at}: the place whose every floor is held back showed no words (MAP-582)`,
            );
            if (!met) continue;
            reach('map-no-map', where(engine, size));
            await page.waitForTimeout(500);
            const seen = await page.evaluate(measureWords, [WORDS, MARKS]);
            expect(
                game,
                seen?.onTop === true,
                `${at}: "${seen?.text}" has ${seen?.topIs} on top at its middle, not the words (MAP-582)`,
            );
            expect(
                game,
                seen !== null && seen.marks > 0,
                `${at}: no pin, place name or door marker was found to measure the words against (MAP-582)`,
            );
            expect(
                game,
                seen?.overlapped.length === 0,
                `${at}: the words cover ${seen?.overlapped.join(', ')} (MAP-582)`,
            );
            expect(
                game,
                seen?.inside === true,
                `${at}: the words run outside the screen (${seen?.box}) (MAP-582)`,
            );
        } finally {
            await closeRouted(ctx);
        }
    }
}

/* Run alone (not through yarn ui:demo): starts the demo game, runs both engines, exits 1 on a failure. */
async function main() {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const port = 4390 + Math.floor(Math.random() * 100);
    const demo = spawn(process.execPath, [path.join(root, 'tools/demo-session.mjs'), NO_MAP_GAME], {
        cwd: root,
        env: { ...process.env, MABEL_PORT: String(port) },
        stdio: 'ignore',
    });
    const { chromium, webkit } = await import('playwright');
    const failures = [];
    const expect = (g, ok, msg) => {
        if (!ok) failures.push(msg);
    };
    const url = `http://localhost:${port}/`;
    try {
        for (let i = 0; i < 100; i++) {
            if ((await fetch(url).catch(() => null))?.ok) break;
            await new Promise(r => setTimeout(r, 300));
        }
        for (const [engine, type] of [
            ['chrome', chromium],
            ['webkit', webkit],
        ]) {
            const raw = await type.launch();
            withRoom(raw);
            try {
                await checkMapNoMap({ browser: raw, engine, game: NO_MAP_GAME, url, expect });
            } finally {
                await raw.close();
            }
        }
    } finally {
        demo.kill('SIGTERM');
    }
    failures.push(...mapNoMapUnreached(false));
    console.log(failures.length ? failures.join('\n') : 'ui-check-map-no-map: passed');
    process.exit(failures.length ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    main().catch(e => {
        console.error(e);
        process.exit(1);
    });
