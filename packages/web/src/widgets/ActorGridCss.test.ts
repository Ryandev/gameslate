import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * The grid's looks are CSS, which jsdom doesn't lay out: these read the stylesheet's source, as
 * the repo's other CSS rules are held (ActorSection.test.tsx, QUEST-16), for what the lead found
 * on real pictures (#533). ui:demo does the measuring on the Thinkpad.
 */
const css = readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8');

/* the declarations of the rule whose selector is exactly `selector` (outside a media block) */
function rule(selector: string): string {
    const start = css.indexOf(`\n${selector} {`);
    if (start < 0) return '';
    return css.slice(start, css.indexOf('}', start));
}

describe('the enemy grid’s stylesheet', () => {
    it('QUEST-90: a long one-word name breaks at the tile’s edge, as .slot-name does', () => {
        expect(rule('.actor-tile-name')).toContain('overflow-wrap: anywhere');
        expect(rule('.slot-name')).toContain('overflow-wrap: anywhere');
    });

    it('QUEST-92: the tile is about 130px on a wide screen, and about four across on a phone', () => {
        expect(rule('.actor-grid')).toContain('minmax(72px, 1fr)');
        const wide = css.slice(css.indexOf('@media (min-width: 700px) {\n    .actor-grid'));
        expect(wide.slice(0, wide.indexOf('}'))).toContain('minmax(130px, 1fr)');
    });

    it('QUEST-93: the open tile’s outline is strong and spans the tile’s height', () => {
        expect(rule('.actor-tile.is-open .actor-tile-btn')).toContain('box-shadow');
        expect(rule('.actor-tile-btn')).toContain('align-self: stretch');
        expect(rule('.actor-tile')).toContain('display: flex');
    });

    it('QUEST-93: at every width the tick is on the picture’s corner, full size, 8px in, name centred', () => {
        expect(rule('.actor-tile-label')).toContain('display: block');
        const mark = rule('.actor-tile-label .guide-mark,\n.actor-tile-label .unknown-mark');
        expect(mark).toContain('position: absolute');
        expect(mark).toContain('top: 8px');
        expect(mark).toContain('right: 8px');
        expect(mark).not.toContain('scale');
    });

    it('QUEST-93: the not-done ring and the unknown mark have a fill of their own, to read over a light picture', () => {
        const own = css.indexOf(
            '\n.actor-tile-label .guide-mark.is-not_done,\n.actor-tile-label .unknown-mark {\n    background',
        );
        expect(own).toBeGreaterThan(0);
        expect(css.slice(own, css.indexOf('}', own))).toContain('background: var(--surface)');
    });

    it('QUEST-95: on a phone the tick is small, on the picture’s corner, 6px in', () => {
        const at = css.indexOf('@media (max-width: 699px) {\n    .actor-tile-label');
        expect(at).toBeGreaterThan(0);
        const phone = css.slice(at, css.indexOf('\n}\n', at));
        expect(phone).toContain('top: 6px');
        expect(phone).toContain('right: 6px');
        expect(phone).toContain('scale(0.7)');
    });
});
