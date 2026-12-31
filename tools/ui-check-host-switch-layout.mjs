/*
 * What the offer to open Mabel by its .local name must look like on the unpaired page, and the
 * browser bar beside the page's background (SHELL-21, PAIRING-100, THEME-09). Pure: it judges the
 * numbers `ui-check-host-switch.mjs` measures in the page, so tests/ui-check-host-switch.test.ts
 * can feed it made-up ones. `expect(label, ok, message)` records a failure.
 */

import { contrast, channels } from './css-colour.mjs';

export const MIN_TOUCH_PX = 44;
export const WCAG_AA_TEXT = 4.5;
/* the web app's own (hostSwitch.ts), copied because a tool can't load its TypeScript: the test
 * beside this fails when they differ */
export const LOOK_LIMIT_MS = 3000;

/** In the page: where the offer and the code field are, its two buttons, and its colours beside the
 * theme's. Null when the offer is not there. */
export function measureOffer() {
    const offer = document.querySelector('.name-offer');
    if (!offer) return null;
    const head = document.querySelector('main .unpaired-head');
    const form = document.querySelector('main form');
    const box = el => el.getBoundingClientRect();
    const buttons = [...offer.querySelectorAll('button')].map(b => {
        const words = document.createRange();
        words.selectNodeContents(b);
        const [r, w, s] = [box(b), box(words), window.getComputedStyle(b)];
        return {
            words: b.textContent,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
            wordsInside:
                w.left >= r.left && w.right <= r.right && w.top >= r.top && w.bottom <= r.bottom,
            ground: s.backgroundColor,
            ink: s.color,
        };
    });
    return {
        afterHead: head !== null && head.nextElementSibling === offer,
        headBottom: head ? box(head).bottom : null,
        offerTop: box(offer).top,
        offerBottom: box(offer).bottom,
        offerLeft: box(offer).left,
        offerRight: box(offer).right,
        fieldTop: form ? box(form).top : null,
        viewportWidth: window.innerWidth,
        ground: window.getComputedStyle(offer).backgroundColor,
        ink: window.getComputedStyle(offer.querySelector('p')).color,
        surface: window
            .getComputedStyle(document.documentElement)
            .getPropertyValue('--surface')
            .trim(),
        accent: window
            .getComputedStyle(document.documentElement)
            .getPropertyValue('--accent')
            .trim(),
        buttons,
    };
}

/** In the app: the browser bar's colour (`theme-color`) beside the page's background. */
export function measureBar() {
    return {
        barColour: document.querySelector('meta[name="theme-color"]')?.content ?? 'none',
        appBg: window
            .getComputedStyle(document.documentElement)
            .getPropertyValue('--app-bg')
            .trim(),
    };
}

/** THEME-09: the browser's bar is the page's background. */
export function judgeBar(label, n, expect) {
    expect(
        label,
        n.barColour !== 'none' && channels(n.barColour).join() === channels(n.appBg).join(),
        `the browser's bar is ${n.barColour}, the page ${n.appBg}`,
    );
}

/** SHELL-21, PAIRING-100: the offer sits directly under the unpaired page's head (its icon, name
 * and heading, PAIRING-130) and above the field, in the theme's colours. Opening the name is its
 * first button, the accent's; staying is the second, plain; each 44 px or more, its words inside it. */
export function judgeOffer(label, n, expect) {
    expect(label, n.afterHead, "the offer is not directly under the page's head");
    expect(
        label,
        n.headBottom !== null && n.offerTop >= n.headBottom,
        `the offer starts at ${n.offerTop}px, over the page's head (ends ${n.headBottom}px)`,
    );
    expect(
        label,
        n.fieldTop !== null && n.offerBottom <= n.fieldTop,
        `the offer ends at ${n.offerBottom}px, under the code field's top ${n.fieldTop}px`,
    );
    expect(
        label,
        n.offerLeft >= 0 && n.offerRight <= n.viewportWidth,
        `the offer runs from ${n.offerLeft} to ${n.offerRight}px on a ${n.viewportWidth}px screen`,
    );
    const same = (a, b) => channels(a).join() === channels(b).join();
    expect(
        label,
        same(n.ground, n.surface),
        `the offer is drawn on ${n.ground}, not the theme's surface ${n.surface}`,
    );
    const readable = (what, ink, ground) =>
        expect(
            label,
            contrast(ink, ground) >= WCAG_AA_TEXT,
            `${what} is ${contrast(ink, ground).toFixed(2)}:1 on its ground`,
        );
    readable('its text', n.ink, n.ground);
    const [open, stay] = n.buttons;
    expect(
        label,
        n.buttons.map(b => b.words).join() === `Open ${n.name},Stay here and pair`,
        `its buttons are ${n.buttons.map(b => b.words).join(', ') || 'gone'}`,
    );
    if (open === undefined || stay === undefined) return;
    expect(label, open.bottom <= stay.top, 'opening the name is not above staying');
    expect(label, same(open.ground, n.accent), `Open is drawn on ${open.ground}, not the accent`);
    expect(label, !same(stay.ground, n.accent), 'staying looks like the main button');
    readable('Open', open.ink, open.ground);
    /* its ground is see-through: the offer's own is behind it */
    readable('Stay', stay.ink, n.ground);
    for (const b of n.buttons) {
        expect(
            label,
            b.width >= MIN_TOUCH_PX && b.height >= MIN_TOUCH_PX,
            `"${b.words}" is ${Math.round(b.width)}×${Math.round(b.height)}px`,
        );
        expect(label, b.wordsInside, `"${b.words}" runs out of its button`);
    }
}

/** A check that never met its subject fails, and says so (docs/testing.md): the offer was not
 * measured, so there is nothing to judge. */
export function judgeMet(label, measured, expect) {
    expect(label, measured !== null, 'the offer never appeared on the unpaired page: not checked');
    return measured !== null;
}
