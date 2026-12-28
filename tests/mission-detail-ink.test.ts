import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(
    path.resolve(import.meta.dirname, '../packages/web/src/styles.css'),
    'utf8',
);

describe('THEME-02: a main mission’s detail, drawn at once on the gold page (SPOILERS-83)', () => {
    it('is in the page’s ink there, not the muted grey that read 4.4:1', () => {
        const rule =
            /\[data-frame='page'\] \.goal-item-detail\.sq-fairy-reward,\s*\[data-frame='page'\] \.goal-facts \.sq-fairy-reward\s*\{([^}]*)\}/.exec(
                css,
            );
        expect(rule?.[1]).toMatch(/color:\s*var\(--page-ink\)/);
    });

    it('a finished step of a mission is in the page’s ink there too, struck out (SPOILERS-83)', () => {
        const rule = /\[data-frame='page'\] \.mission-steps li\.is-done\s*\{([^}]*)\}/.exec(css);
        expect(rule?.[1]).toMatch(/color:\s*var\(--page-ink\)/);
    });
});
