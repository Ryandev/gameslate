import { readCapped, TooLarge, type FetchFn } from '../install/fetch-plugin.js';
import { UpdateRefused } from './signed-files.js';

/*
 * The updater's only reach off the laptop (docs/specs/updates.md, UPDATES-10): the core's own
 * release assets on GitHub, following redirects only to GitHub's asset hosts, over https, with
 * every size capped. The fetch function underneath is the daemon's public-only fetch, which
 * doesn't follow redirects itself (install/public-host.ts).
 */

const REPO_RELEASES_PATH = '/Ryandev/gameslate/releases/';
const RELEASES = `https://github.com${REPO_RELEASES_PATH}`;
/* where github.com sends a release asset's download */
const ASSET_HOSTS: ReadonlySet<string> = new Set([
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
]);
const MAX_REDIRECTS = 5;

export const LATEST_ASSETS = [
    'release-key.json',
    'release-key.json.sig',
    'update-manifest.json',
    'update-manifest.json.sig',
] as const;
export type LatestAsset = (typeof LATEST_ASSETS)[number];

/** A latest release's asset, by its fixed name. */
export const latestAssetUrl = (name: LatestAsset): string => `${RELEASES}latest/download/${name}`;

/** The tester zip of a version the signed manifest named (its form checked by the schema). */
export const zipUrl = (version: string): string =>
    `${RELEASES}download/v${version}/GameSlate-${version}-windows.zip`;

/** Whether the updater may fetch `url`: the core's releases on github.com, or an asset host. */
export function allowedReleaseUrl(raw: string): boolean {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        /* Recovered: an unparseable address is not an allowed release address, so false */
        return false;
    }
    if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return false;
    if (ASSET_HOSTS.has(url.hostname)) return true;
    return url.hostname === 'github.com' && url.pathname.startsWith(REPO_RELEASES_PATH);
}

/** Thrown for a fetch that couldn't finish: the network, or an HTTP error. */
export class UpdateUnreachable extends Error {}

const isRedirect = (status: number) => status >= 300 && status < 400 && status !== 304;

/** `url`'s body, after at most 5 redirects each checked by `allowedReleaseUrl`, refusing more
 * than `maxBytes`. */
export async function fetchReleaseFile(
    fetchFn: FetchFn,
    url: string,
    maxBytes: number,
): Promise<Buffer> {
    let at = url;
    for (let hops = 0; ; hops++) {
        if (!allowedReleaseUrl(at)) throw new UpdateRefused('wrong-host');
        const resp = await fetchFn(at).catch((e: unknown) => {
            throw new UpdateUnreachable(e instanceof Error ? e.message : String(e));
        });
        if (isRedirect(resp.status)) {
            const location = resp.headers.get('location');
            if (!location || hops >= MAX_REDIRECTS)
                throw new UpdateUnreachable(`${at}: a redirect without an end`);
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
