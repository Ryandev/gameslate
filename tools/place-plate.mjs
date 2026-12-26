/*
 * What ui-check-place-plate.mjs (a script of its own) and ui-check-screens.mjs (with the demo's own
 * WebKit) both measure: the Map's place plate at a phone (MAP-210). The bars are drawn through
 * ui-check-map-bars-entry.mjs.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { drawn } from './ui-check-map-bars-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/* three lines in any font: the page has no web font, and "Dragon Roost Cavern Gohma Boss Room" alone
 * fits two in some machines' own (a laptop's demo failed on it, CI's didn't) */
const NAME = 'Dragon Roost Cavern Gohma Boss Room, the Upper Gallery beyond the Second Bridge';
/* sub-pixel rounding is not a sliver of a third line */
const SLACK = 0.75;

/* runs in the page */
function measure() {
    const el = document.querySelector('.map-place-caption');
    if (!el) return null;
    return {
        clip: el.clientHeight,
        line: parseFloat(window.getComputedStyle(el).lineHeight),
        textHeight: el.scrollHeight,
    };
}

/** What is wrong with the plate in `browser` (launched here, or the demo's own), a line each. */
export async function plateFailures(browser, engine) {
    const sheet = builtStylesheet(
        path.join(ROOT, 'packages/web/dist/assets'),
        path.join(ROOT, 'packages/web/src/styles.css'),
    );
    const { bars } = await drawn();
    const markup = bars({ floors: false, bosses: 0, level: false, title: NAME });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
        await page.setContent(
            `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body>${markup}</body></html>`,
        );
        const m = await page.evaluate(measure);
        if (m === null) return [`${engine}: no place plate was drawn`];
        const failures = [];
        if (m.clip > 2 * m.line + SLACK)
            failures.push(
                `${engine}: the plate clips at ${m.clip}px, over two lines (${2 * m.line}px)`,
            );
        if (m.textHeight <= 2 * m.line + SLACK)
            failures.push(`${engine}: the long name fits two lines, so nothing was tested`);
        return failures;
    } finally {
        await page.close();
    }
}
