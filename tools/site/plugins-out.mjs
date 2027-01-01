/*
 * Our plugins as the published site lists them (docs/specs/site.md, SITE-52): each at its own newest release,
 * read by the sdk's schemas. One plugin's release that can't be read or doesn't fit stops that plugin alone: it
 * is listed as the live site has it, if that release is still out, read and checked again, or else as the newest Mabel brings
 * it. Only GitHub giving no answer stops them all.
 */
import { clashIn, siteGames } from './games.mjs';
import { renderGamePage } from './game-page.mjs';
import { Misfit, NoAnswer, ask, checkStillOut, newestPins, pluginFilesOf } from './github.mjs';
import { PluginManifestSchema } from './sdk.mjs';
import { SOH_PLUGIN, renderSohPage } from './soh.mjs';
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
        const known = new Set((game.builds ?? []).map(b => b.id));
        const odd = builds.find(b => !known.has(b.id));
        if (odd)
            throw new Misfit(
                `${manifest.version}: ${gameId}'s record names a build it doesn't read`,
            );
    }
}

/* a game the site has no system or no address for, or a page that can't be made of it, is found here, not when
 * the site is built */
function checkPages(plugin) {
    const support = { release: 'main', plugins: [plugin] };
    for (const entry of siteGames(support, APP).entries) renderGamePage(entry, undefined);
    if (plugin.id === SOH_PLUGIN) renderSohPage(support);
}

/* one release of a plugin, with its games: whole, or not at all */
async function readPlugin({ fetch, gh, pin }) {
    const manifest = await manifestOf({ fetch, pin });
    const [read] = collectPlugins([pin], gh);
    checkGames(read.games, manifest);
    const plugin = {
        ...read,
        ...(manifest.minSdk ? { minSdk: manifest.minSdk } : {}),
        programs: manifest.games
            .flatMap(g => g.builds ?? [])
            .filter(b => b.kind === 'program')
            .map(({ id, name, kind }) => ({ id, name, kind })),
    };
    checkPages(plugin);
    return plugin;
}

/* moves a plugin on to the next release it may be listed at. `plugin` is undefined when none is left */
async function takeNext(state) {
    state.plugin = undefined;
    while (!state.plugin && state.tries.length > 0) {
        try {
            state.plugin = await state.tries.shift()();
        } catch (cause) {
            /* Recovered: whatever a release breaks is its own plugin's fault, so the one before is tried, and
             * `why` is logged and told in an issue. */
            if (!(cause instanceof NoAnswer)) state.why.push(cause.message);
            else throw new NoAnswer(`${state.pin.id}: ${cause.message}`, { cause });
        }
    }
}

/* whose each game is: the plugin's the newest Mabel brings it from, else the one's the live site has it from */
function ownersOf({ states, mabel, live }) {
    const ours = new Set(states.map(s => s.pin.id));
    return new Map([
        ...[...live.games].filter(([, id]) => ours.has(id)),
        ...mabel.brings.flatMap(p => p.games.map(g => [g.gameId, p.id])),
    ]);
}

/* a plugin that claims a game or an address another has, and why: of two new to both, the later in the lock */
function conflictIn(states, { owners, mabel }) {
    const listed = states.filter(s => s.plugin);
    const seen = new Map();
    for (const state of listed)
        for (const { gameId } of state.plugin.games) {
            const of = owners.get(gameId) ?? seen.get(gameId) ?? state.pin.id;
            if (of !== state.pin.id) return { state, why: `${gameId} is ${of}'s` };
            seen.set(gameId, of);
        }
    const clash = clashIn({ ...mabel, plugins: listed.map(s => s.plugin) }, APP);
    if (!clash) return undefined;
    const stateOf = entry => listed.find(s => s.pin.id === entry.plugin);
    /* an address Mabel doesn't bring has no owner: a release the live site has keeps it, then a known game */
    const newness = entry => {
        if (stateOf(entry).plugin.version === stateOf(entry).live) return 0;
        return owners.has(entry.gameId) ? 1 : 2;
    };
    const { first, second, holds } = clash;
    const [taker, other] =
        !holds && newness(first) > newness(second) ? [first, second] : [second, first];
    return {
        state: stateOf(taker),
        why: `${taker.gameId} has the address of ${other.plugin}'s ${other.gameId}, games/${second.slug}/`,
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
                async () => {
                    if (!shown || shown === pin.version) return undefined;
                    const filesOf = pluginFilesOf(pin.id);
                    await checkStillOut({ fetch, token, repo: pin.repo, version: shown, filesOf });
                    return read(shown);
                },
                async () => mabel.brings.find(p => p.id === pin.id),
            ],
        };
    });
    for (const state of states) await takeNext(state);
    const against = { mabel, owners: ownersOf({ states, mabel, live }) };
    let found = conflictIn(states, against);
    while (found) {
        found.state.why.push(found.why);
        await takeNext(found.state);
        found = conflictIn(states, against);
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
