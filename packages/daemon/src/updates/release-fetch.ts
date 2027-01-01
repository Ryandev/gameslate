import { readCapped, TooLarge, type FetchFn } from '../install/fetch-plugin.js';
import { UpdateRefused } from './signed-files.js';

/*
 * The updater's only reach off the laptop (docs/specs/updates.md, UPDATES-10, UPDATES-29): the
 * core's own release assets on GitHub, following redirects only to GitHub's asset hosts or to
 * releases on github.com, over https, with every size capped. The fetch function underneath is
 * the daemon's public-only fetch, which doesn't follow redirects itself (install/public-host.ts).
 * What makes an update ours is its signature (UPDATES-11), never the address it came from.
 */

const REPO_RELEASES_PATH = '/mabelguide/mabelguide/releases/';
const RELEASES = `https://github.com${REPO_RELEASES_PATH}`;
/* where github.com sends a release asset's download */
const ASSET_HOSTS: ReadonlySet<string> = new Set([
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
]);
const MAX_REDIRECTS = 5;
/* GitHub's own limits: an owner is 39 characters, a repository 100 (UPDATES-34) */
const OWNER_NAME = /^[A-Za-z0-9-]{1,39}$/;
const REPO_NAME = /^[A-Za-z0-9_.-]{1,100}$/;
const ENCODED_OR_BACKSLASH = /\\|%2f|%5c|%2e/i;

export const LATEST_ASSETS = [
    'release-key.json',
    'release-key.json.sig',
    'update-manifest.json',
    'update-manifest.json.sig',
    'linux-manifest.json',
    'linux-manifest.json.sig',
] as const;
export type LatestAsset = (typeof LATEST_ASSETS)[number];

/** A latest release's asset, by its fixed name. */
export const latestAssetUrl = (name: LatestAsset): string => `${RELEASES}latest/download/${name}`;

/** The tester zip of a version the signed manifest named (its form checked by the schema). */
export const zipUrl = (version: string): string =>
    `${RELEASES}download/v${version}/Mabel-${version}-windows.zip`;

/** The Linux tarball of a version the signed entry named. */
export const linuxTarballUrl = (version: string): string =>
    `${RELEASES}download/v${version}/mabel-${version}.tar.gz`;

const isPlainHttps = (url: URL): boolean =>
    url.protocol === 'https:' && url.port === '' && !url.username && !url.password;

function parseUrl(raw: string, base?: string): URL | null {
    try {
        return new URL(raw, base);
    } catch {
        /* Recovered: an unparseable address is not an allowed release address, so null */
        return null;
    }
}

/** Whether `raw` is the core's own release address, the only place a first request may go. */
export function isOwnReleaseUrl(raw: string): boolean {
    const url = parseUrl(raw);
    return (
        url !== null &&
        isPlainHttps(url) &&
        url.hostname === 'github.com' &&
        url.pathname.startsWith(REPO_RELEASES_PATH)
    );
}

/* The path as the server wrote it, before `URL` folds `..`, `%2e` and a backslash away. The
 * query is left out: a signed asset address holds encoded slashes. */
function writtenPathIsPlain(location: string): boolean {
    const path = location.split(/[?#]/, 1)[0] ?? '';
    return !ENCODED_OR_BACKSLASH.test(path) && !path.split('/').includes('..');
}

/* `/<owner>/<repo>/releases/<something>` with plain GitHub names (UPDATES-34) */
function isReleasesOfAnyOwner(url: URL): boolean {
    const [lead, owner, repo, releases, ...rest] = url.pathname.split('/');
    return (
        lead === '' &&
        releases === 'releases' &&
        rest.length > 0 &&
        owner !== undefined &&
        repo !== undefined &&
        OWNER_NAME.test(owner) &&
        REPO_NAME.test(repo) &&
        repo !== '.' &&
        repo !== '..'
    );
}

/**
 * Whether a redirect from `from` to `location` may be followed: GitHub's asset hosts, the core's
 * own releases, or, from an address on github.com, another owner's releases (UPDATES-29).
 */
export function allowedRedirect(location: string, from: string): boolean {
    const url = parseUrl(location, from);
    const source = parseUrl(from);
    if (url === null || source === null || !isPlainHttps(url)) return false;
    if (ASSET_HOSTS.has(url.hostname)) return true;
    if (url.hostname !== 'github.com' || !writtenPathIsPlain(location)) return false;
    if (url.pathname.startsWith(REPO_RELEASES_PATH)) return true;
    return source.hostname === 'github.com' && isReleasesOfAnyOwner(url);
}

/** Thrown for a fetch that couldn't finish: the network, or an HTTP error. */
export class UpdateUnreachable extends Error {}

const isRedirect = (status: number) => status >= 300 && status < 400 && status !== 304;

/** `url`, which must be the core's own release address, then its body after at most 5
 * redirects each checked by `allowedRedirect`, refusing more than `maxBytes`. */
export async function fetchReleaseFile(
    fetchFn: FetchFn,
    url: string,
    maxBytes: number,
): Promise<Buffer> {
    if (!isOwnReleaseUrl(url)) throw new UpdateRefused('wrong-host');
    let at = url;
    for (let hops = 0; ; hops++) {
        const resp = await fetchFn(at).catch((e: unknown) => {
            throw new UpdateUnreachable(e instanceof Error ? e.message : String(e));
        });
        if (isRedirect(resp.status)) {
            const location = resp.headers.get('location');
            if (!location || hops >= MAX_REDIRECTS)
                throw new UpdateUnreachable(`${at}: a redirect without an end`);
            if (!allowedRedirect(location, at)) throw new UpdateRefused('wrong-host');
            at = new URL(location, at).href;
            continue;
        }
        if (!resp.ok) throw new UpdateUnreachable(`${at}: HTTP ${resp.status}`);
        try {
            return await readCapped(resp, maxBytes, at);
        } catch (e) {
            if (e instanceof TooLarge) throw new UpdateRefused('too-large');
            throw new UpdateUnreachable(e instanceof Error ? e.message : String(e));
        }
    }
}
