/*
 * The format of what the site reads from a release's tag (docs/specs/site.md, SITE-60, 61, 63): the games list
 * (`tools/site/support.json`) and the core's list of Windows programs. The tag's file was written by that
 * release's code, and the code that reads it is `main`'s, so each file is checked for what is read of it before
 * anything reads it, and one that doesn't fit is said in one line naming the release and the first thing wrong.
 * No field says the list's version, so the shape itself is the format.
 */
import { oneLine } from './github.mjs';

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const isStrings = value => Array.isArray(value) && value.every(s => typeof s === 'string');
const isText = value => typeof value === 'string' && value !== '';

/* the features as they are read; a `no`'s notes are in lists from SITE-64 on, and an older list has none */
function problemWithFeatures(features, at) {
    if (!isObject(features) || !isStrings(features.yes) || !isObject(features.partial)) return at;
    if (!isStrings(features.no)) return `${at}.no`;
    const { noNotes } = features;
    if (noNotes !== undefined && !(isObject(noNotes) && Object.values(noNotes).every(isText)))
        return `${at}.noNotes`;
    return undefined;
}

/* what of a game's record is read: its id, its builds' ids, and the features the reach rule compares, when it has them */
function problemWithGame(game, at) {
    if (!isObject(game) || !isText(game.gameId)) return `${at}.gameId`;
    if (!Array.isArray(game.builds) || !game.builds.every(b => isObject(b) && isText(b.id)))
        return `${at}.builds`;
    /* an older release's list has none: that game brings no features (SITE-60); one that is there is read whole */
    if (game.features !== undefined) {
        const problem = problemWithFeatures(game.features, `${at}.features`);
        if (problem) return problem;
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

/* what is read of a build in the plugins' list the core ships: its id and name, and its kind when it has one */
const isBuild = build =>
    isObject(build) &&
    isText(build.id) &&
    isText(build.name) &&
    (build.kind === undefined || isText(build.kind));

/** The first place in the core's plugins list that isn't in the format read, as `plugins.0.manifest.games.1.builds`. */
export function problemWithPlugins(file) {
    if (!isObject(file) || !(Array.isArray(file.plugins) || isObject(file.plugins)))
        return 'plugins';
    for (const [key, plugin] of Object.entries(file.plugins)) {
        const at = `plugins.${key}.manifest.games`;
        if (
            !isObject(plugin) ||
            !isObject(plugin.manifest) ||
            !Array.isArray(plugin.manifest.games)
        )
            return at;
        for (const [index, game] of plugin.manifest.games.entries()) {
            if (!isObject(game)) return `${at}.${index}`;
            if (
                game.builds !== undefined &&
                !(Array.isArray(game.builds) && game.builds.every(isBuild))
            )
                return `${at}.${index}.builds`;
        }
    }
    return undefined;
}

/** The builds (`{ id, name, kind }`) of the plugins the core ships at a tag, or an error naming the release. */
export function manifestBuildsOf(file, tag) {
    const problem = problemWithPlugins(file);
    if (problem)
        throw new Error(
            oneLine(
                `the plugins listed at ${tag} are not in the format this site reads: ${problem}`,
            ),
        );
    return Object.values(file.plugins).flatMap(plugin =>
        plugin.manifest.games.flatMap(game =>
            (game.builds ?? []).map(({ id, name, kind }) => ({
                id,
                name,
                ...(kind ? { kind } : {}),
            })),
        ),
    );
}
