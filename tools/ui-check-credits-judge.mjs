/*
 * The verdict of tools/ui-check-credits.mjs on About's plugin rows (SETTINGS-824, THEME-05), apart
 * from the browser so a test can feed it made-up measurements. The LINK is measured, not the list
 * item around it: an item can be tall while the row inside it has collapsed.
 */

export const TOUCH_PX = 44;

/**
 * @param {string} name the plugin's name
 * @param {{ link: number | null, item: number }} m heights in px; link is null when none was found
 * @returns {string | null} what is wrong, or null
 */
export function pluginRowProblem(name, m) {
    if (m.link === null) return `credits in About: ${name}'s row holds no link`;
    if (m.link < TOUCH_PX)
        return `credits in About: ${name}'s link is ${m.link}px tall (its row ${m.item}px), want at least ${TOUCH_PX}`;
    return null;
}
