/*
 * The format of what the site reads from a release's tag (docs/specs/site.md, SITE-60, 61): the games list
 * (`tools/site/support.json`) and the core's list of Windows programs. The tag's file was written by that
 * release's code, and the code that reads it is `main`'s, so each file is checked for what is read of it before
 * anything reads it, and one that doesn't fit is said in one line naming the release and the first thing wrong.
 * No field says the list's version, so the shape itself is the format.
 */
import { oneLine } from './github.mjs';

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const isStrings = value => Array.isArray(value) && value.every(s => typeof s === 'string');
const isText = value => typeof value === 'string' && value !== '';

/* what of a game's record is read: its id, its builds' ids, and the features the reach rule compares, when it has them */
function problemWithGame(game, at) {
    if (!isObject(game) || !isText(game.gameId)) return `${at}.gameId`;
    if (!Array.isArray(game.builds) || !game.builds.every(b => isObject(b) && isText(b.id)))
        return `${at}.builds`;
    /* an older release's list has none: that game brings no features (SITE-60); one that is there is read whole */
    const { features } = game;
    if (features !== undefined) {
        if (!isObject(features) || !isStrings(features.yes) || !isObject(features.partial))
            return `${at}.features`;
        if (!isStrings(features.no)) return `${at}.features.no`;
    }
    if (game.links !== undefined && !(Array.isArray(game.links) && game.links.every(isObject)))
        return `${at}.links`;
    return undefined;
}

/** The first place in a games list that isn't in the format read, as `plugins.0.games.1.features`, or undefined. */
export function problemWithList(list) {
    if (!isObject(list) || !isText(list.release)) return 'release';
    if (!Array.isArray(list.plugins)) return 'plugins';
    for (const [p, plugin] of list.plugins.entries()) {
        const at = `plugins.${p}`;
        if (!isObject(plugin) || !isText(plugin.id) || !isText(plugin.version)) return at;
        if (!Array.isArray(plugin.games)) return `${at}.games`;
        for (const [g, game] of plugin.games.entries()) {
            const problem = problemWithGame(game, `${at}.games.${g}`);
            if (problem) return problem;
        }
    }
    return undefined;
}

/** What is read of the core's Windows programs: the build ids. */
export const problemWithPrograms = list =>
    Array.isArray(list) && list.every(p => isObject(p) && isText(p.buildId)) ? undefined : 'list';

/** The games list, or an error saying which release's it is and what doesn't fit. */
export function checkedList(list, tag) {
    const problem = problemWithList(list);
    if (problem)
        throw new Error(
            oneLine(`the games listed at ${tag} are not in the format this site reads: ${problem}`),
        );
    return list;
}

/** The build ids of the Windows programs at a tag, or an error saying which release's they are. */
export function windowsBuildsOf(list, tag) {
    if (problemWithPrograms(list))
        throw new Error(
            `the Windows programs listed at ${tag} are not in the format this site reads`,
        );
    return list.map(p => p.buildId);
}
