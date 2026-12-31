#!/usr/bin/env node
/*
 * Which release the site offers (docs/specs/site.md, SITE-52): the newest one GitHub has out, never the
 * version `main` carries, which is bumped hours before its release is approved and stays bumped when
 * that release fails. Run by pages.yml before what `main` publishes is built:
 *
 *   node tools/site/released.mjs <new folder>
 *
 * It writes that release's support data there and hands both to the build, through GITHUB_OUTPUT. No answer,
 * or a release without its Setup program or its notes, ends it with why, and nothing is published. What
 * GitHub answers is used, and shown, only once it is known to be a version.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { notesFile } from '../release-page.mjs';
import { REPO_URL } from './shell.mjs';
import { SUPPORT_JSON, isVersion } from './support.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const API = `https://api.github.com/repos${new URL(REPO_URL).pathname}`;
const TIMEOUT_MS = 30_000;

/* GitHub's answer as JSON; `what` is our own word for it */
async function ask({ fetch, token, what, url, accept }) {
    let answer;
    try {
        answer = await fetch(url, {
            headers: {
                accept,
                'x-github-api-version': '2022-11-28',
                ...(token ? { authorization: `Bearer ${token}` } : {}),
            },
            signal: globalThis.AbortSignal.timeout(TIMEOUT_MS),
        });
    } catch (cause) {
        throw new Error(`GitHub gave no answer for ${what}`, { cause });
    }
    if (!answer.ok) throw new Error(`GitHub answered ${answer.status} for ${what}`);
    try {
        return await answer.json();
    } catch (cause) {
        throw new Error(`GitHub's answer for ${what} can't be read`, { cause });
    }
}

/* the version of `releases/latest`, once it is one a player can download */
function versionOut(latest) {
    const tag = latest?.tag_name;
    const version = typeof tag === 'string' && tag.startsWith('v') ? tag.slice(1) : '';
    if (!isVersion(version)) throw new Error("the latest release's tag is no version");
    if (latest.draft !== false || latest.prerelease !== false)
        throw new Error(`${version} is a draft or a prerelease`);
    const setup = `Mabel-${version}-Setup.exe`;
    const assets = Array.isArray(latest.assets) ? latest.assets : [];
    if (!assets.some(a => a?.name === setup && a.state === 'uploaded'))
        throw new Error(`the release of ${version} has no ${setup}`);
    return version;
}

/** The newest release that is out: `{ version, support }`, `support` its games as they are listed. Main's own
 * list when it is that release's, for it may have been put right since; else the one its tag holds. */
export async function newestRelease({ fetch, token, root = ROOT, kept = SUPPORT_JSON }) {
    const version = versionOut(
        await ask({
            fetch,
            token,
            what: 'the latest release',
            url: `${API}/releases/latest`,
            accept: 'application/vnd.github+json',
        }),
    );
    if (!fs.existsSync(path.join(root, notesFile(version))))
        throw new Error(`${version} is out, and there is no ${notesFile(version)} here`);
    const mine = JSON.parse(fs.readFileSync(kept, 'utf8'));
    if (mine.release === `v${version}`) return { version, support: mine };
    const support = await ask({
        fetch,
        token,
        what: `the games of ${version}`,
        url: `${API}/contents/tools/site/support.json?ref=refs/tags/v${version}`,
        accept: 'application/vnd.github.raw+json',
    });
    if (support?.release !== `v${version}`)
        throw new Error(`the games listed at v${version} are another release's`);
    return { version, support };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [folder, ...more] = process.argv.slice(2);
    if (!folder || more.length > 0) {
        console.error('usage: node tools/site/released.mjs <new folder>');
        process.exit(2);
    }
    try {
        const { version, support } = await newestRelease({
            fetch: globalThis.fetch,
            token: process.env.GITHUB_TOKEN,
        });
        fs.mkdirSync(folder);
        const file = path.resolve(folder, 'support.json');
        fs.writeFileSync(file, JSON.stringify(support));
        if (process.env.GITHUB_OUTPUT)
            fs.appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nsupport=${file}\n`);
        console.log(`the newest release that is out is ${version}`);
    } catch (e) {
        /* Reported: the step fails, so nothing is published and the site stays as it is. */
        console.error(`not published: ${e instanceof Error ? e.message : String(e)}`);
        process.exit(1);
    }
}
