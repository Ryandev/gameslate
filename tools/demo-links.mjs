/*
 * DEMO-82: no link on a page the demo opens is the browser's own blue. A link whose sheet gives it no
 * colour is drawn rgb(0, 0, 238), which on the app's dark cards is 1.8:1: there, and unreadable. Every
 * context of a browser is watched, so a page needs no check of its own to be held.
 */
import { currentPart, inPart } from './demo-reach.mjs';

/* what Chromium, WebKit and Firefox draw a link in where no sheet says; `:visited` isn't told to a page */
const DEFAULT_LINK = 'rgb(0, 0, 238)';
const LOOK_EVERY_MS = 250;

/* Runs in the page, before it: tells each link drawn in the default colour, once by its words. Only the app's
 * own pages are looked at, never a guide's inside its frame. */
export function lookForLinks([colour, everyMs]) {
    if (window.top !== window) return;
    const told = new Set();
    const look = () => {
        for (const a of document.querySelectorAll('a[href]')) {
            const words = (a.textContent ?? '').trim();
            if (words === '' || told.has(words) || a.getClientRects().length === 0) continue;
            if (window.getComputedStyle(a).color !== colour) continue;
            told.add(words);
            window.mabelDefaultLink(`"${words.slice(0, 60)}" on ${window.location.hash || '#'}`);
        }
    };
    window.setInterval(look, everyMs);
}

/** The browser, telling `found` of each link in the default colour on any page it opens, as the part of
 * the demo that opened it (`demo-reach.mjs`). */
export function watchLinks(browser, found) {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async opts => {
        const part = currentPart();
        const ctx = await newContext(opts);
        await ctx.exposeBinding('mabelDefaultLink', (_from, where) => {
            inPart(part, () => found(where));
        });
        await ctx.addInitScript(lookForLinks, [DEFAULT_LINK, LOOK_EVERY_MS]);
        return ctx;
    };
    return browser;
}
