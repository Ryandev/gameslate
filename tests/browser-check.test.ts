import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import { FEATURE_CHECK } from '../packages/daemon/src/tls/landing-page.js';

/*
 * The check that runs before the app (docs/specs/browser-check.md, #899): a plain ES5 file that
 * turns away a browser that can't run the app, in words, and does nothing in one that can.
 */

/* jsdom ships no types; a window of its own is what lets a test take a feature away */
interface Dom {
    window: { eval: (code: string) => unknown; document: Document };
}
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
    JSDOM: new (html: string, options?: { runScripts: 'outside-only' }) => Dom;
};
type JSDOM = Dom;

const WEB = path.resolve(import.meta.dirname, '../packages/web');
const SCRIPT = fs.readFileSync(path.join(WEB, 'public/browser-check.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');

const MESSAGE =
    'This browser is too old for GameSlate. Update it, or open this page in Chrome, Edge or Safari.';

/** Each needed feature, and the code that takes it away from a browser that has it. */
const TAKEN_AWAY: Readonly<Record<string, string>> = {
    modules: 'delete HTMLScriptElement.prototype.noModule',
    Promise: 'delete window.Promise',
    fetch: 'delete window.fetch',
    WebSocket: 'delete window.WebSocket',
    Map: 'delete window.Map',
    Set: 'delete window.Set',
    ResizeObserver: 'delete window.ResizeObserver',
    'Array.prototype.at': 'delete Array.prototype.at',
    'Array.prototype.flatMap': 'delete Array.prototype.flatMap',
    'Object.fromEntries': 'delete Object.fromEntries',
};

/** A page like the app's, in a browser with every needed feature but the one taken away. */
function pageWithout(feature: string | undefined): JSDOM {
    const dom = new JSDOM(
        '<!doctype html><html lang="en"><body><div id="app"></div></body></html>',
        { runScripts: 'outside-only' },
    );
    /* what jsdom lacks and a current browser has */
    dom.window.eval(`
        HTMLScriptElement.prototype.noModule = false;
        window.fetch = function () {};
        window.ResizeObserver = function () {};
        Array.prototype.at = Array.prototype.at || function () {};
        ${feature === undefined ? '' : TAKEN_AWAY[feature]}
    `);
    return dom;
}

const run = (dom: JSDOM) => dom.window.eval(SCRIPT);

describe('the browser check', () => {
    it.each(Object.keys(TAKEN_AWAY))(
        'BROWSER-03: without %s, the page says the browser is too old',
        feature => {
            const dom = pageWithout(feature);
            run(dom);
            const alert = dom.window.document.querySelector('[role="alert"]');
            expect(alert?.textContent).toContain(MESSAGE);
        },
    );

    it('BROWSER-04: with every needed feature, the page is left as it was', () => {
        const dom = pageWithout(undefined);
        const before = dom.window.document.documentElement.outerHTML;
        run(dom);
        expect(dom.window.document.documentElement.outerHTML).toBe(before);
    });

    it("BROWSER-04: never reads the browser's name", () => {
        expect(SCRIPT).not.toMatch(/userAgent|vendor|appVersion|platform|navigator/i);
    });

    it('BROWSER-05: holds nothing newer than ES5', () => {
        const problems = new Linter().verify(SCRIPT, {
            languageOptions: { ecmaVersion: 5, sourceType: 'script' },
        });
        expect(problems.filter(p => p.fatal)).toEqual([]);
        /* a parse alone passes a template string in a comment-free file only if it parses: belt */
        expect(SCRIPT).not.toMatch(/=>|\b(?:let|const|class)\s|`|\.\.\./);
    });

    it('BROWSER-06: sets its words through the DOM, announced, with the app element hidden', () => {
        const dom = pageWithout('Promise');
        run(dom);
        const doc = dom.window.document;
        expect(doc.querySelector('#app')?.hasAttribute('hidden')).toBe(true);
        expect(doc.querySelector('[role="alert"]')?.parentElement).toBe(doc.body);
        expect(SCRIPT).not.toMatch(
            /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/,
        );
    });

    it("BROWSER-07: the landing page's feature test is this file's, word for word", () => {
        const marked = /\/\* checks:begin \*\/([\s\S]*?)\/\* checks:end \*\//.exec(SCRIPT)?.[1];
        expect(marked).toBeDefined();
        /* prettier wraps lines in the file, not in the page's template: layout is not the text */
        const bare = (text: string) => text.replace(/\s+/g, '');
        expect(bare(FEATURE_CHECK)).toBe(bare(marked ?? ''));
    });

    it('BROWSER-01, BROWSER-02: the page has a noscript line, and loads the check as a classic script before the app', () => {
        const doc = new JSDOM(INDEX).window.document;
        expect(doc.querySelector('noscript')?.textContent).toMatch(/needs JavaScript/);
        const scripts = [...doc.querySelectorAll('script')];
        expect(scripts.map(s => [s.getAttribute('src'), s.getAttribute('type')])).toEqual([
            ['/browser-check.js', null],
            ['/src/main.tsx', 'module'],
        ]);
        expect(scripts.every(s => s.hasAttribute('src'))).toBe(true);
    });
});
