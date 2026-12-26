/*
 * What a plugin release says of its games' maps (docs/specs/release-plugins.md, RELPLUG-03 to
 * RELPLUG-07): the `--maps <id>/<game>=changed|same` words, what they are checked against before
 * anything is released, the edit to `plugin/manifest.json` they make, and the check against the
 * released asset code after. Split from release-plugins.mjs, which is the command itself.
 */

/** The sdk whose core reads a game's `mapsSince` (the sdk's MAPS_SINCE_SDK): a manifest using it
 * must declare at least this `minSdk`. */
export const MAPS_SINCE_SDK = '0.44.0';

const USAGE_MAPS = '<id>/<game>=changed|same (maps changed, or maps the same)';

/** `<id>/<game>=changed|same`: whether that game's maps changed in this release (RELPLUG-03). */
export function parseMapsDeclaration(value, usage) {
    const m = /^([a-z0-9][a-z0-9-]*)\/([a-z0-9][a-z0-9-]*)=(changed|same)$/.exec(value ?? '');
    if (!m) throw new Error(`"${value ?? ''}" is not ${USAGE_MAPS}. ${usage}`);
    return { id: m[1], game: m[2], changed: m[3] === 'changed' };
}

/** Each `--maps` names a plugin released here, once per game. */
export function checkMapsNames(maps, releases, usage) {
    for (const [i, m] of maps.entries()) {
        if (!releases.some(r => r.id === m.id))
            throw new Error(`--maps names "${m.id}", which is not released here. ${usage}`);
        if (maps.findIndex(o => o.id === m.id && o.game === m.game) !== i)
            throw new Error(`--maps names ${m.id}/${m.game} twice. ${usage}`);
    }
}

const atLeast = (version, floor) => {
    const [a, b] = [version, floor].map(v => v.split('.').map(Number));
    for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
    return true;
};

/**
 * Throws unless what was said of the maps fits the plugin's manifest as it stands (RELPLUG-06):
 * every game named is listed; "same" needs a `mapsSince` to keep ("same" means as they were, which
 * says nothing when no version tells what they were: RELPLUG-05); "changed" needs a `minSdk` that
 * reads `mapsSince`, which the schema would refuse only once the release exists. Run for every
 * plugin before the first release. `declared` is `[{ id, game, changed }]`.
 */
export function checkMapsAgainstManifest(declared, text, file) {
    const manifest = JSON.parse(text);
    const games = manifest.games ?? [];
    for (const d of declared) {
        const game = games.find(g => g.id === d.game);
        if (!game)
            throw new Error(
                `${file} lists no game "${d.game}" (it lists ${games.map(g => g.id).join(', ')})`,
            );
        if (!d.changed && game.mapsSince === undefined)
            throw new Error(
                `${file}: ${d.game} has no mapsSince, so "same" has no version to keep: say "changed" ` +
                    'for its first one, or put the version its maps last changed in by hand',
            );
        if (d.changed && !(manifest.minSdk && atLeast(manifest.minSdk, MAPS_SINCE_SDK)))
            throw new Error(
                `${file}: "changed" sets ${d.game}'s mapsSince, which a manifest may carry only with ` +
                    `minSdk ${MAPS_SINCE_SDK} or later: raise minSdk to ${MAPS_SINCE_SDK} or later first (it is ` +
                    `${manifest.minSdk ?? 'not set'})`,
            );
    }
}

/* the strings and brackets of JSON text, in order: what is inside a string is never a bracket */
function* tokens(text) {
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c !== '"') {
            if ('{}[]'.includes(c)) yield { c, at: i };
            continue;
        }
        let end = i + 1;
        while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
        yield { c, at: i, end, value: text.slice(i + 1, end) };
        i = end;
    }
}

/* a game's own id: the "id" key of an object directly in the top-level "games" array */
const inGames = stack => stack.length === 3 && stack[1].games === true;

/* the game id a string token is the "id" key of, with where the value ends; null if it is not one */
function gameIdAt(text, t, stack) {
    if (t.value !== 'id' || stack.at(-1)?.c !== '{' || !inGames(stack)) return null;
    const value = /^\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text.slice(t.end + 1));
    return value ? { id: value[1], idEnd: t.end + 1 + value[0].length } : null;
}

/** Where each game's object is in a manifest's text: `{ id, start, end, idEnd }`. */
function gameObjects(text) {
    const found = [];
    const stack = [];
    let games = false;
    for (const t of tokens(text)) {
        if (t.c === '"') {
            if (stack.length === 1 && t.value === 'games') games = true;
            const own = gameIdAt(text, t, stack);
            if (own) Object.assign(stack.at(-1), own);
        } else if (t.c === '{' || t.c === '[') {
            stack.push({ c: t.c, at: t.at, games: t.c === '[' && stack.length === 1 && games });
        } else {
            const entry = stack.pop();
            if (entry?.id !== undefined && inGames([...stack, entry]))
                found.push({ id: entry.id, start: entry.at, end: t.at, idEnd: entry.idEnd });
        }
    }
    return found;
}

