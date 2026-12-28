/*
 * What the Missions checks hold about Show how at "Where to go next" (docs/specs/spoilers.md,
 * SPOILERS-77 to 79), as pure functions of what a page measured, so a test can feed them
 * measurements and prove they can fail (tests/ui-check-missions-how.test.ts).
 *
 * A measurement: { directions: how many `.guide-next .guide-step-text` are drawn, showHow: how many
 * Show how buttons, unseen: how many "?" pictures }. `closed` is the card before the tap, `opened`
 * after it. `laterSteps` is how many steps the check's own walkthrough draws after the Next one:
 * each caller passes its own (the taps check's has six, the pictures check's three).
 */

export function howProblems({ closed, opened, laterSteps }) {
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
    if (opened.unseen !== laterSteps)
        out.push(
            `SPOILERS-56: ${opened.unseen} "?" drawn at the middle level after Show how, wanted ${laterSteps}`,
        );
    return out;
}

/** What a finger needs around a control (THEME-05). */
export const TOUCH_PX = 44;

/**
 * Runs in the page, on the button's element: how many of four probes, half a touch area out from
 * its middle on each side, miss it. The area is probed, not read off the drawn box: a 32 px button
 * takes a 44 px touch from its ::after, and `elementFromPoint` sees that (ui-check-specs.mjs).
 */
export function probeTouch(el) {
    const r = el.getBoundingClientRect();
    const reach = 21;
    const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
    const on = (x, y) => {
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit) && (hit === el || el.contains(hit));
    };
    const probes = [
        [cx - reach, cy],
        [cx + reach, cy],
        [cx, cy - reach],
        [cx, cy + reach],
    ];
    return { drawn: r.height, missed: probes.filter(([x, y]) => !on(x, y)).length };
}

export function tapProblems({ drawn, missed }) {
    if (missed === 0) return [];
    return [
        `SPOILERS-77: Show how (${Math.round(drawn)}px drawn) has a touch area under ${TOUCH_PX}px: ${missed} of 4 probes around it missed`,
    ];
}
