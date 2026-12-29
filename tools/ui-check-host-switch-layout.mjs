/*
 * What the offer to open GameSlate by its .local name must look like on the unpaired page, and the
 * browser bar beside the page's background (SHELL-21, PAIRING-100, THEME-09). Pure: it judges the
 * numbers `ui-check-host-switch.mjs` measures in the page, so tests/ui-check-host-switch.test.ts
 * can feed it made-up ones. `expect(label, ok, message)` records a failure.
 */

import { contrast, channels } from './css-colour.mjs';

export const MIN_TOUCH_PX = 44;
export const WCAG_AA_TEXT = 4.5;

/** In the page: where the offer, the code field and the bar are, whether its × is on screen and
 * reached by a tap, and the offer's colours beside the theme's. Null when the offer is not there. */
export function measureOffer() {
    const offer = document.querySelector('.host-switch-toast');
    if (!offer) return null;
    const head = document.querySelector('main .unpaired-head');
    const form = document.querySelector('main form');
    const close = offer.querySelector('.host-switch-close');
    const style = window.getComputedStyle(offer);
    const box = el => el.getBoundingClientRect();
    const hitAtCentre = el => {
        const r = box(el);
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    };
    const x = close && box(close);
    return {
        inline: offer.classList.contains('is-inline'),
        afterHead: head !== null && head.nextElementSibling === offer,
        headBottom: head ? box(head).bottom : null,
        offerTop: box(offer).top,
        offerBottom: box(offer).bottom,
        offerLeft: box(offer).left,
        offerRight: box(offer).right,
        fieldTop: form ? box(form).top : null,
        viewportWidth: window.innerWidth,
        bars: document.querySelectorAll('.fm-topbar').length,
        hasClose: close !== null,
        closeOnScreen:
            x !== null &&
            x.left >= 0 &&
            x.top >= 0 &&
            x.right <= window.innerWidth &&
            x.bottom <= window.innerHeight,
        closeReached: close !== null && close.contains(hitAtCentre(close)),
        ground: style.backgroundColor,
        ink: window.getComputedStyle(offer.querySelector('p')).color,
        surface: window
            .getComputedStyle(document.documentElement)
            .getPropertyValue('--surface')
            .trim(),
        buttons: [...offer.querySelectorAll('button')].map(b => [box(b).width, box(b).height]),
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
 * and heading, PAIRING-130) and above the field, with its × on screen and reached, in the theme's colours, its buttons 44 px or more. */
export function judgeOffer(label, n, expect) {
    expect(label, n.inline, 'the offer is not drawn in the page (.is-inline)');
    expect(label, n.afterHead, "the offer is not directly under the page's head");
    expect(
        label,
        n.headBottom !== null && n.offerTop >= n.headBottom,
        `the offer starts at ${n.offerTop}px, over the page's head (ends ${n.headBottom}px)`,
    );
    expect(
        label,
        n.fieldTop === null || n.offerBottom <= n.fieldTop,
        `the offer ends at ${n.offerBottom}px, under the code field's top ${n.fieldTop}px`,
    );
    expect(label, n.bars === 0, 'the unpaired page has a bar for the offer to lie over');
    expect(
        label,
        n.offerLeft >= 0 && n.offerRight <= n.viewportWidth,
        `the offer runs from ${n.offerLeft} to ${n.offerRight}px on a ${n.viewportWidth}px screen`,
    );
    expect(label, n.hasClose, 'it has no ×');
    expect(label, n.closeOnScreen, 'its × is off the screen');
    expect(label, n.closeReached, 'a tap at its × reaches something else');
    expect(
        label,
        channels(n.ground).join() === channels(n.surface).join(),
        `the offer is drawn on ${n.ground}, not the theme's surface ${n.surface}`,
    );
    expect(
        label,
        contrast(n.ink, n.ground) >= WCAG_AA_TEXT,
        `its text is ${contrast(n.ink, n.ground).toFixed(2)}:1 on its ground`,
    );
    expect(
        label,
        n.buttons.length === 2 &&
            n.buttons.every(([w, h]) => w >= MIN_TOUCH_PX && h >= MIN_TOUCH_PX),
        `its buttons are ${n.buttons.map(b => b.map(Math.round).join('×')).join(', ')} px`,
    );
}

/** A check that never met its subject fails, and says so (docs/testing.md): the offer was not
 * measured, so there is nothing to judge. */
export function judgeMet(label, measured, expect) {
    expect(label, measured !== null, 'the offer never appeared on the unpaired page: not checked');
    return measured !== null;
}
