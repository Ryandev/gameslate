/*
 * What the site's tools ask GitHub (docs/specs/site.md, SITE-52, 54): an answer, or an error in our own
 * words, and whether a release is one that somebody can download. Only Node's own modules are used here,
 * so the hourly look (site-follow.mjs) needs no install.
 */
import { isVersion } from './support.mjs';

const TIMEOUT_MS = 30_000;
const SAID_MAX_CHARS = 300;

/** An error as one short line: what a release held may be in it, and a run's log reads some lines as orders. */
export const oneLine = error =>
    (error instanceof Error ? error.message : String(error))
        .replace(/[\s\p{Cc}]+/gu, ' ')
        .trim()
        .slice(0, SAID_MAX_CHARS);

/** An address's answer as JSON; `what` is our own word for it. With `mayLack`, undefined for a 404. */
export async function ask({ fetch, token, what, url, accept, mayLack = false }) {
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
    if (mayLack && answer.status === 404) return undefined;
    if (!answer.ok) throw new Error(`GitHub answered ${answer.status} for ${what}`);
    try {
        return await answer.json();
    } catch (cause) {
        throw new Error(`GitHub's answer for ${what} can't be read`, { cause });
    }
}

/* the version of `releases/latest`, once it is one with every file of `filesOf(version)` to download */
function versionOut(latest, filesOf) {
    const tag = latest?.tag_name;
    const version = typeof tag === 'string' && tag.startsWith('v') ? tag.slice(1) : '';
    if (!isVersion(version)) throw new Error("the latest release's tag is no version");
    if (latest.draft !== false || latest.prerelease !== false)
        throw new Error(`${version} is a draft or a prerelease`);
    const assets = Array.isArray(latest.assets) ? latest.assets : [];
    for (const file of filesOf(version))
        if (!assets.some(a => a?.name === file && a.state === 'uploaded'))
            throw new Error(`the release of ${version} has no ${file}`);
    return version;
}

/** The version of the newest release that is out of `repo` ("owner/name"), holding `filesOf(version)`. */
export const latestVersion = async ({ fetch, token, repo, filesOf }) =>
    versionOut(
        await ask({
            fetch,
            token,
            what: 'the latest release',
            url: `https://api.github.com/repos/${repo}/releases/latest`,
            accept: 'application/vnd.github+json',
        }),
        filesOf,
    );

/** Each pinned plugin with the version of its newest release in place of the pinned one. */
export const newestPins = ({ fetch, token, pins }) =>
    Promise.all(
        pins.map(async ({ id, repo }) => {
            try {
                const filesOf = v => ['manifest.json', `${id}-${v}.zip`];
                return { id, repo, version: await latestVersion({ fetch, token, repo, filesOf }) };
            } catch (cause) {
                throw new Error(`${id}: ${cause.message}`, { cause });
            }
        }),
    );
