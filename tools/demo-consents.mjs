import fs from 'node:fs';
import path from 'node:path';

/*
 * The demo PC's player has already allowed every installed plugin to read its games (SETTINGS-107,
 * 108): the demo's states stream through a wrapper, which the daemon takes nothing from until an
 * Allow is remembered.
 */

/** The manifest of every plugin built into `pluginsDir`. */
export function builtManifests(pluginsDir) {
    if (!fs.existsSync(pluginsDir)) return [];
    return fs
        .readdirSync(pluginsDir)
        .map(id => path.join(pluginsDir, id, 'manifest.json'))
        .filter(file => fs.existsSync(file))
        .map(file => JSON.parse(fs.readFileSync(file, 'utf8')));
}

/** Writes an Allow for every build of every game; gives the build a wrapper says it matched, by game. */
export function allowEveryGame(manifests, configDir) {
    const readingOf = new Map();
    const entries = [];
    for (const manifest of manifests) {
        for (const game of manifest.games ?? []) {
            const builds = (game.builds ?? []).map(build => build.id);
            if (builds.length === 0) continue;
            entries.push({
                pluginId: manifest.id,
                gameId: game.id,
                builds,
                listed: builds,
                answer: 'allow',
            });
            if (!readingOf.has(game.id)) readingOf.set(game.id, builds[0]);
        }
    }
    fs.writeFileSync(path.join(configDir, 'reading-consents.json'), JSON.stringify({ entries }));
    return readingOf;
}
