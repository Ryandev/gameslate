import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* jsdom has no layout: this reads the rules. A real-width check needs the demo on the Thinkpad. */
describe('a timeline heading on a phone', () => {
    const css = fs
        .readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '');
    const body = (selector: string) =>
        [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)].find(([, sel]) => sel?.trim() === selector)?.[2];

    it('MISSIONS-77: keeps its title to one line and lets the sentence drop under it', () => {
        expect(body('.timeline-kicker')).toMatch(/flex-wrap:\s*wrap/);
        expect(body('.timeline-kicker > :first-child')).toMatch(/white-space:\s*nowrap/);
    });
});
