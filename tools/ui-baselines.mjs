/*
 * Approved screenshots: the criteria only a picture can hold (docs/specs/), checked against images
 * the maintainer approved. A run compares each screen with tests/ui-baselines/<game>-<screen>.png
 * and fails past a small share of changed pixels; `GAMESLATE_APPROVE_BASELINES=1 yarn ui:demo`
 * writes the shots as the new images, and committing them is the approval.
 *
 *   THEME-03: Missions, Ref, Items and Settings on the gold pages (a smooth gradient)
 *   MAP-04: the map, laid out as without a skin
 */

import fs from 'node:fs';
import path from 'node:path';
import { openPanel } from './ui-check-nav.mjs';

/* the screens each game is held to: its demo state, phone size, nothing opened */
export const BASELINE_SCREENS = {
    /* THEME-03; the map with its floor buttons and the place under them (MAP-04) */
    'ship-of-harkinian': ['Missions', 'Ref', 'Inventory', 'Settings', 'Map'],
    doom: ['Map'] /* MAP-04 */,
};
export const BASELINE_VIEWPORT = { width: 360, height: 780 };
/* a pixel counts as changed past this difference in any channel (0-255): anti-aliasing stays under */
const PIXEL_TOLERANCE = 40;
/* a screen fails past this share of changed pixels */
export const CHANGED_SHARE_LIMIT = 0.005;
/* what changes on its own between runs: the live marker, clocks and the chat's times */
const VOLATILE = '.map-live-marker, .mm-moonfall-strip, .msg-meta, .maplibregl-ctrl';

/** The share of pixels that differ between two PNGs of one size, measured in the page's canvas. */
export async function changedShare(page, approved, candidate) {
    return page.evaluate(
        async ([a, b, tol]) => {
            const load = async b64 => {
                const img = new window.Image();
                img.src = `data:image/png;base64,${b64}`;
                await img.decode();
                const c = document.createElement('canvas');
                c.width = img.width;
                c.height = img.height;
                const ctx = c.getContext('2d');
                ctx.drawImage(img, 0, 0);
                return ctx.getImageData(0, 0, img.width, img.height);
            };
            const [x, y] = await Promise.all([load(a), load(b)]);
            if (x.width !== y.width || x.height !== y.height) return 1;
            let changed = 0;
            for (let i = 0; i < x.data.length; i += 4) {
                for (let k = 0; k < 3; k++) {
                    if (Math.abs(x.data[i + k] - y.data[i + k]) > tol) {
                        changed++;
                        break;
                    }
                }
            }
            return changed / (x.width * x.height);
        },
        [approved.toString('base64'), candidate.toString('base64'), PIXEL_TOLERANCE],
    );
}

const screenPath = (dir, game, screen) => path.join(dir, `${game}-${screen.toLowerCase()}.png`);

async function shoot(page, screen) {
    if (screen === 'Settings') await page.locator('[data-panel-tab="settings"]').first().click();
    else await openPanel(page, screen);
    await page.waitForTimeout(600);
    return page.screenshot({ mask: [page.locator(VOLATILE)], animations: 'disabled' });
}

/**
 * Shoots a game's screens in a fresh context and compares each with its approved image, or
 * writes them when `approve`. A screen without an approved image fails, naming how to approve.
 */
export async function checkBaselines({ browser, game, url, ready, expect, dir, approve, outDir }) {
    const screens = BASELINE_SCREENS[game] ?? [];
    if (screens.length === 0) return;
    const ctx = await browser.newContext({ viewport: BASELINE_VIEWPORT, deviceScaleFactor: 1 });
    try {
        const page = await ctx.newPage();
        await page.goto(url);
        await ready(page);
        await page.waitForTimeout(500);
        for (const screen of screens) {
            const shot = await shoot(page, screen);
            const file = screenPath(dir, game, screen);
            if (approve) {
                fs.mkdirSync(dir, { recursive: true });
                fs.writeFileSync(file, shot);
                continue;
            }
            if (!fs.existsSync(file)) {
                expect(
                    game,
                    false,
                    `${screen}: no approved screenshot (${path.relative(process.cwd(), file)}); run GAMESLATE_APPROVE_BASELINES=1 yarn ui:demo, review and commit`,
                );
                continue;
            }
            const share = await changedShare(page, fs.readFileSync(file), shot);
            if (share > CHANGED_SHARE_LIMIT) {
                fs.writeFileSync(
                    path.join(outDir, `baseline-${game}-${screen.toLowerCase()}.png`),
                    shot,
                );
                expect(
                    game,
                    false,
                    `${screen}: ${(share * 100).toFixed(1)}% of the approved screenshot changed (new shot in .harness/baseline-${game}-${screen.toLowerCase()}.png); approve it if meant`,
                );
            }
        }
    } finally {
        await ctx.close();
    }
}
