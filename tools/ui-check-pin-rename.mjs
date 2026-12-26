#!/usr/bin/env node
/*
 * Offline check of a pin a pack's rule renames (docs/specs/map.md, MAP-435, MAP-436), in the real
 * built CSS. The real MapPinButton is drawn twice in a Map viewport: as the registry names it
 * ("Boss Key Chest", with its picture) and as a rule renames it ("Chest"). It asserts that the
 * renamed pin shows the rule's name, which is drawn and not cut off, and a category glyph with no
 * picture, while the plain pin keeps its name and picture. No screenshot is taken, so no baseline
 * is touched. Run `yarn build:web` first, then `node tools/ui-check-pin-rename.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { drawn } from './ui-check-pin-rename-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');

/* runs in the page */
function measure() {
    const tag = document.querySelector('.landmark-tag');
    const r = tag?.getBoundingClientRect();
    const token = document.querySelector('.landmark-token')?.getBoundingClientRect();
    return {
        text: tag?.textContent ?? null,
        tagShown:
            !!r &&
            r.width > 0 &&
            r.height > 0 &&
            window.getComputedStyle(tag).visibility !== 'hidden',
        picture: document.querySelectorAll('.landmark-token-img').length,
        glyph: document.querySelectorAll('.landmark-token.is-glyph svg').length,
        tokenSize: token ? Math.min(token.width, token.height) : 0,
        title: document.querySelector('.map-landmark')?.getAttribute('title') ?? null,
    };
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const { pinAs } = await drawn();
    const failures = [];
    const need = (ok, msg) => ok || failures.push(msg);
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
        for (const renamed of [false, true]) {
            await page.setContent(
                `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body>` +
                    `<div class="map-viewport" style="position:relative;width:600px;height:400px">${pinAs(renamed)}</div></body></html>`,
            );
            const m = await page.evaluate(measure);
            const name = renamed ? 'renamed' : 'plain';
            const want = renamed ? 'Chest' : 'Boss Key Chest';
            need(m.text === want, `${name} pin says "${m.text}", not "${want}"`);
            need(m.tagShown, `${name} pin's name is not drawn`);
            need(m.title?.includes(want) === true, `${name} pin's title says "${m.title}"`);
            need(m.tokenSize >= 16, `${name} pin's token is ${m.tokenSize} px`);
            need(m.picture === (renamed ? 0 : 1), `${name} pin draws ${m.picture} pictures`);
            need(m.glyph === (renamed ? 1 : 0), `${name} pin draws ${m.glyph} glyphs`);
        }
    } finally {
        await browser.close();
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-pin-rename: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        'ui-check-pin-rename: a renamed pin shows its rule name and a glyph, a plain one its name and picture',
    );
}

await main();