/**
 * `text` (a plugin's manifest) with the game's `mapsSince` set to `version`, edited in place like
 * `withVersion`: only that property's line changes (RELPLUG-05, RELPLUG-07). Throws for a game the
 * manifest doesn't list.
 */
export function withMapsSince(text, gameId, version, file) {
    const game = gameObjects(text).find(g => g.id === gameId);
    if (!game) throw new Error(`${file} lists no game "${gameId}"`);
    const body = text.slice(game.start, game.end + 1);
    const has = /("mapsSince"\s*:\s*)"[^"]*"/.exec(body);
    if (has) {
        const at = game.start + has.index + has[1].length;
        return `${text.slice(0, at)}"${version}"${text.slice(at + has[0].length - has[1].length)}`;
    }
    /* a new property goes right after the game's id: the line before and after are as they were */
    const multi = /^\{[ \t]*\n/.test(body);
    const indent = /\n([ \t]+)"/.exec(body)?.[1] ?? '    ';
    const put = multi ? `,\n${indent}"mapsSince": "${version}"` : `, "mapsSince": "${version}"`;
    return `${text.slice(0, game.idEnd)}${put}${text.slice(game.idEnd)}`;
}

/* what its maps come from: the asset code and the WebAssembly it may load (as the daemon hashes) */
const assetCodeKey = m =>
    JSON.stringify([
        m.assets?.sha256 ?? null,
        (m.wasm ?? []).map(w => `${w.file}:${w.sha256}`).sort(),
    ]);

/**
 * What is wrong with what a release said of its maps, or null (RELPLUG-04): `{ kind, text }`.
 * `previous` and `next` are the pinned and the released manifests; `declared` is `[{ game, changed
 * }]` for this plugin. Changed asset code needs every game to say "changed" or "same" (kind
 * "unsaid"); a "changed" over the same code is refused (kind "needless"), as nothing could differ.
 * A "same" over the same code is harmless, but is checked against the manifest before the release
 * all the same (RELPLUG-06), since the code of a release is not known until it is made.
 */
export function mapsProblemOf({ id, previous, next, declared }) {
    if (assetCodeKey(previous) === assetCodeKey(next)) {
        const wrong = declared.filter(d => d.changed).map(d => d.game);
        return wrong.length
            ? {
                  kind: 'needless',
                  games: wrong,
                  text: `${id} ${next.version}: its asset code is the same as ${previous.version}'s, so the maps of ${wrong.join(', ')} cannot have changed`,
              }
            : null;
    }
    const missing = next.games.map(g => g.id).filter(g => !declared.some(d => d.game === g));
    return missing.length
        ? {
              kind: 'unsaid',
              games: missing,
              text:
                  `${id} ${next.version}: its asset code changed since ${previous.version}, and the release doesn't say whether the maps of ${missing.join(', ')} changed. ` +
                  `Release again with ${missing.map(g => `--maps ${id}/${g}=changed|same`).join(' ')}`,
          }
        : null;
}

/** The words of `mapsProblemOf`, or null. */
export const mapsDeclarationProblem = args => mapsProblemOf(args)?.text ?? null;

/**
 * What to tell the player of the tool when a release's maps declaration is wrong after the release
 * was made (RELPLUG-07): the version stays released and unpinned, the pin files are as they were,
 * and what to run next. `raised` is `[{ game, was }]`, the games `changed` set a `mapsSince` for
 * (`was`: what it said before, or undefined); `dir` is the plugin's repo.
 */
export function mapsStop({ id, version, problem, raised, dir, files }) {
    const left =
        `${id} ${version} stays released and is not pinned (an orphan release until a later one is). ` +
        `The core's pin files are put back as they were (${files.join(', ')}) and nothing is committed there.`;
    if (problem.kind === 'unsaid')
        return `${problem.text}\n${left} Release ${id} again with the flags above: it becomes the next patch version.`;
    const undo = raised
        .filter(r => problem.games.includes(r.game))
        .map(r => `${r.game} ${r.was === undefined ? '(remove it)' : `back to ${r.was}`}`);
    return (
        `${problem.text}\n${left} Its plugin/manifest.json in ${dir} (committed on main) sets mapsSince ${version} for ` +
        `${problem.games.join(', ')}: put ${undo.join(', ')} by hand and commit it, then release ${id} again without ` +
        `--maps ${problem.games.map(g => `${id}/${g}=changed`).join(' ')}.`
    );
}
