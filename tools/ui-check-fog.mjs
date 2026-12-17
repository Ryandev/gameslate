/*
 * MAP-19 on the demo's map at each spoiler level: a cell not explored is left out at level 1,
 * drawn in the one grey fog at level 2, standing 3:1 or more against the map so the place still
 * to explore shows (WCAG 1.4.11's floor for graphics), and drawn as the plan at level 3. The
 * Water Temple stand-in's east room is the cell (tools/fixtures/zelda-demo/README.md).
 */

import { openPanel } from './ui-check-nav.mjs';

const CELL = 'east_room';
const MIN_CONTRAST = 3;

const luminance = ([r, g, b]) => {
    const lin = c => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a, b) => {
    const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (hi + 0.05) / (lo + 0.05);
};

/* the cell as drawn: where it is, its fill, the fog group's opacity, and the map's background */
const readCell = (page, cell) =>
    page.evaluate(id => {
        const rgb = css => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
        const probe = document.createElement('div');
        probe.style.color = 'var(--map-bg)';
        document.body.append(probe);
        const mapBg = rgb(window.getComputedStyle(probe).color);
        probe.remove();
        const shapes = [...document.querySelectorAll(`.map-viewport [data-cell="${id}"]`)];
        const fog = document.querySelectorAll('.map-viewport g.map-unexplored');
        const inFog = shapes.find(s => s.closest('g.map-unexplored'));
        return {
            drawn: shapes.length,
            fogGroups: fog.length,
            inFog: Boolean(inFog),
            fill: inFog ? rgb(window.getComputedStyle(inFog).fill) : null,
            opacity: inFog
                ? Number(window.getComputedStyle(inFog.closest('g.map-unexplored')).opacity)
                : null,
            mapBg,
        };
    }, cell);

/** Checks the demo map's unexplored cell at one spoiler level ('found', 'left' or 'all'). */
export async function checkFog(page, game, expect, level) {
    await openPanel(page, 'Map');
    await page.waitForSelector('.map-viewport svg', { timeout: 10000 });
    await page.waitForTimeout(300);
    const c = await readCell(page, CELL);
    const at = `MAP-19 (level ${level})`;
    if (level === 'found') {
        expect(game, c.drawn === 0, `${at}: the unexplored ${CELL} is drawn at level 1`);
        return;
    }
    if (level === 'all') {
        expect(game, c.drawn > 0 && !c.inFog, `${at}: ${CELL} isn't drawn as the plan at level 3`);
        return;
    }
    expect(game, c.fogGroups === 1, `${at}: ${c.fogGroups} fog groups, not one`);
    expect(game, c.inFog, `${at}: the unexplored ${CELL} isn't in the fog`);
    if (!c.inFog || !c.fill || c.fill.length < 3) return;
    const a = c.opacity ?? 1;
    expect(game, a > 0 && a < 1, `${at}: the fog's opacity is ${a}, not a shadow`);
    const seen = c.fill.map((f, i) => a * f + (1 - a) * c.mapBg[i]);
    const ratio = contrast(seen, c.mapBg);
    expect(
        game,
        ratio >= MIN_CONTRAST,
        `${at}: the fog stands ${ratio.toFixed(2)}:1 against the map, under ${MIN_CONTRAST}:1`,
    );
}
