#!/usr/bin/env node
/*
 * What the published site is made from (docs/specs/site.md, SITE-52, 54), asked of GitHub by pages.yml
 * before what `main` publishes is built:
 *
 *   node tools/site/released.mjs <new folder>
 *
 * Mabel itself is the newest release that is out, never the version `main` carries, which is bumped hours
 * before its release is approved and stays bumped when that release fails. The games are those of each of
 * our plugins' own newest release, for a plugin comes out without a new Mabel. Both are written to one file
 * there, with what that Mabel brings of the plugins (reach.mjs), and handed to the build through
 * GITHUB_OUTPUT. No answer, a release without its files, or a plugin that doesn't fit ends it with why, and
 * nothing is published. What comes from a release is data: read by the sdk's own schemas, never run.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { notesFile } from '../release-page.mjs';
import { ask, latestVersion, newestPins, oneLine } from './github.mjs';
import { PluginManifestSchema } from './sdk.mjs';
import { REPO_URL } from './shell.mjs';
import { collectPlugins } from './support-refresh.mjs';
import { SUPPORT_JSON, isVersion } from './support.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const REPO = new URL(REPO_URL).pathname.slice(1);
const GH_TIMEOUT_MS = 60_000;

/** The newest Mabel that is out: `{ version, sdk, support }`, `sdk` the version a plugin's `minSdk` is held
 * to, `support` the plugins it brings with their games. Main's own list when it is that release's, for it may
 * have been put right since; else the one its tag holds. */
export async function newestRelease({ fetch, token, root = ROOT, kept = SUPPORT_JSON }) {
    const version = await latestVersion({
        fetch,
        token,
        repo: REPO,
        filesOf: v => [`Mabel-${v}-Setup.exe`],
    });
    if (!fs.existsSync(path.join(root, notesFile(version))))
        throw new Error(`${version} is out, and there is no ${notesFile(version)} here`);
    const atTag = (what, file) =>
        ask({
            fetch,
            token,
            what: `${what} of ${version}`,
            url: `https://api.github.com/repos/${REPO}/contents/${file}?ref=refs/tags/v${version}`,
            accept: 'application/vnd.github.raw+json',
        });
    const sdk = (await atTag('the sdk', 'packages/sdk/package.json'))?.version;
    if (!isVersion(sdk)) throw new Error(`the sdk of ${version} has no version`);
    const mine = JSON.parse(fs.readFileSync(kept, 'utf8'));
    if (mine.release === `v${version}`) return { version, sdk, support: mine };
    const support = await atTag('the games', 'tools/site/support.json');
    if (support?.release !== `v${version}`)
        throw new Error(`the games listed at v${version} are another release's`);
    return { version, sdk, support };
}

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
        throw new Error(`the manifest of ${version} doesn't fit: ${at.join('.')}: ${message}`);
    }
    if (read.data.id !== id || read.data.version !== version)
        throw new Error(`the manifest of ${version} is another release's`);
    return read.data;
}

/* a game with no record would be dropped without a word, and a record of no game would promise one */
function checkGames(games, manifest) {
    const recorded = new Map(games.map(g => [g.gameId, g]));
    for (const { id } of manifest.games)
        if (!recorded.has(id))
            throw new Error(`${manifest.version} has no support record of ${id}`);
    for (const { gameId, builds } of games) {
        const game = manifest.games.find(g => g.id === gameId);
        if (!game)
            throw new Error(`${manifest.version} has a record of ${gameId}, and no such game`);
        const known = new Set(game.builds.map(b => b.id));
        const odd = builds.find(b => !known.has(b.id));
        if (odd)
            throw new Error(
                `${manifest.version}: ${gameId}'s record names a build it doesn't read`,
            );
    }
}

/** Each pinned plugin as its own newest release has it, with its games. `gh` runs GitHub's own program. */
export async function newestPlugins({ fetch, token, pins, gh }) {
    const newest = await newestPins({ fetch, token, pins });
    const plugins = [];
    for (const pin of newest) {
        try {
            const manifest = await manifestOf({ fetch, pin });
            const [plugin] = collectPlugins([pin], gh);
            checkGames(plugin.games, manifest);
            plugins.push({
                ...plugin,
                ...(manifest.minSdk ? { minSdk: manifest.minSdk } : {}),
                programs: manifest.games
                    .flatMap(g => g.builds)
                    .filter(b => b.kind === 'program')
                    .map(({ id, name, kind }) => ({ id, name, kind })),
            });
        } catch (cause) {
            throw new Error(`${pin.id}: ${cause.message}`, { cause });
        }
    }
    return plugins;
}

/** All the published site is made from: Mabel's release, and the plugins as they are out now. */
export async function siteData({ fetch, token, pins, gh, root, kept }) {
    const { version, sdk, support } = await newestRelease({ fetch, token, root, kept });
    const plugins = await newestPlugins({ fetch, token, pins, gh });
    return {
        version,
        support: { release: support.release, sdk, brings: support.plugins, plugins },
    };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [folder, ...more] = process.argv.slice(2);
    if (!folder || more.length > 0) {
        console.error('usage: node tools/site/released.mjs <new folder>');
        process.exit(2);
    }
    try {
        const { version, support } = await siteData({
            fetch: globalThis.fetch,
            token: process.env.GITHUB_TOKEN,
            pins: JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8')).plugins,
            gh: args =>
                execFileSync('gh', args, {
                    encoding: 'utf8',
                    maxBuffer: 64 * 1024 * 1024,
                    timeout: GH_TIMEOUT_MS,
                    stdio: ['ignore', 'pipe', 'pipe'],
                }),
        });
        fs.mkdirSync(folder);
        const file = path.resolve(folder, 'support.json');
        fs.writeFileSync(file, JSON.stringify(support));
        if (process.env.GITHUB_OUTPUT)
            fs.appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nsupport=${file}\n`);
        console.log(`the newest release that is out is ${version}`);
        for (const p of support.plugins)
            console.log(`${p.id} ${p.version}: ${p.games.length} games`);
    } catch (e) {
        /* Reported: the step fails, so nothing is published and the site stays as it is. */
        console.error(`not published: ${oneLine(e)}`);
        process.exit(1);
    }
}
