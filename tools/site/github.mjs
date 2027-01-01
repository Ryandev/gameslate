/*
 * What the site's tools ask GitHub (docs/specs/site.md, SITE-52, 54): an answer, or an error in our own
 * words, and whether a release is one that somebody can download. Only Node's own modules are used here,
 * so the hourly look (site-follow.mjs) needs no install.
 */
import { isVersion } from './support.mjs';

const TIMEOUT_MS = 30_000;
const SAID_MAX_CHARS = 300;
const ANSWER_MAX_BYTES = 4_000_000;
/* the file or the repository itself is missing, moved away or withheld: no fault of GitHub's */
const NOT_THERE = [404, 410, 451];

/** What a release itself is at fault for, and not GitHub: one plugin's stops that plugin alone (SITE-52).
 * `version` is the release's, where it is known to be one. */
export class Misfit extends Error {
    constructor(message, { version = '', cause } = {}) {
        super(message, { cause });
        this.version = version;
    }
}

/** An error as one short line: what a release held may be in it, and a run's log reads some lines as orders. */
export const oneLine = error =>
    (error instanceof Error ? error.message : String(error))
        .replace(/[\s\p{Cc}]+/gu, ' ')
        .trim()
        .slice(0, SAID_MAX_CHARS);

/** GitHub said nothing of use, which is no plugin's fault: nothing can be published (SITE-52). */
export class NoAnswer extends Error {}

/* read in pieces, so that an endless answer is stopped and never held whole */
async function textOf(answer, what) {
    const decoder = new globalThis.TextDecoder();
    let text = '';
    let bytes = 0;
    for await (const piece of answer.body ?? []) {
        bytes += piece.length;
        if (bytes > ANSWER_MAX_BYTES)
            throw new Misfit(`the answer for ${what} is over ${ANSWER_MAX_BYTES / 1e6} MB`);
        text += decoder.decode(piece, { stream: true });
    }
    return text + decoder.decode();
}

/** An address's answer as JSON; `what` is our own word for it. With `mayLack`, undefined for a 404. */
export async function ask({ fetch, token, what, url, accept, mayLack = false }) {
    let answer;
    let text;
    try {
        answer = await fetch(url, {
            headers: {
                accept,
                'x-github-api-version': '2022-11-28',
                ...(token ? { authorization: `Bearer ${token}` } : {}),
            },
            signal: globalThis.AbortSignal.timeout(TIMEOUT_MS),
        });
        if (answer.ok) text = await textOf(answer, what);
    } catch (cause) {
        if (cause instanceof Misfit) throw cause;
        throw new NoAnswer(`GitHub gave no answer for ${what}`, { cause });
    }
    if (mayLack && answer.status === 404) return undefined;
    const refusal = `GitHub answered ${answer.status} for ${what}`;
    if (NOT_THERE.includes(answer.status)) throw new Misfit(refusal);
    if (!answer.ok) throw new NoAnswer(refusal);
    try {
        return JSON.parse(text);
    } catch (cause) {
        throw new Misfit(`GitHub's answer for ${what} can't be read`, { cause });
    }
}

/* the version of `releases/latest`, once it is one with every file of `filesOf(version)` to download */
function versionOut(latest, filesOf) {
    const tag = latest?.tag_name;
    const version = typeof tag === 'string' && tag.startsWith('v') ? tag.slice(1) : '';
    if (!isVersion(version)) throw new Misfit("the latest release's tag is no version");
    if (latest.draft !== false || latest.prerelease !== false)
        throw new Misfit(`${version} is a draft or a prerelease`, { version });
    const assets = Array.isArray(latest.assets) ? latest.assets : [];
    for (const file of filesOf(version))
        if (!assets.some(a => a?.name === file && a.state === 'uploaded'))
            throw new Misfit(`the release of ${version} has no ${file}`, { version });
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

/** The release of `version` itself, still out: an error for one taken back or made a prerelease since. */
export async function checkStillOut({ fetch, token, repo, version, filesOf }) {
    const release = await ask({
        fetch,
        token,
        what: `the release of ${version}`,
        url: `https://api.github.com/repos/${repo}/releases/tags/v${version}`,
        accept: 'application/vnd.github+json',
    });
    if (versionOut(release, filesOf) !== version)
        throw new Misfit(`the release of ${version} is another's`);
}

/** What a plugin's release holds to be one that somebody can install. */
export const pluginFilesOf = id => version => ['manifest.json', `${id}-${version}.zip`];

/** Each pinned plugin with the version of its newest release in place of the pinned one. A release that is
 * none to have is said in `misfit`, with its version or ''. No answer from GitHub stops them all. */
export const newestPins = ({ fetch, token, pins }) =>
    Promise.all(
        pins.map(async ({ id, repo }) => {
            try {
                const filesOf = pluginFilesOf(id);
                return { id, repo, version: await latestVersion({ fetch, token, repo, filesOf }) };
            } catch (cause) {
                /* Recovered: the site lists this plugin as it was (plugins-out.mjs). */
                if (!(cause instanceof NoAnswer))
                    return { id, repo, version: cause.version ?? '', misfit: cause.message };
                throw new NoAnswer(`${id}: ${cause.message}`, { cause });
            }
        }),
    );
