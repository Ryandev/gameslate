import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_PAGES } from '../settings/settings-route.js';
import { render } from '../testing/render.js';
import { settingsProps } from '../testing/settingsProps.js';
import { SettingsPage } from './SettingsPage.js';

/* STEAMENTRY-03: the ring on the control in focus is 3 px on every control of every Settings page,
 * whatever later rule in the stylesheets the app loads (main.tsx, in its order) also names it */

const SHEETS = [
    '../styles.css',
    '../widgets/guide.css',
    '../widgets/step-pictures.css',
    '../manual/manual.css',
    '../pad/pad.css',
    './settings-shell.css',
    './ai-setup.css',
    './settings-plugins.css',
    './needs-you.css',
    './settings-share.css',
];

const load = (files: readonly string[]) => {
    const style = document.createElement('style');
    style.textContent = files.map(f => readFileSync(path.resolve(__dirname, f), 'utf8')).join('\n');
    document.head.append(style);
};
beforeEach(() => {
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
});
afterEach(() => {
    vi.unstubAllGlobals();
    document.head.replaceChildren();
    document.body.replaceChildren();
    document.documentElement.removeAttribute('data-input');
});

/** The ring of what has the focus, and that of its row (a label draws the ring for its radio). */
const ringOf = (el: Element) => {
    const s = getComputedStyle(el);
    return `${s.outline}|${s.outlineOffset}`;
};

/* the light band: 3 px out and 3 px in of the outline (9 px) outside; inside a row only the 3 px
 * out of it (an inset 6 px), as rows are padded 8 px */
const bandOf = (ring: Element | null, inside: unknown): boolean => {
    const shadow = ring ? getComputedStyle(ring).boxShadow : '';
    return inside ? shadow.includes('inset') && shadow.includes('6px') : shadow.includes('9px');
};

describe('the focus ring is 3 px on every Settings page (STEAMENTRY-03)', () => {
    it.each([null, ...SETTINGS_PAGES])('STEAMENTRY-03: %s', async place => {
        /* jsdom applies the rules in the order of the sheets, as the app loads them (main.tsx) */
        load(SHEETS);
        const r = render(<SettingsPage {...settingsProps()} />);
        document.body.append(r.container);
        window.location.hash = place === null ? '' : `#settings/${place}`;
        await act(async () => {
            window.dispatchEvent(new HashChangeEvent('hashchange'));
            await Promise.resolve();
        });
        const bad: string[] = [];
        for (const pad of [false, true]) {
            if (pad) document.documentElement.dataset.input = 'pad';
            for (const el of r.container.querySelectorAll<HTMLElement>(
                'a[href], button:not([disabled]), input:not([disabled]), summary',
            )) {
                el.focus();
                if (document.activeElement !== el) continue;
                const ring = el.matches('input[type="radio"]') ? el.closest('label') : el;
                const got = ring ? ringOf(ring) : '';
                /* a link-like button's and a list row's ring is inside its box, which nothing clips */
                const inside =
                    el.matches('.text-link-btn, .choice-row input') || el.closest('.settings-list');
                /* the band is a shadow, inside for an inside ring (the outline's dark sits in the middle of it) */
                const band = bandOf(ring, inside);
                if (!band || got !== `3px solid var(--ring-dark)|${inside ? '-3px' : '3px'}`)
                    bad.push(`${el.tagName}.${el.className} ${got}`);
            }
        }
        expect(bad).toEqual([]);
    });
});

/* jsdom applies rules in the order of the sheets and does not weigh selectors, as a browser does:
 * so the weight is kept out of it. The ring is drawn by the rules that lead with `html` (heavier
 * than any other of Settings' own), and no other rule that names Settings, a choice row or a
 * link-like button may draw a different ring on focus. */
describe('no other rule draws a different ring (STEAMENTRY-03)', () => {
    it('STEAMENTRY-03: every focus rule of the Settings sheets and the choice rows that draws an outline is the one 3 px ring', () => {
        const rules: Array<{ sel: string; body: string }> = [];
        for (const f of [
            './settings-shell.css',
            './ai-setup.css',
            './settings-plugins.css',
            './needs-you.css',
            './settings-share.css',
            '../styles.css',
        ]) {
            const css = readFileSync(path.resolve(__dirname, f), 'utf8').replace(
                /\/\*[\s\S]*?\*\//g,
                '',
            );
            for (const m of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g))
                rules.push({ sel: m[1] ?? '', body: m[2] ?? '' });
        }
        const ours = rules.filter(r => /outline/.test(r.body) && /^\s*html\b/.test(r.sel));
        expect(ours.length).toBeGreaterThan(3);
        const others = rules
            .filter(r => /outline/.test(r.body) && !/^\s*html\b/.test(r.sel))
            .filter(
                r =>
                    /:focus/.test(r.sel) &&
                    /settings|choice-row|text-link-btn|tool-btn|fm-input/.test(r.sel),
            )
            .filter(r => !/outline:\s*(3px solid var\(--ring-dark[,)]|none)/.test(r.body));
        expect(others.map(r => r.sel.trim())).toEqual([]);
    });
});
