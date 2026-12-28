/*
 * Every outline of a drawn pad in the body's own ink, used or not (PADREF-98). `measureOutlines` runs
 * in the page; the rest is plain. Called by ui-check-pad-phone.mjs over every pad.
 */
import { channels, contrast } from './css-colour.mjs';

/** the least a part that is no button is seen at on the body */
const DECOR = 3;

/** Runs in the page: each stroked outline of the pad, and the body's own stroke and fill. */
export function measureOutlines() {
    const svg = document.querySelector('.pad-board .pad-svg');
    const style = el => window.getComputedStyle(el);
    const body = svg?.querySelector('.pad-body');
    if (!body) return null;
    const shapes = [
        ...svg.querySelectorAll('.pad-k-outline:not(.is-fill), .pad-k-inner, .pad-k-hidden'),
    ];
    return {
        body: { stroke: style(body).stroke, fill: style(body).fill },
        outlines: shapes.map(el => {
            const button = el.closest('[data-button]');
            return {
                id: button?.dataset.button ?? '',
                unused: button?.classList.contains('is-faint') ?? false,
                stroke: style(el).stroke,
                width: parseFloat(style(el).strokeWidth),
                opacity: Number(style(el).opacity),
            };
        }),
        decor: [...svg.querySelectorAll('.pad-k-decor')].map(el => ({
            stroke: style(el).stroke,
            opacity: Number(style(el).opacity),
        })),
    };
}

/** An outline paler than the body's or not drawn, a part under 3:1, or no unused button seen. */
export function outlineProblems(m) {
    if (!m) return ['no pad to measure the outlines of'];
    const problems = m.outlines
        .filter(o => o.stroke !== m.body.stroke || !(o.width > 0) || o.opacity < 1)
        .map(o => `${o.id}'s outline is not drawn as the controller's own (${o.stroke})`);
    if (!m.outlines.some(o => o.unused)) problems.push('no unused button was measured');
    const under = channels(m.body.fill);
    for (const d of m.decor) {
        const mixed = channels(d.stroke).map(
            (c, i) => c * d.opacity + (under[i] ?? 0) * (1 - d.opacity),
        );
        const seen = contrast(`rgb(${mixed.join(', ')})`, m.body.fill);
        if (seen < DECOR) problems.push(`a part that is no button is ${seen.toFixed(2)}:1`);
    }
    return problems;
}
