/*
 * DEMO-82: no link on a page the demo opens is in the browser's own link colour. A link whose sheet gives
 * it none is drawn in it: rgb(0, 0, 238) on a light page and in an older Safari, 1.8:1 on the app's dark
 * cards, and a pale blue on a dark page in today's browsers. So the page itself is asked. Every context of
 * a browser is watched, so a page needs no check of its own to be held.
 */
import { currentPart, inPart } from './demo-reach.mjs';

const LOOK_EVERY_MS = 250;

/* Runs in the page, before it: tells each link drawn in the browser's own colour, once by its words.
 * Only the app's
 * own pages are looked at, never a guide's inside its frame. */
export function lookForLinks(everyMs) {
    if (window.top !== window) return;
    /* the browser's own colour, for each `color-scheme` a link is under: read from a link no sheet colours */
    const own = new Map();
    const ownColour = scheme => {
        const known = own.get(scheme);
        if (known !== undefined) return known;
        const probe = document.createElement('a');
        probe.href = '#';
        probe.dataset.linkProbe = '';
        probe.style.setProperty('color', 'revert', 'important');
        probe.style.colorScheme = scheme;
        document.documentElement.append(probe);
        const { color } = window.getComputedStyle(probe);
        probe.remove();
        own.set(scheme, color);
        return color;
    };
    const told = new Set();
    const look = () => {
        for (const a of document.querySelectorAll('a[href]')) {
            const words = (a.textContent ?? '').trim();
            if (words === '' || told.has(words) || a.getClientRects().length === 0) continue;
            const { color, colorScheme } = window.getComputedStyle(a);
            if (color !== ownColour(colorScheme)) continue;
            told.add(words);
            window.mabelDefaultLink(`"${words.slice(0, 60)}" on ${window.location.hash || '#'}`);
        }
    };
    window.setInterval(look, everyMs);
}

/** The browser, telling `found` of each link in the browser's own colour on any page it opens, as the part of
 * the demo that opened it (`demo-reach.mjs`). */
export function watchLinks(browser, found) {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async opts => {
        const part = currentPart();
        const ctx = await newContext(opts);
        await ctx.exposeBinding('mabelDefaultLink', (_from, where) => {
            inPart(part, () => found(where));
        });
        await ctx.addInitScript(lookForLinks, LOOK_EVERY_MS);
        return ctx;
    };
    return browser;
}
