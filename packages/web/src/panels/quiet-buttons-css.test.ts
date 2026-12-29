import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* jsdom has no layout, so a disabled button's look is read from the rule itself: the questions'
 * text buttons are disabled for the quiet time (useQuietAfter) and must show it. */
describe('the questions’ text buttons while they are held back', () => {
    it('SHELL-69: a disabled text button is dimmed and has no pointer', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(([, sel]) =>
            sel?.split(',').some(s => s.trim() === '.text-link-btn:disabled'),
        );
        expect(rule).toBeDefined();
        const body = rule?.[2] ?? '';
        expect(body).toMatch(/opacity:\s*0?\.[0-9]+/);
        expect(body).toMatch(/cursor:\s*(default|not-allowed)/);
    });

    it('FIRSTRUN-101: the spoiler question’s Continue shows its quiet time the same way', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(
            ([, sel]) => sel?.trim() === '.spoiler-ask .spoiler-continue:disabled',
        );
        expect(rule?.[2]).toMatch(/opacity:\s*0?\.[0-9]+/);
        expect(rule?.[2]).toMatch(/cursor:\s*(default|not-allowed)/);
    });
});
