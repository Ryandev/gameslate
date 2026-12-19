import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANDING_COLOURS, landingPage } from '../packages/daemon/src/tls/landing-page.js';
import { contrast } from '../tools/css-colour.mjs';

/*
 * The landing page's colours are copies of the web app's stock dark theme (PAIRING-46), as the
 * daemon can't import the web app's CSS: these fail when the two drift, or when the copy stops
 * reading at WCAG AA.
 */

const STYLES = path.resolve(import.meta.dirname, '../packages/web/src/styles.css');

/** The web app's stock theme: the variables of the stylesheet's first `:root` block. */
function stockTheme(): Map<string, string> {
    const css = fs.readFileSync(STYLES, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1];
    if (root === undefined) throw new Error(`no :root block in ${STYLES}`);
    return new Map(
        [...root.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [
            name ?? '',
            (value ?? '').trim().toLowerCase(),
        ]),
    );
}

const WCAG_AA_TEXT = 4.5;

describe("the landing page's colours", () => {
    it("PAIRING-46: are the web app's stock theme's", () => {
        const theme = stockTheme();
        for (const [name, value] of Object.entries(LANDING_COLOURS))
            expect({ name, value: theme.get(name) }).toEqual({ name, value });
    });

    it.each([
        ['text', '--ink', '--app-bg'],
        ['notes', '--muted', '--app-bg'],
        ['links', '--accent', '--app-bg'],
        ['the Continue button', '--ink-on-accent', '--accent'],
        ['the device buttons', '--ink', '--surface'],
    ] as const)('PAIRING-46: %s read at WCAG AA', (_, ink, ground) => {
        expect(contrast(LANDING_COLOURS[ink], LANDING_COLOURS[ground])).toBeGreaterThanOrEqual(
            WCAG_AA_TEXT,
        );
    });

    it("PAIRING-46: are dark only, as the app is (THEME-01), with the browser's bar in the page's colour", () => {
        const html = landingPage({
            authorityName: 'GameSlate on chimeraos 2026-12-18',
            host: 'chimeraos.local:4310',
            hostname: 'chimeraos.local',
            namedHost: null,
        });
        expect(html).toContain('color-scheme: dark;');
        expect(html).not.toContain('light dark');
        expect(html).toContain(
            `<meta name="theme-color" content="${LANDING_COLOURS['--app-bg']}">`,
        );
    });
});
