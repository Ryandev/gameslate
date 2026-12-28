/*
 * What ui-check-row-pins.mjs (a script of its own) and ui-check-screens.mjs (with the demo's own
 * WebKit) both measure: the Show on map button of a side quest's and a timeline entry's row, its
 * size, its place, its touch area and the keys, on a phone and an iPad (docs/specs/missions.md,
 * MISSIONS-58).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { rowPinsScript } from './row-pins-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYOUTS = {
    phone: { width: 390, height: 844 },
    ipad: { width: 1180, height: 820 },
};
/* the last row's pin is in a place with no map to open: words, not a button */
const BUTTONS = 4;
const ROWS = BUTTONS + 1;
/* the page has fewer stops than this for the Tab key */
const MAX_TABS = 40;
/* the guide's button: 32 px high, on one line */
const HEIGHT_PX = [32, 40];
const MAX_WIDTH_PX = 160;
const TOUCH_PX = 44;

/* runs in the page */
function measureRows() {
    const box = el => {
        const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
    };
    const inset = row => {
        const { borderLeftWidth, paddingLeft } = window.getComputedStyle(row);
        return parseFloat(borderLeftWidth) + parseFloat(paddingLeft);
    };
    return [...document.querySelectorAll('.goal-item')].map(row => {
        const button = row.querySelector('.guide-act');
        const where = row.querySelector('.guide-where');
        const pic = row.querySelector('.step-pic');
        const act = button ?? where;
        /* the progress bar lies along the row's bottom edge, under everything */
        const bar = row.querySelector('.goal-prog-bar');
        const others = [...row.children].filter(c => c !== bar && !c.contains(act));
        const area = button && window.getComputedStyle(button, '::after');
        return {
            row: box(row),
            floor: (bar ?? row).getBoundingClientRect()[bar ? 'top' : 'bottom'],
            /* where the row's words start: its picture's edge, and its detail's */
            edge: row.getBoundingClientRect().left + inset(row),
            pic: pic && box(pic),
            above: Math.max(...others.map(c => c.getBoundingClientRect().bottom)),
            act: act && box(act),
            words: where && where.textContent,
            touch: area && Math.min(parseFloat(area.width), parseFloat(area.height)),
        };
    });
}

function rowProblems(m, i) {
    const { act: b, row, edge, pic } = m;
    const isButton = i < BUTTONS;
    if (!b || isButton === (m.words !== null))
        return [`row ${i + 1} has no ${isButton ? 'button' : '"On the map in ..."'}`];
    const size = [
        [b.height < HEIGHT_PX[0] || b.height > HEIGHT_PX[1], `is ${b.height}px high`],
        [b.width > MAX_WIDTH_PX, `is ${b.width}px wide`],
        [!(m.touch >= TOUCH_PX), `has a touch area of ${m.touch}px`],
    ];
    return [
        ...(isButton ? size : [[!m.words.startsWith('On the map in '), `says "${m.words}"`]]),
        [Math.abs(b.left - edge) > 1, `starts at ${b.left}px, the row's words at ${edge}px`],
        [!pic || b.top < pic.bottom, `is not under the row's picture`],
        [b.top < m.above - 1, `is beside or over the row's words, not under them`],
        [b.right > row.right || b.bottom > m.floor, `leaves its row, or lies on its bar`],
    ].flatMap(([bad, what]) =>
        bad ? [`row ${i + 1}'s ${isButton ? 'button' : 'words'} ${what}`] : [],
    );
}

/* the Tab key, pressed for real, reaches each row's button in turn, and Enter presses it */
async function keyProblems(page) {
    await page.evaluate(() => window.mountRows());
    const reached = new Set();
    for (let i = 0; i < MAX_TABS && reached.size < BUTTONS; i++) {
        await page.keyboard.press('Tab');
        const at = await page.evaluate(() =>
            [...document.querySelectorAll('.goal-item .guide-act')].indexOf(document.activeElement),
        );
        if (at < 0 || reached.has(at)) continue;
        reached.add(at);
        await page.keyboard.press('Enter');
    }
    const opened = await page.evaluate(() => window.opened.length);
    const order = [...reached].join();
    return order === '0,1,2,3' && opened === BUTTONS
        ? []
        : [`Tab reached buttons ${order || 'none'}, and Enter opened ${opened} pins of ${BUTTONS}`];
}

/** What is wrong in `browser` (launched here, or the demo's own), a line each. */
export async function rowPinFailures(browser, engine) {
    const sheet = builtStylesheet(
        path.join(ROOT, 'packages/web/dist/assets'),
        path.join(ROOT, 'packages/web/src/styles.css'),
    );
    const script = await rowPinsScript();
    const failures = [];
    for (const [layout, viewport] of Object.entries(LAYOUTS)) {
        const page = await browser.newPage({ viewport });
        try {
            await page.setContent(
                `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
            );
            await page.addScriptTag({ content: script });
            await page.evaluate(() => window.mountRows());
            const rows = await page.evaluate(measureRows);
            const found = [
                ...(rows.length === ROWS ? [] : [`${rows.length} rows drawn of ${ROWS}`]),
                ...rows.flatMap(rowProblems),
                ...(await keyProblems(page)),
            ];
            failures.push(...found.map(f => `${engine}, ${layout}: MISSIONS-58: ${f}`));
        } finally {
            await page.close();
        }
    }
    return failures;
}
