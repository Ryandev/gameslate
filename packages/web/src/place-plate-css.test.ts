import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* The clamped place plate clips at its padding edge, so vertical padding under line two shows the
 * top of line three. jsdom has no layout; tools/ui-check-place-plate.mjs measures it in the
 * browsers, and this reads the rule so a plain run catches the padding coming back. */
describe('the place plate in the map corner', () => {
    it('MAP-210: has no vertical padding under its second line, its spacing is a border', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rule = [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)].find(([, sel]) =>
            sel?.trim().startsWith('.map-floors-and-place > .map-place-caption'),
        );
        expect(rule).toBeDefined();
        const body = rule?.[2] ?? '';
        expect(body).toMatch(/-webkit-line-clamp:\s*2/);
        expect(body).toMatch(/padding-block:\s*0/);
        expect(body).toMatch(/border-block:\s*3px solid transparent/);
    });
});
