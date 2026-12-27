import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

/* MAP-375: the Map's layers, read from the real stylesheet: jsdom lays nothing out, but the z-index
 * a rule gives is text (the browser check, tools/ui-check-floor-tags.mjs, tests what is on top). */
const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const zOf = (selector: string): number => {
    const start = css.indexOf(`\n${selector} {`);
    expect(start, `no rule for ${selector}`).toBeGreaterThan(-1);
    const rule = css.slice(start, css.indexOf('}', start));
    const z = /z-index:\s*(\d+)/.exec(rule)?.[1];
    expect(z, `${selector} has no z-index`).toBeDefined();
    return Number(z);
};

describe('a floor sign over the Map (MAP-375)', () => {
    const MARK = ".map-floor-anchor[data-label-side='mark'] .map-floor-mark";
    const MARK_TAP = ".map-floor-anchor[data-label-side='mark'] .map-floor-label";

    it("MAP-375: a mark is drawn under the player's arrow and the counts", () => {
        expect(zOf(MARK)).toBeLessThan(zOf('.player-pin'));
        expect(zOf(MARK)).toBeLessThan(zOf('.map-cluster'));
    });

    it('MAP-375: its tap square is on the same layer as its picture, over the pins', () => {
        expect(zOf(MARK_TAP)).toBe(zOf(MARK));
        expect(zOf(MARK)).toBeGreaterThanOrEqual(zOf('.map-landmark'));
    });
});
