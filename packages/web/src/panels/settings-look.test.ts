import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const here = import.meta.dirname;
const css = fs.readFileSync(path.join(here, 'settings-shell.css'), 'utf8');
const pluginsCss = fs.readFileSync(path.join(here, 'settings-plugins.css'), 'utf8');
const theme = fs.readFileSync(path.join(here, '../theme.ts'), 'utf8');
const icon = fs.readFileSync(path.join(here, '../../public/icon.svg'), 'utf8');

/** The declarations of the rule whose selector list is exactly `selector`. */
function rule(selector: string, sheet = css): string {
    const start = sheet.indexOf(`${selector} {`);
    if (start < 0) throw new Error(`no rule for ${selector}`);
    return sheet.slice(start, sheet.indexOf('}', start));
}

describe("Settings' own look", () => {
    const own = rule('.settings-own,\n.settings-popup-backdrop');

    it("SETTINGS-155: the red is the app icon's, named in one place", () => {
        const named = /--brand-red:\s*(#[0-9a-f]{6})/i.exec(css)?.[1];
        const polygon = /<polygon[^>]*fill="(#[0-9A-F]{6})"/i.exec(icon)?.[1];
        expect(named?.toLowerCase()).toBe(polygon?.toLowerCase());
        /* nowhere else in the stylesheet spells it */
        expect(css.toLowerCase().split(named?.toLowerCase() ?? '#').length - 1).toBe(1);
    });

    it("SETTINGS-155: sets every variable a game's theme can set, so no game's colour or font reaches it", () => {
        const set = [...theme.matchAll(/'(--[a-z-]+)'/g)].map(m => m[1] ?? '');
        expect(set.length).toBeGreaterThan(20);
        for (const name of new Set(set)) {
            expect(own, `${name} is not set by Settings' own look`).toContain(`${name}:`);
        }
        /* the muted lettering a theme derives for slots is covered too */
        expect(own).toContain('--slot-muted:');
    });

    it('SETTINGS-156: one column: every child of the page is at most one phone-width column', () => {
        expect(rule('.settings-own > *')).toMatch(/max-width:\s*560px/);
        expect(css).not.toMatch(/grid-template-columns|column-count|columns:/);
    });

    it("SETTINGS-171: the shell's cog is the icon's red while Settings is open, not the game's gold", () => {
        const styles = fs.readFileSync(path.join(here, '../styles.css'), 'utf8');
        /* it names .tool-btn too: `.tool-btn.active` (the game's accent and backing, later in the
         * file) ties a bare `.fm-topbar-cog.active` and wins, which showed the game's gold */
        const start = styles.indexOf('.tool-btn.fm-topbar-cog.active {');
        const block = styles.slice(start, styles.indexOf('}', start));
        expect(start).toBeGreaterThan(0);
        expect(block).toContain('color: var(--brand-red)');
        expect(block).toContain('border-color: var(--brand-red)');
        expect(block).toContain('background: var(--panel-bg)');
        expect(block).not.toMatch(/--trim|--accent|--active/);
    });

    it("SETTINGS-201: the cog's badge is amber with dark lettering, and the cog stays 44 px", () => {
        const styles = fs.readFileSync(path.join(here, '../styles.css'), 'utf8');
        const block = (sel: string) => {
            const start = styles.indexOf(`${sel} {`);
            expect(start, `no rule for ${sel}`).toBeGreaterThan(-1);
            return styles.slice(start, styles.indexOf('}', start));
        };
        const badge = block('.fm-cog-badge');
        expect(badge).toContain('background: var(--waiting)');
        expect(badge).toMatch(/color:\s*#1[0-9a-f]1[0-9a-f]1[0-9a-f]/i);
        /* three classes: `.tool-btn.icon-only` (34 px, later in the file) ties two and wins */
        const cog = block('.tool-btn.icon-only.fm-topbar-cog');
        expect(cog).toMatch(/width:\s*44px[^}]*height:\s*44px/);
        /* and the bar never squeezes it under its touch area */
        expect(cog).toContain('flex-shrink: 0');
    });

    it("SETTINGS-201: the number hangs off the gear's top corner, so the gear shows whole", () => {
        const styles = fs.readFileSync(path.join(here, '../styles.css'), 'utf8');
        const start = styles.indexOf('.fm-cog-badge {');
        const badge = styles.slice(start, styles.indexOf('}', start));
        expect(start).toBeGreaterThan(-1);
        expect(badge).toMatch(/top:\s*-\d+px/);
        expect(badge).toMatch(/right:\s*-\d+px/);
    });

    it('SETTINGS-444: breadcrumbs stay on one line, a chevron between, the last cut with an ellipsis', () => {
        expect(rule('.settings-crumbs ol')).not.toMatch(/flex-wrap:\s*wrap/);
        expect(rule('.settings-crumbs ol')).toMatch(/flex-wrap:\s*nowrap/);
        expect(rule('.settings-crumbs li + li::before')).toMatch(/content:\s*'›'/);
        const label = rule('.settings-crumb-label');
        expect(label).toMatch(/overflow:\s*hidden/);
        expect(label).toMatch(/text-overflow:\s*ellipsis/);
        expect(label).toMatch(/white-space:\s*nowrap/);
        expect(rule(".settings-crumbs [aria-current='page']")).toMatch(/min-width:\s*0/);
    });

    it('SETTINGS-485: a short step never shrinks and has no floor, only a long one gives way', () => {
        /* measured in Chromium and WebKit: a floor in ch padded the short steps and the last one
         * gave way; the aria-current rule's own flex beat the li rule */
        const step = rule('.settings-crumbs li');
        expect(step).toMatch(/flex:\s*0 0 auto/);
        expect(step).toMatch(/min-width:\s*0\s*;/);
        const current = rule(".settings-crumbs [aria-current='page']");
        expect(current).toMatch(/flex:\s*0 0 auto/);
        expect(current).not.toMatch(/flex:\s*0 1 auto/);
        expect(current).toMatch(/min-width:\s*0\s*;/);
        expect(rule('.settings-crumbs li.long')).toMatch(/flex:\s*0 1 auto/);
        expect(rule(".settings-crumbs .long[aria-current='page']")).toMatch(/flex:\s*0 1 auto/);
        expect(css).not.toMatch(/min-width:\s*min\(/);
        expect(rule('.settings-crumbs li + li::before')).toMatch(/flex:\s*none/);
        /* a linked step cuts its words like the last one */
        expect(rule('.settings-crumbs a')).toMatch(/min-width:\s*0/);
    });

    it('SETTINGS-495: the chevron is read as nothing, with the plain one kept for older browsers', () => {
        const chevron = rule('.settings-crumbs li + li::before');
        expect(chevron).toMatch(/content:\s*'›';[^}]*content:\s*'›'\s*\/\s*'';/);
    });

    it('SETTINGS-490: a game’s line sits close under its title', () => {
        expect(rule('.game-page > .game-system', pluginsCss)).toMatch(/margin-top:\s*-\d+px/);
    });

    it('SETTINGS-489: the Maps button sits beside the headline, not under it', () => {
        expect(rule('.game-maps-head', pluginsCss)).toMatch(
            /display:\s*flex[^}]*align-items:\s*center/,
        );
    });
});
