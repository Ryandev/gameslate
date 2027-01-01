import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* MAP-648 (#1379): a browser scrolls an `overflow: hidden` box to show a focused child, so Tab to a pin off the
 * screen slid the whole Map sideways. jsdom has no layout, so the rule is read from the stylesheet. */

const css = readFileSync(path.resolve(__dirname, '..', 'styles.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
);
const declarations = (selector: string): string =>
    [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
        .filter(([, sel]) => (sel ?? '').split(',').some(s => s.trim() === selector))
        .map(m => m[2])
        .join('\n');

describe('the Map stage and focus', () => {
    it('MAP-648: the stage clips, so focus has no box to scroll', () => {
        const stage = declarations('.map-stage');
        const overflows = [...stage.matchAll(/(?:^|[\s;])overflow(-x|-y)?:\s*([a-z-]+)\s*;/g)].map(
            m => `${m[1] ?? ''}:${m[2]}`,
        );
        /* an older Safari drops the clip line and keeps the hidden one before it (BROWSER-09: 15.4 and up) */
        expect(overflows[overflows.length - 1]).toBe(':clip');
        expect(overflows.slice(0, -1).every(value => value === ':hidden')).toBe(true);
    });
});
