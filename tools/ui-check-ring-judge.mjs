/*
 * The verdict of tools/ui-check-ring.mjs on Settings' focus ring (STEAMENTRY-03), apart from the
 * browser so a test can feed it made-up measurements. A ring keeps 3:1 against what is behind it
 * (WCAG 1.4.11): at least one of its colours, the outline's or a shadow's, must reach it, so a
 * dark outline on a light band passes on a pale card and on a dark one. What is behind is the
 * first opaque background up from the control, translucent ones laid over it.
 */

import { channels, contrast } from './css-colour.mjs';

/** @typedef {{ left: number, top: number, right: number, bottom: number }} Rect */

export const RING_MIN_CONTRAST = 3;

/* a colour's opacity, 0 to 1: `rgba(r, g, b, a)` or `color(srgb r g b / a)`; opaque when none is named */
function alphaOf(css) {
    const text = css.trim();
    if (text === 'transparent') return 0;
    const slash = text.match(/\/\s*([\d.]+)(%?)\s*\)$/);
    if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
    const comma = text.match(/^rgba\(\s*[\d.]+[,\s]+[\d.]+[,\s]+[\d.]+[,\s]+([\d.]+)\s*\)$/);
    return comma ? Number(comma[1]) : 1;
}

/**
 * What the layers add up to: the colours of the control and its ancestors, nearest first, laid over
 * each other down to the first opaque one.
 * @param {readonly string[]} layers CSS colours as the browser reports them
 * @returns {string | null} `rgb(r, g, b)`, or null when no layer is opaque (nothing to measure against)
 */
export function effectiveBackground(layers) {
    const stack = [];
    for (const layer of layers) {
        const a = alphaOf(layer);
        if (a === 0) continue;
        stack.push({ rgb: channels(layer), a });
        if (a >= 0.99) break;
    }
    const last = stack.at(-1);
    if (!last || last.a < 0.99) return null;
    let mixed = last.rgb;
    for (const over of stack.slice(0, -1).reverse())
        mixed = over.rgb.map((c, k) => c * over.a + mixed[k] * (1 - over.a));
    return `rgb(${mixed.map(Math.round).join(', ')})`;
}

/** The colours a ring is drawn in, from computed `outline-*` and `box-shadow` (a shadow list holds
 * a colour, then its lengths, as the browser reports it; lengths all zero draw nothing). */
export function ringColours(style) {
    const found = [];
    if (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0)
        found.push(style.outlineColor);
    const shadows =
        style.boxShadow === 'none' ? [] : style.boxShadow.split(/,\s*(?=(?:rgba?|color)\()/);
    for (const shadow of shadows) {
        const colour = shadow.match(/^(?:rgba?\([^)]*\)|color\([^)]*\))/)?.[0];
        const lengths = shadow.replace(colour ?? '', '').match(/-?[\d.]+px/g) ?? [];
        const spread = Number.parseFloat(lengths[3] ?? '0');
        if (colour && spread !== 0) found.push(colour);
    }
    return found;
}

/**
 * @param {readonly { name: string, ring: readonly string[], behind: readonly (readonly string[])[] }[]} controls
 *   each control's name, its ring colours and the layers behind it (one list of layers nearest first
 *   for each place the ring is drawn: outside the control, inside it)
 * @returns {string[]} what is wrong; empty when every ring holds, and a failure when nothing was measured
 */
export function ringProblems(controls) {
    if (controls.length === 0) return ['ring contrast: no control was measured'];
    const problems = [];
    for (const c of controls) {
        if (c.ring.length === 0) {
            problems.push(`ring contrast: ${c.name} has no ring`);
            continue;
        }
        for (const layers of c.behind) {
            const back = effectiveBackground(layers);
            if (back === null) {
                problems.push(
                    `ring contrast: ${c.name} has no opaque background behind it to measure against`,
                );
                continue;
            }
            const best = Math.max(...c.ring.map(colour => contrast(colour, back)));
            if (best < RING_MIN_CONTRAST)
                problems.push(
                    `ring contrast: ${c.name} is ${best.toFixed(2)}:1 against ${back} (want ${RING_MIN_CONTRAST}:1), ring ${c.ring.join(' + ')}`,
                );
        }
    }
    return problems;
}

/** How far a ring reaches outside its control's box: an outline's offset and width, or a shadow's
 * spread, whichever is more; a ring drawn inside reaches nothing. Lengths in px. */
export function ringReach({ outlineOffset, outlineWidth, shadowSpread }) {
    const outline = outlineOffset < 0 ? 0 : outlineOffset + outlineWidth;
    return Math.max(outline, shadowSpread, 0);
}

const OVERLAP_PX = 1;

/**
 * The words a ring must stay clear of: for each focused control, the ring's box (its own box grown
 * by its reach) and the text rects of the line it stands in; its own words (`own`: inside the control
 * or its row) are never counted, as a ring inside its row lies over them by design.
 * @param {readonly { name: string, box: Rect, reach: number, texts: readonly (Rect & { own?: boolean })[] }[]} controls
 * @returns {string[]} what is wrong; a failure when nothing was measured
 */
export function ringOverlapProblems(controls) {
    if (controls.length === 0) return ['ring overlap: no control was measured'];
    const problems = [];
    for (const c of controls) {
        const ring = {
            left: c.box.left - c.reach,
            top: c.box.top - c.reach,
            right: c.box.right + c.reach,
            bottom: c.box.bottom + c.reach,
        };
        const hit = c.texts.find(
            t =>
                !t.own &&
                Math.min(ring.right, t.right) - Math.max(ring.left, t.left) > OVERLAP_PX &&
                Math.min(ring.bottom, t.bottom) - Math.max(ring.top, t.top) > OVERLAP_PX,
        );
        if (hit) problems.push(`ring overlap: ${c.name}'s ring covers words beside it`);
    }
    return problems;
}

/**
 * The subjects a run must have measured, each a fragment of a measured control's name: a check that
 * never met one of them proved nothing about it (the bar's "Settings → Plugins" button stands in a
 * sentence, so it is what shows that a ring covers no neighbouring word; the games link stands alone).
 * @param {readonly { name: string }[]} measured
 * @param {readonly { what: string, fragment: string }[]} required
 * @returns {string[]} one line for each subject not met, which fails the run
 */
export function unmetSubjects(measured, required) {
    return required
        .filter(r => !measured.some(m => m.name.includes(r.fragment)))
        .map(r => `the ring check never met its subject: ${r.what} was not measured`);
}
