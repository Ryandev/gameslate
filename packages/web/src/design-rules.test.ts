import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* docs/game-skins.md, design rule 8: dashed means not tracked, and nothing else. The demo's
 * ui-check-marks sees only what its pages draw; this reads every rule, drawn or not. */
describe('design rule 8', () => {
    it('draws a dashed border or outline only on a not-tracked state', () => {
        const css = ['styles.css', 'widgets/guide.css']
            .map(f => fs.readFileSync(path.resolve(__dirname, f), 'utf8'))
            .join('\n')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const dashed = [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)]
            .filter(([, , body]) => /(border|outline)[\w-]*\s*:[^;]*\bdashed\b/.test(body ?? ''))
            .map(([, sel]) => sel?.trim() ?? '');
        /* the rule found them: two today (a slot, a checklist picture) */
        expect(dashed.length).toBeGreaterThan(0);
        expect(
            dashed.filter(sel => !sel.split(',').every(s => s.includes('.is-untracked'))),
        ).toEqual([]);
    });
});
