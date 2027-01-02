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
 * GITHUB_OUTPUT. No answer from GitHub, or a Mabel release that doesn't fit, ends it with why, and nothing is
 * published. A plugin whose newest release doesn't fit is listed as it was, and named (plugins-out.mjs). What comes from a release is data: read by the sdk's own schemas, never run.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { notesFile } from '../release-page.mjs';
import { Misfit, NoAnswer, ask, latestVersion, oneLine } from './github.mjs';
import { checkedList, manifestBuildsOf, windowsBuildsOf } from './list-format.mjs';
import { readMadeFrom } from './made-from.mjs';
import { pluginsOut } from './plugins-out.mjs';
import { REPO_URL } from './shell.mjs';
import { SUPPORT_JSON, isVersion } from './support.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const REPO = new URL(REPO_URL).pathname.slice(1);
const GH_TIMEOUT_MS = 60_000;
const GH_MAX_BYTES = 4_000_000;

/** What GitHub's own program answers. A file that isn't there, or a huge one, is the release's fault; anything
 * else is no answer. `exec` is Node's execFileSync. */
export function runGh(args, exec = execFileSync) {
    try {
        return exec('gh', args, {
            encoding: 'utf8',
            maxBuffer: GH_MAX_BYTES,
            timeout: GH_TIMEOUT_MS,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
    } catch (cause) {
        if (cause.code === 'ENOBUFS')
            throw new Misfit(`${args[1]} is over ${GH_MAX_BYTES / 1e6} MB`, { cause });
        if (/\(HTTP (?:404|410|451)\)/.test(cause.stderr ?? ''))
            throw new Misfit(`GitHub has no ${args[1]}`, { cause });
        throw new NoAnswer(`GitHub gave no answer for ${args[1]}`, { cause });
    }
}

/** The newest Mabel that is out: `{ version, sdk, support, windowsBuilds }`, `sdk` the version a plugin's `minSdk`
 * is held to, `support` the plugins it brings with their games, `windowsBuilds` the core's Windows programs at its
 * tag (SITE-61), `manifestBuilds` the builds of the plugins it ships (SITE-63). Main's own list of games when it is that release's, for it may have been put right since; else
 * the one its tag holds, which must be in the format read (SITE-60). */
export async function newestRelease({ fetch, token, root = ROOT, kept = SUPPORT_JSON }) {
    const version = await latestVersion({
        fetch,
        token,
        repo: REPO,
        filesOf: v => [`Mabel-${v}-Setup.exe`],
    });
    if (!fs.existsSync(path.join(root, notesFile(version))))
        throw new Error(`${version} is out, and there is no ${notesFile(version)} here`);
    const atTag = (what, file, mayLack = false) =>
        ask({
            fetch,
            token,
            what: `${what} of ${version}`,
            url: `https://api.github.com/repos/${REPO}/contents/${file}?ref=refs/tags/v${version}`,
            accept: 'application/vnd.github.raw+json',
            mayLack,
        });
    const sdk = (await atTag('the sdk', 'packages/sdk/package.json'))?.version;
    if (!isVersion(sdk)) throw new Error(`the sdk of ${version} has no version`);
    const windowsBuilds = windowsBuildsOf(
        await atTag('the Windows programs', 'packages/daemon/src/attach/windows-programs.json'),
        `v${version}`,
    );
    /* an older release may hold none: it brings no builds, and the build goes on (SITE-63) */
    const known = await atTag(
        'the plugins',
        'packages/daemon/src/install/known-plugins.json',
        true,
    );
    const manifestBuilds = known === undefined ? [] : manifestBuildsOf(known, `v${version}`);
    const mine = JSON.parse(fs.readFileSync(kept, 'utf8'));
    if (mine.release === `v${version}`)
        return { version, sdk, support: mine, windowsBuilds, manifestBuilds };
    const support = await atTag('the games', 'tools/site/support.json');
    if (support?.release !== `v${version}`)
        throw new Error(`the games listed at v${version} are another release's`);
    return {
        version,
        sdk,
        support: checkedList(support, `v${version}`),
        windowsBuilds,
        manifestBuilds,
    };
}

/** All the published site is made from: Mabel's release, and the plugins as they are out now. */
export async function siteData({ fetch, token, pins, gh, root, kept, now = () => Date.now() }) {
    const { version, sdk, support, windowsBuilds, manifestBuilds } = await newestRelease({
        fetch,
        token,
        root,
        kept,
    });
    const live = await readMadeFrom({ fetch, now });
    const { release, plugins: brings } = support;
    const mabel = { release, sdk, brings, windowsBuilds, manifestBuilds };
    const { plugins, refusals } = await pluginsOut({ fetch, token, pins, gh, mabel, live });
    const at = now();
    const refused = Object.fromEntries(
        refusals.map(({ id, version: v }) => [id, { version: v, at }]),
    );
    return { version, support: { ...mabel, plugins, refused }, refusals };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [folder, ...more] = process.argv.slice(2);
    if (!folder || more.length > 0) {
        console.error('usage: node tools/site/released.mjs <new folder>');
        process.exit(2);
    }
    try {
        const { version, support, refusals } = await siteData({
            fetch: globalThis.fetch,
            token: process.env.GITHUB_TOKEN,
            pins: JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8')).plugins,
            gh: args => runGh(args),
        });
        fs.mkdirSync(folder);
        const file = path.resolve(folder, 'support.json');
        fs.writeFileSync(file, JSON.stringify(support));
        if (process.env.GITHUB_OUTPUT)
            fs.appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nsupport=${file}\n`);
        console.log(`the newest release that is out is ${version}`);
        for (const p of support.plugins)
            console.log(`${p.id} ${p.version}: ${p.games.length} games`);
        for (const { id, version: v, why, shown } of refusals)
            console.log(
                oneLine(
                    `NOT ITS NEWEST: ${id} ${v} is refused, and the site has ${shown || 'none of it'}: ${why}`,
                ),
            );
    } catch (e) {
        /* Reported: the step fails, so nothing is published and the site stays as it is. */
        console.error(`not published: ${oneLine(e)}`);
        process.exit(1);
    }
}
