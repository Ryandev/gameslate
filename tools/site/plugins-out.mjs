/*
 * Our plugins as the published site lists them (docs/specs/site.md, SITE-52): each at its own newest release,
 * read by the sdk's schemas. One plugin's release that can't be read or doesn't fit stops that plugin alone: it
 * is listed as the live site has it, read and checked again at that version, or else as the newest Mabel brings
 * it. Only GitHub giving no answer stops them all.
 */
import { clashIn, siteGames } from './games.mjs';
import { Misfit, ask, newestPins } from './github.mjs';
import { PluginManifestSchema } from './sdk.mjs';
import { collectPlugins } from './support-refresh.mjs';

/* an address doesn't depend on what the app reads on Windows */
const APP = { readsEmulators: false };

/* the manifest a release was published with, as the app reads it */
async function manifestOf({ fetch, pin: { id, repo, version } }) {
    const raw = await ask({
        fetch,
        what: `the manifest of ${version}`,
        url: `https://github.com/${repo}/releases/download/v${version}/manifest.json`,
        accept: 'application/json',
    });
    const read = PluginManifestSchema.safeParse(raw);
    if (!read.success) {
        const [{ path: at, message }] = read.error.issues;
        throw new Misfit(`the manifest of ${version} doesn't fit: ${at.join('.')}: ${message}`);
    }
    if (read.data.id !== id || read.data.version !== version)
        throw new Misfit(`the manifest of ${version} is another release's`);
    return read.data;
}

/* a game with no record would be dropped without a word, and a record of no game would promise one */
function checkGames(games, manifest) {
    const recorded = new Set(games.map(g => g.gameId));
    if (recorded.size < games.length)
        throw new Misfit(`${manifest.version} has two support records of one game`);
    for (const { id } of manifest.games)
        if (!recorded.has(id))
            throw new Misfit(`${manifest.version} has no support record of ${id}`);
    for (const { gameId, builds } of games) {
        const game = manifest.games.find(g => g.id === gameId);
        if (!game)
            throw new Misfit(`${manifest.version} has a record of ${gameId}, and no such game`);
        const known = new Set(game.builds.map(b => b.id));
        const odd = builds.find(b => !known.has(b.id));
        if (odd)
            throw new Misfit(
                `${manifest.version}: ${gameId}'s record names a build it doesn't read`,
            );
    }
}

/* a game the site has no system or no address for is found here, not when its pages are made */
function checkPages(plugin) {
    try {
        siteGames({ release: 'main', plugins: [plugin] }, APP);
    } catch (cause) {
        throw new Misfit(cause.message, { cause });
    }
}

/* one release of a plugin, with its games: whole, or not at all */
async function readPlugin({ fetch, gh, pin }) {
    const manifest = await manifestOf({ fetch, pin });
    const [plugin] = collectPlugins([pin], gh);
    checkGames(plugin.games, manifest);
    checkPages(plugin);
    return {
        ...plugin,
        ...(manifest.minSdk ? { minSdk: manifest.minSdk } : {}),
        programs: manifest.games
            .flatMap(g => g.builds)
            .filter(b => b.kind === 'program')
            .map(({ id, name, kind }) => ({ id, name, kind })),
    };
}

/* moves a plugin on to the next release it may be listed at. `plugin` is undefined when none is left */
async function takeNext(state) {
    state.plugin = undefined;
    while (!state.plugin && state.tries.length > 0) {
        try {
            state.plugin = await state.tries.shift()();
        } catch (cause) {
            /* Recovered: the release before is tried, and `why` is logged and told in an issue. */
            if (cause instanceof Misfit) state.why.push(cause.message);
            else throw new Error(`${state.pin.id}: ${cause.message}`, { cause });
        }
    }
}

/* the two plugins that claim one game or one address, the one that newly does so first: not the one the newest
 * Mabel brings it from, then not the one the live site has it from, then the later in the lock */
function conflictIn(states, mabel) {
    const owner = new Map(mabel.brings.flatMap(p => p.games.map(g => [g.gameId, p.id])));
    const listed = states.filter(s => s.plugin);
    const claims = (state, gameId) => {
        if (owner.get(gameId) === state.pin.id) return 0;
        return state.plugin.version === state.live ? 1 : 2;
    };
    const newerOf = (a, b) =>
        claims(a.state, a.gameId) > claims(b.state, b.gameId) ? [a, b] : [b, a];
    const seen = new Map();
    for (const state of listed)
        for (const { gameId } of state.plugin.games) {
            const of = owner.get(gameId);
            if (of !== undefined && of !== state.pin.id)
                return { state, why: `${gameId} is ${of}'s` };
            const other = seen.get(gameId);
            if (other) {
                const [a, b] = newerOf({ state: other, gameId }, { state, gameId });
                return { state: a.state, why: `${gameId} is ${b.state.pin.id}'s` };
            }
            seen.set(gameId, state);
        }
    const clash = clashIn({ ...mabel, plugins: listed.map(s => s.plugin) }, APP);
    if (!clash) return undefined;
    const sides = clash.map(e => ({
        state: listed.find(s => s.pin.id === e.plugin),
        gameId: e.gameId,
    }));
    const [a, b] = newerOf(sides[0], sides[1]);
    return {
        state: a.state,
        why: `${a.gameId} has the address of ${b.state.pin.id}'s ${b.gameId}, games/${clash[1].slug}/`,
    };
}

/** Each pinned plugin as the site lists it, and the newest releases it can't list, with why and the version it
 * `shown` in their place. `mabel` is the newest Mabel (`release`, `sdk`, `brings`), `live` what the live site was
 * made from, and `gh` runs GitHub's own program. */
export async function pluginsOut({ fetch, token, pins, gh, mabel, live }) {
    const states = (await newestPins({ fetch, token, pins })).map(pin => {
        const shown = live.plugins.get(pin.id);
        const read = version => readPlugin({ fetch, gh, pin: { ...pin, version } });
        return {
            pin,
            live: shown,
            why: [],
            tries: [
                async () => {
                    if (pin.misfit) throw new Misfit(pin.misfit);
                    return read(pin.version);
                },
                async () => (shown && shown !== pin.version ? read(shown) : undefined),
                async () => mabel.brings.find(p => p.id === pin.id),
            ],
        };
    });
    for (const state of states) await takeNext(state);
    let found = conflictIn(states, mabel);
    while (found) {
        found.state.why.push(found.why);
        await takeNext(found.state);
        found = conflictIn(states, mabel);
    }
    return {
        plugins: states.flatMap(s => s.plugin ?? []),
        refusals: states
            .filter(s => s.why.length > 0)
            .map(({ pin, why, plugin }) => ({
                id: pin.id,
                version: pin.version,
                why: why.join('; '),
                shown: plugin?.version ?? '',
            })),
    };
}
