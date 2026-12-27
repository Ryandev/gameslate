/*
 * What tools/site-shots.mjs must see on the app before it takes a picture for the front page
 * (docs/specs/site.md, SITE-08 and SITE-09), so a picture and the words beside it say only what
 * the app shows: kept apart from the browser, so a test can hold it.
 */

/**
 * The problems with what the app showed for `shot` (one of SHOTS), each a sentence; none means
 * the picture may be taken. `seen`: each button's text and whether it is active (one per
 * `shotButtons(shot)`, in order, or none where the button was missing), the panel's text, the pack data the demo recorded, and how far down the panel the
 * element the picture stops above starts (CSS px from the top of the app, for `above`).
 */
/** The Map buttons a picture reads: those it presses (`toggles`), then those it only reads. */
export function shotButtons(shot) {
    return [...(shot.toggles ?? []), ...(shot.checks ?? [])];
}

/**
 * The text of a picture: the pieces of the app's text (each with how far down the app its box
 * ends, in CSS px) that end within the picture's `height`, so a quote below a crop isn't found.
 * Nor is one only a screen reader gets (`heardOnly`): it is on the page and not in the picture.
 */
export function textInPicture(pieces, height) {
    return pieces
        .filter(p => !p.heardOnly && (height === undefined || p.bottom <= height))
        .map(p => p.text)
        .join(' ');
}

export function shotProblems(shot, seen) {
    const problems = [];
    shotButtons(shot).forEach(({ title, reads, active }, i) => {
        const button = seen.buttons?.[i];
        if (button === undefined) {
            problems.push(`no button "${title}…" on the Map`);
            return;
        }
        if (!reads.test(button.text.trim())) {
            problems.push(`"${title}…" reads "${button.text}", not ${reads}`);
        }
        if (active !== undefined && button.active !== active) {
            problems.push(`"${title}…" is ${button.active ? '' : 'not '}active`);
        }
    });
    const panelText = seen.panelText.replace(/\s+/g, ' ');
    for (const q of shot.quotes ?? []) {
        if (!panelText.includes(q)) problems.push(`the ${shot.panel} tab does not show "${q}"`);
    }
    for (const q of shot.packQuotes ?? []) {
        if (!seen.packText.includes(q)) problems.push(`the pack has no "${q}"`);
    }
    if (shot.above) {
        if (seen.aboveTop === undefined) problems.push(`no ${shot.above} on the ${shot.panel} tab`);
        else if (seen.aboveTop < shot.height) {
            problems.push(
                `${shot.above} starts at ${seen.aboveTop}px, inside the picture's ${shot.height}px`,
            );
        }
    }
    return problems;
}
