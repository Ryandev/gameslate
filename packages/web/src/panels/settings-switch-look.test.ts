import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const here = import.meta.dirname;
const styles = fs.readFileSync(path.join(here, '../styles.css'), 'utf8');
const plugins = fs.readFileSync(path.join(here, 'settings-plugins.css'), 'utf8');
const mapOptions = fs.readFileSync(path.join(here, '../map/MapOptions.tsx'), 'utf8');
const shell = fs.readFileSync(path.join(here, 'settings-shell.css'), 'utf8');

/** The declarations of the rule whose selector is exactly `selector`, in `source`. */
function rule(source: string, selector: string): string {
    const start = source.indexOf(`\n${selector} {`);
    if (start < 0) throw new Error(`no rule for ${selector}`);
    return source.slice(start, source.indexOf('}', start));
}

const px = (declarations: string, property: string): number => {
    const found = new RegExp(`(?:^|[\\s;])${property}:\\s*([0-9.]+)px`).exec(declarations);
    if (found === null) throw new Error(`no ${property} in ${declarations}`);
    return Number(found[1]);
};

describe('SETTINGS-500: an option row draws the approved green switch', () => {
    it('is a 52 by 30 px pill with a 22 px knob that moves right when on', () => {
        const pill = rule(styles, '.switch');
        expect(px(pill, 'width')).toBe(52);
        expect(px(pill, 'height')).toBe(30);
        expect(px(pill, 'border-radius')).toBe(15);
        const knob = rule(styles, '.switch::after');
        expect(px(knob, 'width')).toBe(22);
        expect(px(rule(styles, '.switch.on::after'), 'left')).toBeGreaterThan(px(knob, 'left'));
    });

    it('is green when on, from the one token that names the mock-up’s green', () => {
        expect(rule(styles, '.switch.on')).toContain('background: var(--switch-on)');
        expect(styles).toMatch(/--switch-on:\s*#58b875/i);
    });

    it('is no longer the square tick box', () => {
        expect(styles).not.toMatch(/\.chk\b/);
    });
});

describe('SETTINGS-502: a long word in a row never pushes the switch off the screen', () => {
    it('lets the row’s words break anywhere, and shrink, while the switch keeps its size', () => {
        const words = rule(styles, '.opt-row-label');
        expect(words).toContain('overflow-wrap: anywhere');
        expect(words).toMatch(/min-width:\s*0/);
        expect(rule(styles, '.switch')).toMatch(/flex:\s*none/);
    });
});

describe('SETTINGS-503: every page’s breadcrumbs stay on one line, Permissions’ included', () => {
    it('keeps the steps unwrapped and cuts a label short with an ellipsis, in the shared crumbs', () => {
        expect(rule(shell, '.settings-crumbs ol')).toMatch(/flex-wrap:\s*nowrap/);
        const label = rule(shell, '.settings-crumb-label');
        expect(label).toContain('text-overflow: ellipsis');
        expect(label).toContain('white-space: nowrap');
        expect(label).toContain('overflow: hidden');
    });
});

describe('SETTINGS-504: a row’s label is at least as large as its help line', () => {
    it('is the help line’s size or more', () => {
        const label = px(rule(styles, '.opt-row-label.has-line'), 'font-size');
        const help = px(rule(plugins, '.plugin-row-line'), 'font-size');
        expect(label).toBeGreaterThanOrEqual(help);
    });
});

describe('SETTINGS-482: every option row in the app is the one switch', () => {
    it('draws the Map’s option rows with the shared row, not a switch of its own', () => {
        expect(mapOptions).toContain("import { OptionToggle } from '../panels/PanelChrome.js'");
        expect(mapOptions).not.toMatch(/className=\{?[`'"]switch/);
        expect(mapOptions).not.toContain('function OptionSwitch');
    });
});

describe('SETTINGS-553: the front page’s switch row is a row like its neighbours', () => {
    const shell = fs.readFileSync(path.join(here, 'settings-shell.css'), 'utf8');
    it('has the settings row’s height and padding, its text size, and no card border', () => {
        const row = rule(shell, '.settings-row');
        const mine = rule(shell, '.settings-list .opt-row-btn.settings-row');
        expect(px(mine, 'min-height')).toBe(px(row, 'min-height'));
        expect(mine).toContain('padding: 8px 16px');
        expect(row).toContain('padding: 8px 16px');
        expect(px(mine, 'gap')).toBe(px(row, 'gap'));
        expect(mine).toContain('font-size: inherit');
        expect(mine).toMatch(/border:\s*0/);
    });
});

describe('SETTINGS-558: the refusal under the front page’s switch row has the row’s inset', () => {
    const shell = fs.readFileSync(path.join(here, 'settings-shell.css'), 'utf8');
    it('is 16 px in from each side and 8 px above the row’s bottom, like the row’s own padding', () => {
        const note = rule(shell, '.settings-row-note');
        expect(note).toContain('padding: 0 16px 8px');
        expect(note).toMatch(/margin:\s*0/);
    });
});
