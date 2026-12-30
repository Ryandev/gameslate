// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    DEMO_PATH,
    FEATURES,
    TABS,
    INSTALL_URL,
    RELEASES_URL,
    REPO_URL,
    SHOTS,
    TRUST,
    renderSitePage,
    stockThemeBlock,
} from '../tools/site/page.mjs';
import { stockTheme } from './stock-theme.js';

/* The Pages site's front page (docs/specs/site.md), as built: what it says and what it loads. */
const html = renderSitePage();
const doc = new DOMParser().parseFromString(html, 'text/html');
const text = (doc.body.textContent ?? '').replace(/\s+/g, ' ');
const hrefs = [...doc.querySelectorAll('a')].map(a => a.getAttribute('href'));

describe("the site's front page", () => {
    it('BROWSER-08: says which browsers it is for, and that Firefox is untested', () => {
        expect(text).toContain(
            "Chrome, Edge or Safari, in a version from the last two years. Firefox may work, but we haven't tested it.",
        );
    });

    it('SITE-01: its first button is "Try the live demo", and opens the demo in its own folder', () => {
        const first = doc.querySelector('main a.btn');
        expect(first?.textContent).toBe('Try the live demo');
        expect(first?.getAttribute('href')).toBe(DEMO_PATH);
        expect(DEMO_PATH).toBe('demo/');
    });

    it('SITE-02: it names every feature that ships, and never macOS', () => {
        const ids = [...TABS, ...FEATURES, ...TRUST].map(f => f.id);
        expect(ids).toEqual([
            'map',
            'inventory',
            'missions',
            'reference',
            'chat',
            'guide',
            'spoilers',
            'screens',
            'private',
            'plugins',
            'updates',
            'platforms',
        ]);
        for (const words of [
            /map that follows you/i,
            /\bInventory\b/,
            /\bMissions\b/,
            /your own guide in a tab/i,
            /\bRef\b/,
            /own key/i,
            /Spoilers/,
            /phones and tablets/i,
            /Private unless you ask/,
            /plugin per game and console/i,
            /Signed updates/,
            /Windows and Linux/,
        ])
            expect(text).toMatch(words);
        /* each tab's section and each card on the page, once */
        expect(doc.querySelectorAll('section[data-tab]')).toHaveLength(TABS.length);
        expect(doc.querySelectorAll('[data-feature]')).toHaveLength(FEATURES.length + TRUST.length);
        expect(html).not.toMatch(/mac ?os|os x|apple silicon/i);
        /* Chat sends the game's state to the AI the player picks: "nothing leaves" is never
         * claimed without saying so */
        const unqualified = text
            .split(/(?<=[.!?])\s+/)
            .filter(s => /nothing\b[^.]*\bleaves|sends nothing/i.test(s) && !/\bChat\b/.test(s));
        expect(unqualified).toEqual([]);
    });

    it('SITE-03: it says how to get it on Windows and on Linux, and links the release, the install steps and the source', () => {
        expect(hrefs).toEqual(expect.arrayContaining([RELEASES_URL, INSTALL_URL, REPO_URL]));
        const get = doc.getElementById('get')?.textContent ?? '';
        expect(get).toMatch(/Windows[\s\S]*Setup\.exe/);
        expect(get).toMatch(/Linux[\s\S]*paste the one line/);
    });

    it('SITE-04: its policy is the first element of its head, its own origin only and no script; it has no script, and links leave only to the project', () => {
        const head = doc.head.firstElementChild;
        expect(head?.getAttribute('http-equiv')).toBe('Content-Security-Policy');
        const csp = head?.getAttribute('content') ?? '';
        expect(csp).toContain("default-src 'self'");
        expect(csp).toContain("script-src 'none'");
        expect(csp).not.toMatch(/https?:|\*/);
        expect(doc.querySelectorAll('script')).toHaveLength(0);
        expect(html).not.toMatch(/\son[a-z]+=/i);
        /* what the page loads is its own */
        for (const el of doc.querySelectorAll('[src], link[href]')) {
            expect(el.getAttribute('src') ?? el.getAttribute('href')).not.toMatch(
                /^(https?:)?\/\//,
            );
        }
        /* where it links away: the project's own repository only */
        for (const h of hrefs.filter(h => /^https?:/.test(h ?? ''))) {
            expect(h?.startsWith(REPO_URL)).toBe(true);
        }
        /* and an outside link carries no referrer */
        for (const a of doc.querySelectorAll('a[href^="http"]')) {
            expect(a.getAttribute('rel')).toContain('noreferrer');
        }
    });

    it('SITE-05: every picture is one the build takes from the demo, with a text alternative', () => {
        const imgs = [...doc.querySelectorAll('img')].filter(i =>
            i.getAttribute('src')?.startsWith('shots/'),
        );
        expect(imgs.map(i => i.getAttribute('src')).sort()).toEqual(
            SHOTS.map(s => `shots/${s.file}`).sort(),
        );
        for (const i of imgs) expect(i.getAttribute('alt')?.length).toBeGreaterThan(20);
        for (const s of SHOTS) expect(s.alt).toMatch(/Freedoom/);
    });

    it("SITE-06: its sheet starts with the app's stock theme, every variable of it, as the app has it", () => {
        const css = fs.readFileSync(
            path.resolve(import.meta.dirname, '../packages/web/src/styles.css'),
            'utf8',
        );
        const block = stockThemeBlock(css);
        for (const [name, value] of stockTheme()) {
            expect(block.replace(/\s+/g, ' ').toLowerCase()).toContain(`${name}: ${value}`);
        }
        expect(() => stockThemeBlock('body { color: red }')).toThrow(/no :root block/);
        /* and the app's fonts, from the site itself */
        expect([...doc.querySelectorAll('link')].map(l => l.getAttribute('href'))).toContain(
            'fonts/fonts.css',
        );
    });
});
