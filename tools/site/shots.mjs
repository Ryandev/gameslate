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
/* the Chat picture stops above the panel's foot, where the demo says its chat is off */
const CHAT_HEIGHT = 490;
const FOLLOW = { title: 'Follow player position', reads: /^Follow$/, active: true };
const NOT_FOLLOWING = { ...FOLLOW, active: false };
const TILT = { title: 'Tilt 3D geometry', reads: /^\d+°$/, active: true };
const FLAT = { title: 'Tilt 3D geometry', reads: /^Tilt$/, active: false };
const DRAWN = { title: 'Switch between Render, Outline and Hybrid', reads: /^Render$/ };
const MISSION_QUOTES = ['Secret', 'Reach the exit', 'On Map'];

/**
 * The pictures, in the order they are taken, each on its `device`. `toggles` are Map toolbar buttons
 * the tool presses before the picture (each by its title, as packages/web/src/map/MapChrome.tsx has it)
 * and again after, in reverse; the picture is taken only once each button `reads` so (and is
 * `active`, where given). `checks` are buttons it only reads. Follow leaves the map zoomed in, so
 * the picture of the whole level comes first. `quotes` are words that must be in the picture, and
 * `packQuotes` questions the pack must have. `height` crops it, `above` an element it stops above.
 */
export const SHOTS = [
    { id: 'map', device: 'phone', panel: 'map', checks: [DRAWN, NOT_FOLLOWING, FLAT] },
    { id: 'tilt', device: 'phone', panel: 'map', toggles: [FOLLOW, TILT], checks: [DRAWN] },
    { id: 'items', device: 'phone', panel: 'inventory' },
    { id: 'missions', device: 'phone', panel: 'missions', quotes: MISSION_QUOTES },
    {
        id: 'chat',
        device: 'phone',
        panel: 'chat',
        quotes: ['Subtle', 'Guided', 'Direct'],
        packQuotes: ['Where is the blue key?', 'How do I reach the exit?'],
        above: '.chat-footer',
        height: CHAT_HEIGHT,
    },
    { id: 'map-tablet', device: 'tablet', panel: 'map', checks: [DRAWN, NOT_FOLLOWING, FLAT] },
    { id: 'items-tablet', device: 'tablet', panel: 'inventory' },
    { id: 'missions-tablet', device: 'tablet', panel: 'missions', quotes: MISSION_QUOTES },
];
export const shotFile = shot => `${shot.id}.png`;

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
