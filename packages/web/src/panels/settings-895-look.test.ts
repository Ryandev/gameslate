import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* The look of the Settings pages the lead reviewed at 390 px (#895 part A), held as the CSS says it:
 * what only a browser can show (the pixels) is the Thinkpad's. */
const here = import.meta.dirname;
const plugins = fs.readFileSync(path.join(here, 'settings-plugins.css'), 'utf8');
const shell = fs.readFileSync(path.join(here, 'settings-shell.css'), 'utf8');

/** The declarations of the rule whose selector is exactly `selector`, in `source`. */
export function rule(source: string, selector: string): string {
    const start = source.indexOf(`\n${selector} {`);
    if (start < 0) throw new Error(`no rule for ${selector}`);
    return source.slice(start, source.indexOf('}', start));
}

describe('SETTINGS-580: Reading now and Never read are cards with room around their words', () => {
    it('pads them as the other cards are, 12 px by 14 px, in the strong border and the 16 px corner', () => {
        const card = rule(plugins, '.settings-page :is(.reading-now, .never-read)');
        expect(card).toContain('padding: 12px 14px');
        expect(card).toContain('border: 1px solid var(--border-strong)');
        expect(card).toContain('border-radius: 16px');
    });
});

/** `--name: #rrggbb` as the Settings' own look sets it. */
const token = (name: string): string => {
    const found = new RegExp(`\\n\\s+--${name}:\\s*(#[0-9a-f]{6});`).exec(shell);
    if (found?.[1] === undefined) throw new Error(`no --${name} in the Settings look`);
    return found[1];
};
const luminance = (hex: string): number => {
    const lin = (i: number): number => {
        const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(0) + 0.7152 * lin(1) + 0.0722 * lin(2);
};
const contrast = (a: string, b: string): number => {
    const [x, y] = [luminance(a), luminance(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

describe('SETTINGS-581: links on a card are readable and the boxes are touch-sized', () => {
    it('writes a link on a card in the link colour, which is 4.5:1 on the card', () => {
        const link = rule(shell, '.settings-own .settings-plate .text-link-btn');
        expect(link).toContain('color: var(--accent-text)');
        expect(contrast(token('accent-text'), token('surface'))).toBeGreaterThanOrEqual(4.5);
        // the page theme's trim, which `[data-frame='page'] .text-link-btn` takes, is what it was not
        expect(contrast(token('trim'), token('surface'))).toBeLessThan(4.5);
    });
    it('makes the boxes and Test 44 px high', () => {
        expect(rule(shell, '.settings-own .ai-section :is(.fm-input, .tool-btn)')).toMatch(
            /min-height:\s*44px/,
        );
    });
});

describe('SETTINGS-870: the Tabs page’s waiting Chat row has a 44 px link', () => {
    it('makes the link a 44 px box', () => {
        expect(rule(shell, '.settings-own .tabs-waiting a')).toMatch(/min-height:\s*44px/);
    });

    it('SETTINGS-870: draws it in the app’s link colour, not the browser’s blue', () => {
        expect(rule(shell, '.settings-own .tabs-waiting a')).toMatch(
            /color:\s*var\(--accent-text\)/,
        );
    });
});

describe('SETTINGS-861: the Report a problem button is 44 px high', () => {
    it('gives the page’s button a 44 px box', () => {
        expect(rule(shell, '.settings-own .about-text .tool-btn')).toMatch(/min-height:\s*44px/);
    });
});

describe('SETTINGS-582: of two long breadcrumb steps the later one gives way', () => {
    it('keeps a long step whole when a long step follows it', () => {
        expect(rule(shell, '.settings-crumbs li.long:has(~ li.long)')).toMatch(/flex:\s*0 0 auto/);
    });
});

describe('SETTINGS-585: a popup’s buttons sit side by side, a page’s stay stacked', () => {
    it('lays a popup’s buttons in a row on the right, wrapping to a stack only when they do not fit', () => {
        const popup = rule(shell, '.settings-btns-popup');
        expect(popup).toContain('display: flex');
        expect(popup).toContain('flex-wrap: wrap');
        expect(popup).toContain('justify-content: flex-end');
        expect(popup).toContain('align-items: stretch');
    });
    it('keeps the page group stacked in one width, on the right', () => {
        const page = rule(shell, '.settings-btns');
        expect(page).toContain('display: grid');
        expect(page).toContain('justify-items: stretch');
        expect(page).toContain('justify-content: end');
    });
});
