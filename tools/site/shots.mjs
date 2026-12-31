/*
 * The front page's pictures of the app, and what tools/site-shots.mjs must see on it before it takes one
 * (docs/specs/site.md, SITE-05, 08, 09), so a picture and the words beside it say only what the app
 * shows: kept apart from the browser, so a test can hold it.
 */

/** The two devices, in CSS px: a phone and a tablet held sideways. */
export const DEVICES = {
    phone: { width: 390, height: 844 },
    tablet: { width: 1180, height: 820 },
};
const NOT_FOLLOWING = { title: 'Follow player position', reads: /^Follow$/, active: false };
const FLAT = { title: 'Tilt 3D geometry', reads: /^Tilt$/, active: false };
const DRAWN = { title: 'Switch between Render, Outline and Hybrid', reads: /^Render$/ };
const MISSION_QUOTES = ['Secret', 'Reach the exit', 'On Map'];

/**
 * The pictures, each on its `device`: Doom's own page and the install section show them. `checks` are
 * Map toolbar buttons (each by its title, as packages/web/src/map/MapChrome.tsx has it): the picture is
 * taken only once each `reads` so (and is `active`, where given). `quotes` are words that must be in it.
 */
export const SHOTS = [
    { id: 'map', device: 'phone', panel: 'map', checks: [DRAWN, NOT_FOLLOWING, FLAT] },
    { id: 'items', device: 'phone', panel: 'inventory' },
    { id: 'missions', device: 'phone', panel: 'missions', quotes: MISSION_QUOTES },
    { id: 'map-tablet', device: 'tablet', panel: 'map', checks: [DRAWN, NOT_FOLLOWING, FLAT] },
    { id: 'items-tablet', device: 'tablet', panel: 'inventory' },
    { id: 'missions-tablet', device: 'tablet', panel: 'missions', quotes: MISSION_QUOTES },
];
/* a JPEG: the Map as a PNG is five times the size, and a phone waits for it (SITE-42) */
export const shotFile = shot => `${shot.id}.jpg`;

/**
 * The text of a picture, from the pieces of the app's text (each with how far down the app its box
 * ends, in CSS px): one that ends below the picture's `height` isn't in it, nor is one only a screen
 * reader gets (`heardOnly`).
 */
export function textInPicture(pieces, height) {
    return pieces
        .filter(p => !p.heardOnly && p.bottom <= height)
        .map(p => p.text)
        .join(' ');
}

/**
 * The problems with what the app showed for `shot` (one of SHOTS), each a sentence; none means
 * the picture may be taken. `seen`: each button's text and whether it is active (one per check, in
 * order, or none where the button was missing), and the panel's text.
 */
export function shotProblems(shot, seen) {
    const problems = [];
    (shot.checks ?? []).forEach(({ title, reads, active }, i) => {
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
    return problems;
}
