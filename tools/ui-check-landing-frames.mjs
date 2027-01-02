/* What the landing page's offline check (ui-check-landing.mjs, PAIRING-149) says of its first
 * frame, kept apart from the browser so a test can hold the words. A frame is
 * `{ checking, steps, bg, body }`: what the page showed, its background, and whether anything
 * was drawn inside its body yet. */

/** The first frame that has a body, or `undefined` when none has: a frame drawn before the page's
 * body is read shows nothing whatever the page does next, so it says nothing about the page. */
export function firstFrameWithBody(frames) {
    return frames.find(frame => frame.body);
}

/** The frames of a try that loads which show more than the dark checking line: the steps, no
 * checking line or another background. A frame with no body yet is not one. */
export function framesThatDrewMore(frames, isDark) {
    return frames.filter(
        frame => frame.body && (frame.steps || !frame.checking || !isDark(frame.bg)),
    );
}

/** Why the first frame with a body is wrong, or `null` when it is right: dark, saying only that
 * it is checking. `isDark` judges a background. */
export function firstFrameFault(frames, isDark) {
    const first = firstFrameWithBody(frames);
    if (first === undefined) return 'no frame with a body was recorded';
    if (!isDark(first.bg)) return `first frame's background was ${first.bg}`;
    if (!first.checking || first.steps) return `first frame showed ${JSON.stringify(first)}`;
    return null;
}
