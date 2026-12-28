/*
 * What the Missions pictures check holds about the trail's names on a page frame (docs/specs/missions.md,
 * MISSIONS-52), as a pure function of what the page measured, so a test can feed it colours and prove
 * it can fail (tests/ui-check-missions-trail-ink.test.ts).
 *
 * A measurement: { names: [{ state: 'done' | 'next' | 'later', colour }], pageTop, pageBottom }, the
 * colours as the browser reports them. A name passes by being at least 4.5:1 against the darkest of the
 * page's two ends and darker than it; never by being one named colour.
 */
import { contrast, luminance } from './css-colour.mjs';

export const MIN_NAME_CONTRAST = 4.5;
const STATES = ['done', 'next', 'later'];

export function trailInkProblems({ names, pageTop, pageBottom }) {
    const darkest = luminance(pageTop) < luminance(pageBottom) ? pageTop : pageBottom;
    const out = [];
    for (const state of STATES)
        if (!names.some(n => n.state === state))
            out.push(
                `MISSIONS-52: the check drew no ${state} step on the trail, so it judged none`,
            );
    for (const { state, colour } of names) {
        const ratio = contrast(colour, darkest);
        if (ratio < MIN_NAME_CONTRAST)
            out.push(
                `MISSIONS-52: a ${state} step's name (${colour}) is ${ratio.toFixed(2)}:1 on the page's darkest part (${darkest}), wanted ${MIN_NAME_CONTRAST}`,
            );
        else if (luminance(colour) >= luminance(darkest))
            out.push(`MISSIONS-52: a ${state} step's name (${colour}) is not darker than the page`);
    }
    return out;
}
