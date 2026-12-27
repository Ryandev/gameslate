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
const ROWS = 4;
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
    return [...document.querySelectorAll('.goal-item')].map(row => {
        const button = row.querySelector('.guide-act');
        /* the progress bar lies along the row's bottom edge, under everything */
        const bar = row.querySelector('.goal-prog-bar');
        const others = [...row.children].filter(c => c !== bar && !c.contains(button));
        const area = button && window.getComputedStyle(button, '::after');
        return {
            row: box(row),
            floor: (bar ?? row).getBoundingClientRect()[bar ? 'top' : 'bottom'],
            title: box(row.querySelector('.goal-item-main')),
            above: Math.max(...others.map(c => c.getBoundingClientRect().bottom)),
            button: button && box(button),
            touch: area && Math.min(parseFloat(area.width), parseFloat(area.height)),
        };
    });
}

function rowProblems(m, i) {
    const { button: b, row, title } = m;
    if (!b) return [`row ${i + 1} has no button`];
    return [
        [b.height < HEIGHT_PX[0] || b.height > HEIGHT_PX[1], `is ${b.height}px high`],
        [b.width > MAX_WIDTH_PX, `is ${b.width}px wide`],
        [!(m.touch >= TOUCH_PX), `has a touch area of ${m.touch}px`],
        [Math.abs(b.left - title.left) > 1, `starts at ${b.left}px, the title at ${title.left}px`],
        [b.top < m.above - 1, `is beside or over the row's words, not under them`],
        [b.right > row.right || b.bottom > m.floor, `leaves its row, or lies on its bar`],
    ].flatMap(([bad, what]) => (bad ? [`row ${i + 1}'s button ${what}`] : []));
}

/* the Tab key reaches each row's button, and Enter presses it */
async function keyProblems(page) {
    await page.evaluate(() => window.mountRows());
    const buttons = page.locator('.goal-item .guide-act');
    for (let i = 0; i < (await buttons.count()); i++) {
        await buttons.nth(i).focus();
        await page.keyboard.press('Enter');
    }
    const pressed = await page.evaluate(() => ({
        opened: window.opened.length,
        reachable: [...document.querySelectorAll('.goal-item .guide-act')].every(
            b => b.tabIndex === 0,
        ),
    }));
    return pressed.opened === ROWS && pressed.reachable
        ? []
        : [`Enter opened ${pressed.opened} pins of ${ROWS}`];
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
