/*
 * The judges of ui-check-add-device.mjs, apart from the browser so a test can feed them made-up
 * measurements (tests/ui-check-add-device.test.ts). Each returns the problems, none when all is well.
 */

/* the floor of a code's side: about 2.4 px a module, which a phone's camera reads from arm's length */
export const MIN_QR_PX = 180;
const MIN_TOUCH_PX = 44;
const RING_PX = 3;
/* iOS zooms the page to a field whose text is smaller */
const FIELD_TEXT_PX = 16;
/* Done ends at least this far above the bottom of the window: flush on the edge is a failure */
const CLEAR_PX = 8;
const px = n => n.toFixed(0);

/** SETTINGS-834: `qr` is { width, height } as drawn, or null when none was found. */
export function qrProblems(qr) {
    if (qr === null) return ['the check never met its subject: no QR code was drawn'];
    const { width, height } = qr;
    const problems = [];
    if (Math.min(width, height) < MIN_QR_PX)
        problems.push(
            `the code is ${px(width)} x ${px(height)} px, smaller than the ${MIN_QR_PX} px that scans`,
        );
    if (Math.abs(width - height) > 1)
        problems.push(`the code is not square (${px(width)} x ${px(height)} px)`);
    return problems;
}

/** STEAMENTRY-15: the page as it opened. `parts` are `{ name, bottom, shown }` (shown: the share of
 * its box on the screen, 0 to 1); `whole` names those that must be on the screen at once. */
export function addPageProblems(m, whole) {
    const problems = qrProblems(m.qr);
    for (const name of whole) {
        const part = m.parts.find(p => p.name === name);
        if (part === undefined) problems.push(`${name} was not found`);
        else if (part.shown < 0.995)
            problems.push(`${name} is ${Math.round((1 - part.shown) * 100)}% off screen`);
    }
    const done = m.parts.find(p => p.name === 'Done');
    if (whole.includes('Done') && done !== undefined && done.bottom > m.viewHeight - CLEAR_PX)
        problems.push(
            `Done ends at ${done.bottom.toFixed(1)} of ${m.viewHeight}, not ${CLEAR_PX} px clear of the bottom`,
        );
    if (m.boxes !== 8) problems.push(`${m.boxes} digits are drawn, not 8`);
    if (m.spills.length > 0) problems.push(`outgrown by what is in it: ${m.spills.join(', ')}`);
    if (m.wide > 0) problems.push(`the page runs ${px(m.wide)} px off the side`);
    return problems;
}

/** STEAMENTRY-03, 27: the control that should have the focus has it, with a ring. `m` is
 * `{ name, ring: { style, width } }` of the focused control. */
export function focusProblems(what, wanted, m) {
    if (m.name !== wanted) return [`${what}: the focus is on "${m.name}", not "${wanted}"`];
    return m.ring.style === 'none' || m.ring.width < RING_PX
        ? [`${what}: "${wanted}" has no ring (${m.ring.style} ${m.ring.width}px)`]
        : [];
}

/** SETTINGS-847: the i's box is a finger's, and at each of its corners a press meets the i itself
 * (`corners`: what is there), never the switch. */
export function helpLinkProblems(m) {
    if (m === null) return ['the check never met its subject: no i was drawn'];
    const problems = [];
    if (Math.min(m.width, m.height) < MIN_TOUCH_PX)
        problems.push(`the i is ${px(m.width)} x ${px(m.height)} px, under ${MIN_TOUCH_PX}`);
    const other = m.corners.filter(c => c !== 'the i');
    if (other.length > 0) problems.push(`a press on the i's corner meets ${other.join(', ')}`);
    return problems;
}

/** SETTINGS-845: the rename field and its buttons are a finger's size, and its text doesn't make
 * iOS zoom. */
export function renameProblems(m) {
    if (m === null) return ['the check never met its subject: no name field was drawn'];
    const problems = m.controls
        .filter(c => c.height < MIN_TOUCH_PX)
        .map(c => `${c.name} is ${px(c.height)} px high, under ${MIN_TOUCH_PX}`);
    if (m.textPx < FIELD_TEXT_PX)
        problems.push(`the field's text is ${m.textPx} px, under ${FIELD_TEXT_PX}`);
    return problems;
}
