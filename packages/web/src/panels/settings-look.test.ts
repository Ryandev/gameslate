import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const here = import.meta.dirname;
const css = fs.readFileSync(path.join(here, 'settings-shell.css'), 'utf8');
const theme = fs.readFileSync(path.join(here, '../theme.ts'), 'utf8');
const icon = fs.readFileSync(path.join(here, '../../public/icon.svg'), 'utf8');

/** The declarations of the rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
    const start = css.indexOf(`${selector} {`);
    if (start < 0) throw new Error(`no rule for ${selector}`);
    return css.slice(start, css.indexOf('}', start));
}

describe("Settings' own look", () => {
    const own = rule('.settings-own,\n.settings-popup-backdrop');

    it("SETTINGS-147: the red is the app icon's, named in one place", () => {
        const named = /--brand-red:\s*(#[0-9a-f]{6})/i.exec(css)?.[1];
        const polygon = /<polygon[^>]*fill="(#[0-9A-F]{6})"/i.exec(icon)?.[1];
        expect(named?.toLowerCase()).toBe(polygon?.toLowerCase());
        /* nowhere else in the stylesheet spells it */
        expect(css.toLowerCase().split(named?.toLowerCase() ?? '#').length - 1).toBe(1);
    });

    it("SETTINGS-147: sets every variable a game's theme can set, so no game's colour or font reaches it", () => {
        const set = [...theme.matchAll(/'(--[a-z-]+)'/g)].map(m => m[1] ?? '');
        expect(set.length).toBeGreaterThan(20);
        for (const name of new Set(set)) {
            expect(own, `${name} is not set by Settings' own look`).toContain(`${name}:`);
        }
        /* the muted lettering a theme derives for slots is covered too */
        expect(own).toContain('--slot-muted:');
    });

    it('SETTINGS-148: one column: every child of the page is at most one phone-width column', () => {
        expect(rule('.settings-own > *')).toMatch(/max-width:\s*560px/);
        expect(css).not.toMatch(/grid-template-columns|column-count|columns:/);
    });
});
