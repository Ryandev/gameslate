/*
 * MAP-43 and MAP-44: the map's bottom tools, the zoom button apart from them, sit on one row inside
 * the map on a phone 340 px wide (the demo page's phone frame) and 390 px wide. On a page of its own,
 * the game's map layers are given a drawn picture and a mesh (a 1x1 picture and one empty
 * triangle, no game data), so the row holds everything it can: Tilt, the mode (Render, Outline or
 * Hybrid, MAP-211) and Follow, before them the
 * zoom readout once zoomed, and the tilt's angle once tilted.
 */
import path from 'node:path';
import { zoomByKeys } from './ui-check-map-zoom.mjs';
import { openPanel } from './ui-check-nav.mjs';
import { placeholderPng } from './ui-check-slots.mjs';
import { emptyMesh, mapLayerIds } from './ui-check-tilt.mjs';
import { untilSo } from './ui-check-still.mjs';

export const PHONE_WIDTHS = [340, 390];

/* the mode button, offered once the level's plan has loaded (MAP-218), later than Tilt */
export const MODE_BUTTON = '.map-bar-bottom button[title^="Switch between Render"]';
/* room for a loaded runner to fetch and read a whole level's plan (Doom's is large) */
export const MODE_BUTTON_MS = 15000;

/** A page of this size on which every map layer has a drawn picture and a mesh. */
export async function pageWithEverything(browser, url, game, viewport) {
    const origin = new URL(url).origin;
    const layers = await mapLayerIds(origin, game);
    if (layers.length === 0) return null;
    const resp = await fetch(`${origin}/local-assets/${game}/assets-manifest.json`);
    if (!resp.ok && resp.status !== 404)
        throw new Error(`MAP-44: ${game}'s assets list: HTTP ${resp.status}`);
    const real = resp.ok ? await resp.json() : {};
    const ctx = await browser.newContext({
        viewport,
        deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    await page.route(`**/local-assets/${game}/assets-manifest.json`, r =>
        r.fulfill({ json: { ...real, maps: layers, meshes: layers, imageExt: 'png' } }),
    );
    await page.route(`**/local-assets/${game}/meshes/*.bin*`, r =>
        r.fulfill({ body: emptyMesh(), contentType: 'application/octet-stream' }),
    );
    await page.route(`**/local-assets/${game}/{meshes,maps}/*.png*`, r =>
        r.fulfill({ body: placeholderPng(1), contentType: 'image/png' }),
    );
    await page.goto(url);
    await page.waitForSelector('[data-panel-tab]');
    return page;
}

/** The bottom tools' buttons: their names and boxes, and the map's box. */
function readTools(page) {
    return page.evaluate(() => {
        const stage = document.querySelector('.map-stage')?.getBoundingClientRect();
        const buttons = [...document.querySelectorAll('.map-bar-bottom .panel-tools button')]
            .filter(b => b.getClientRects().length > 0)
            .map(b => {
                const r = b.getBoundingClientRect();
                const name = (b.getAttribute('aria-label') ?? b.textContent ?? '').trim();
                return { name, top: r.top, left: r.left, right: r.right };
            });
        return { stage: stage && { left: stage.left, right: stage.right }, buttons };
    });
}

/** What's wrong with the row: a second row, a button outside the map, the zoom button among them. */
function rowProblems({ stage, buttons }, want) {
    const names = buttons.map(b => b.name);
    const problems = [];
    for (const name of want)
        if (!names.some(n => n.includes(name))) problems.push(`no ${name} button`);
    const tops = new Set(buttons.map(b => Math.round(b.top)));
    if (tops.size > 1) problems.push(`${tops.size} rows (${names.join(', ')})`);
    const out = buttons.filter(b => !stage || b.left < stage.left || b.right > stage.right);
    if (out.length) problems.push(`outside the map: ${out.map(b => b.name).join(', ')}`);
    if (names.some(n => n.startsWith('Zoom:'))) problems.push('the zoom button is in the row');
    return problems;
}

/** The colour of one screen pixel, as [r, g, b], read through the page's canvas. */
async function pixelAt(page, x, y) {
    const shot = await page.screenshot({ clip: { x, y, width: 1, height: 1 }, scale: 'css' });
    return page.evaluate(async b64 => {
        const img = new window.Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = window.document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    }, shot.toString('base64'));
}

/** Tab from the page's top until the map has the focus: false if it never does. */
async function tabToMap(page, maxTabs = 60) {
    await page.evaluate(() => document.activeElement?.blur());
    for (let i = 0; i < maxTabs; i++) {
        await page.keyboard.press('Tab');
        if (await page.evaluate(() => document.activeElement?.matches('.map-stage') ?? false))
            return true;
    }
    return false;
}

/**
 * MAP-43: Tab reaches the map, which says how to zoom it and shows its focus ring over the map:
 * on the zoomed map, which covers the whole stage, a pixel just inside its left edge turns the
 * theme's accent when the map has the focus, and is not that colour without it.
 */
async function checkFocusRing(page, { game, width, expect }) {
    const reached = await tabToMap(page);
    const at = await page.evaluate(() => {
        const stage = document.querySelector('.map-stage');
        const r = stage.getBoundingClientRect();
        const probe = document.createElement('i');
        probe.style.color = 'var(--accent)';
        stage.append(probe);
        const accent = window.getComputedStyle(probe).color;
        probe.remove();
        const hint = document.getElementById(stage.getAttribute('aria-describedby') ?? '');
        return {
            focused: stage.matches(':focus-visible'),
            accent,
            hint: hint?.textContent?.trim() ?? null,
            x: Math.round(r.left) + 1,
            y: Math.round(r.top + r.height / 2),
        };
    });
    /* MAP-43 */
    expect(
        game,
        reached && at.hint === 'Press + or − to zoom the map.',
        `MAP-43: at ${width}px Tab did not reach the map, or it says no zoom keys (reached ${reached}, hint ${JSON.stringify(at.hint)})`,
    );
    const want = (at.accent.match(/\d+/g) ?? []).slice(0, 3).map(Number);
    const isAccent = rgb => want.length === 3 && want.every((v, i) => Math.abs(v - rgb[i]) <= 40);
    const withFocus = await pixelAt(page, at.x, at.y);
    await page.evaluate(() => document.activeElement?.blur());
    const without = await pixelAt(page, at.x, at.y);
    /* MAP-43 */
    expect(
        game,
        at.focused && isAccent(withFocus) && !isAccent(without),
        `MAP-43: at ${width}px the keyboard's map shows no focus ring (focus-visible ${at.focused}; accent ${at.accent}, pixel rgb ${withFocus.join(', ')} focused, ${without.join(', ')} not)`,
    );
}

export async function checkMapTools(browser, { url, game, expect, outDir }) {
    for (const width of PHONE_WIDTHS) {
        const page = await pageWithEverything(browser, url, game, { width, height: 760 });
        /* a failure, not a skip: it runs only on DEMO_LOCAL_ASSETS' games, each of which has a map */
        if (!page) return expect(game, false, 'MAP-44: no map layers to give the tools to');
        try {
            await openPanel(page, 'Map');
            const tilt = page.locator('.map-bar-bottom button[title^="Tilt 3D"]');
            const offered = await tilt
                .waitFor({ timeout: 5000 })
                .then(() => true)
                .catch(() => false);
            /* a bounded wait, and a failure if the button never comes: never a skip */
            const hasMode = await page
                .locator(MODE_BUTTON)
                .waitFor({ timeout: MODE_BUTTON_MS })
                .then(() => true)
                .catch(() => false);
            expect(
                game,
                hasMode,
                `MAP-211: at ${width}px no mode button within ${MODE_BUTTON_MS} ms (the plan never loaded, or has none)`,
            );
            const flat = await readTools(page);
            /* MAP-43, MAP-44 */
            const atFlat = rowProblems(flat, ['Tilt', 'Render', 'Follow']);
            expect(game, atFlat.length === 0, `MAP-44: at ${width}px, flat: ${atFlat.join('; ')}`);
            await page.screenshot({ path: path.join(outDir, `map-tools-${game}-${width}.png`) });

            await zoomByKeys(page, '+', 3);
            await page
                .locator('.map-bar-bottom button[aria-label$="back to the whole map"]')
                .waitFor({ timeout: 3000 })
                .catch(() => undefined);
            await checkFocusRing(page, { game, width, expect });
            /* the flat row has already said "no Tilt button" */
            if (!offered) continue;
            await tilt.click();
            await untilSo(async () => (await readTools(page)).buttons.some(b => /°$/.test(b.name)));
            await page.waitForTimeout(300);
            const busy = await readTools(page);
            /* MAP-44: zoomed and tilted, the readout and the angle in the row too */
            const atBusy = rowProblems(busy, ['Render', 'Follow', 'back to the whole map']);
            if (!busy.buttons.some(b => /°$/.test(b.name))) atBusy.push('no tilt angle');
            expect(
                game,
                atBusy.length === 0,
                `MAP-44: at ${width}px, zoomed and tilted: ${atBusy.join('; ')}`,
            );
            await page.screenshot({
                path: path.join(outDir, `map-tools-${game}-${width}-zoomed.png`),
            });
            /* the next mode's word, "Outline", is the wider one */
            await page.click(MODE_BUTTON);
            const outline = rowProblems(await readTools(page), ['Outline', 'Follow']);
            /* MAP-44 */
            expect(
                game,
                outline.length === 0,
                `MAP-44: at ${width}px, zoomed, tilted, Outline: ${outline.join('; ')}`,
            );
            /* a plan with lines has a third mode, Hybrid, in the same place */
            await page.click(MODE_BUTTON);
            const third = await readTools(page);
            if (third.buttons.some(b => b.name === 'Hybrid')) {
                const hybrid = rowProblems(third, ['Hybrid', 'Follow']);
                /* MAP-44 */
                expect(
                    game,
                    hybrid.length === 0,
                    `MAP-44: at ${width}px, zoomed, tilted, Hybrid: ${hybrid.join('; ')}`,
                );
            }
        } finally {
            await page.context().close();
        }
    }
}
