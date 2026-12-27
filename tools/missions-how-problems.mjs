/*
 * What the Missions checks hold about Show how at "Where to go next" (docs/specs/spoilers.md,
 * SPOILERS-77 to 79), as a pure function of what a page measured, so a test can feed it made-up
 * measurements (tests/ui-check-missions-how.test.ts) and prove it can fail.
 *
 * A measurement: { directions: how many `.guide-next .guide-step-text` are drawn, showHow: how many
 * Show how buttons, unseen: how many "?" pictures }. `closed` is the card before the tap, `opened`
 * after it.
 */

/** The "?" pictures of the steps after the Next one, in the checks' made-up walkthrough. */
export const LATER_STEPS_UNSEEN = 3;

export function howProblems({ closed, opened }) {
    const out = [];
    if (closed.directions !== 0)
        out.push('SPOILERS-77: the Next card draws its directions before Show how is tapped');
    if (closed.showHow !== 1)
        out.push(`SPOILERS-77: ${closed.showHow} Show how buttons before the tap, wanted one`);
    if (closed.unseen !== opened.unseen + 1)
        out.push(
            `SPOILERS-79: before Show how ${closed.unseen} "?" drawn, wanted one more than the ${opened.unseen} after it (the Next step's own)`,
        );
    if (opened.directions !== 1)
        out.push(`SPOILERS-77: ${opened.directions} directions drawn after Show how, wanted one`);
    if (opened.showHow !== 0)
        out.push('SPOILERS-78: Show how is still offered after it was tapped');
    if (opened.unseen !== LATER_STEPS_UNSEEN)
        out.push(
            `SPOILERS-56: ${opened.unseen} "?" drawn at the middle level after Show how, wanted ${LATER_STEPS_UNSEEN}`,
        );
    return out;
}
