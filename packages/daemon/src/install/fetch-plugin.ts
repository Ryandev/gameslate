import { createHash } from 'node:crypto';
import {
    PluginManifestSchema,
    guard,
    contractProblemOfRaw,
    minSdkProblemOfRaw,
    type PluginManifest,
} from '@mabelguide/sdk';
import { privateHostProblem } from './public-host.js';
import { readZip, topFolder, type ZipFile } from './zip.js';

/*
 * Fetches what a player pasted under the cog's "Add plugin": a published manifest (preferred: it
 * names the zip and its sha256, and is checked for updates) or a plain zip (validated the same
 * way, its `.zip.sha256` used when one sits beside it). Everything fetched is untrusted: sizes are
 * capped, the manifest is parsed with the sdk's schema, and the zip is refused unless its hash
 * matches and its own manifest is the published one.
 */

/** Fetches one URL and returns its response, a redirect included: `get` follows redirects
 * itself, so each hop is checked (the real one is public-host.ts `publicOnlyFetch`). */
export type FetchFn = (url: string) => Promise<Response>;

const MAX_REDIRECTS = 5;

const MANIFEST_MAX_BYTES = 256 * 1024;
export const BUNDLE_MAX_BYTES = 64 * 1024 * 1024;
const SIDECAR_MAX_BYTES = 1024;
const HTTP_NOT_FOUND = 404;
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

export const sha256Of = (data: Buffer): string => createHash('sha256').update(data).digest('hex');

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** `raw` (resolved against `base` when relative) as an https URL on the public internet;
 * throws for any other scheme and for local hosts. */
export function httpsUrl(raw: string, base?: string): string {
    let url: URL;
    try {
        url = base ? new URL(raw, base) : new URL(raw);
    } catch {
        throw new Error(`not a URL: ${raw}`);
    }
    guard(url.protocol === 'https:', `only https URLs are fetched, not ${url.href}`);
    const local = privateHostProblem(url.hostname);
    guard(!local, `only public URLs are fetched: ${local}`);
    return url.href;
}

/** A request that never got its answer, or lost it on the way: worth trying again later (a
 * first-start install does, PLUGINS-65). A refusal, a hash that differs or a 404 is not one. */
export class NetworkFailure extends Error {}

const SERVER_ERROR = 500;

const isRedirect = (status: number) => status >= 300 && status < 400 && status !== 304;

/** Refuses an address on a host its plugin's link doesn't keep to. */
export function guardHost(
    url: string,
    what: string,
    hostOk: (url: URL) => boolean = () => true,
): void {
    guard(hostOk(new URL(url)), () => `${what}: ${new URL(url).hostname} is refused`);
}

/** `url`'s response after redirects, each hop checked by `httpsUrl`. */
async function get(
    fetchFn: FetchFn,
    url: string,
    what: string,
    hostOk: (url: URL) => boolean = () => true,
): Promise<Response> {
    let at = httpsUrl(url);
    guardHost(at, what, hostOk);
    for (let hops = 0; ; hops++) {
        const resp = await fetchFn(at).catch((e: unknown) => {
            throw new NetworkFailure(`couldn't fetch ${what} (${message(e)})`);
        });
        if (!isRedirect(resp.status)) return resp;
        const location = resp.headers.get('location');
        guard(location, `${what}: HTTP ${resp.status} without a Location`);
        guard(!(hops >= MAX_REDIRECTS), `${what}: more than ${MAX_REDIRECTS} redirects`);
        at = httpsUrl(location, at);
        guard(
            hostOk(new URL(at)),
            () => `${what}: redirected to ${new URL(at).hostname}, which is refused`,
        );
    }
}

/** A body over its cap. */
export class TooLarge extends Error {}

/** The response body, refusing more than `maxBytes` (counted as it arrives). */
export async function readCapped(resp: Response, maxBytes: number, what: string): Promise<Buffer> {
    if (Number(resp.headers.get('content-length') ?? 0) > maxBytes)
        throw new TooLarge(`${what} is larger than ${maxBytes} bytes`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = resp.body?.getReader();
    if (!reader) return Buffer.alloc(0);
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) {
            await reader.cancel();
            throw new TooLarge(`${what} is larger than ${maxBytes} bytes`);
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks);
}

/** Downloads `url`, following redirects (`get`), refusing more than `maxBytes`. Plugin
 * downloads (assets/downloads.ts) use it too. */
export async function download(
    fetchFn: FetchFn,
    url: string,
    maxBytes: number,
    what: string,
    hostOk?: (url: URL) => boolean,
): Promise<{ body: Buffer }> {
    const resp = await get(fetchFn, url, what, hostOk);
    guard(resp.ok, `${what}: HTTP ${resp.status}`);
    return { body: await readCapped(resp, maxBytes, what) };
}

export function parseManifest(raw: unknown, what: string): PluginManifest {
    /* before the schema: an older core can't read a newer manifest's shape (SETTINGS-147) */
    const tooNew = minSdkProblemOfRaw(raw) ?? contractProblemOfRaw(raw);
    guard(!tooNew, `${what}: ${tooNew}`);
    const parsed = PluginManifestSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    const issues = parsed.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join('; ');
    throw new Error(`${what} isn't a valid plugin manifest: ${issues}`);
}

/** The manifest inside a release zip (`<id>/manifest.json`), checked against its folder name. */
export function zipManifest(files: readonly ZipFile[]): PluginManifest {
    const top = topFolder(files);
    const file = files.find(f => f.name === `${top}/manifest.json`);
    guard(file, `the zip has no ${top}/manifest.json`);
    let raw: unknown;
    try {
        raw = JSON.parse(file.data.toString('utf8'));
    } catch (e) {
        throw new Error(`the zip's manifest.json isn't JSON (${message(e)})`);
    }
    const manifest = parseManifest(raw, "the zip's manifest.json");
    guard(manifest.id === top, `the zip's folder ${top} holds plugin ${manifest.id}`);
    guard(!manifest.bundle, "the zip's own manifest names a bundle");
    return manifest;
}

/** Why the zip's own manifest isn't the published one (minus `bundle`), or null: the player
 * confirmed the published one, so the zip may not ask for anything else. */
export function zipMismatch(published: PluginManifest, inner: PluginManifest): string | null {
    if (inner.id !== published.id || inner.version !== published.version)
        return `the zip holds ${inner.id} ${inner.version}, the manifest says ${published.id} ${published.version}`;
    const { bundle: _bundle, ...rest } = published;
    return JSON.stringify(rest) === JSON.stringify(inner)
        ? null
        : "the zip's manifest differs from the published one";
}

export type Fetched =
    | {
          kind: 'manifest';
          url: string;
          /** the published manifest (with `bundle`) */
          manifest: PluginManifest;
          /** the zip's absolute URL and sha256 */
          bundle: { url: string; sha256: string };
      }
    | {
          kind: 'zip';
          url: string;
          /** the zip's own manifest */
          manifest: PluginManifest;
          zip: Buffer;
          sha256: string;
          checksum: 'sidecar' | 'none';
      };

/** The `.zip.sha256` beside a zip URL: its hash, or null when there is none (a 404). */
async function sidecarHash(
    fetchFn: FetchFn,
    zipUrl: string,
    hostOk?: (url: URL) => boolean,
): Promise<string | null> {
    const url = `${zipUrl}.sha256`;
    const resp = await get(fetchFn, url, url, hostOk);
    if (resp.status === HTTP_NOT_FOUND) return null;
    guard(resp.ok, `${url}: HTTP ${resp.status}`);
    const text = (await readCapped(resp, SIDECAR_MAX_BYTES, url)).toString('utf8');
    const hash = /^([0-9a-fA-F]{64})(\s|$)/.exec(text.trim())?.[1];
    guard(hash, `${url} doesn't start with a sha256`);
    return hash.toLowerCase();
}

/** What the URL holds: a published manifest naming its zip, or a zip (downloaded, its own
 * manifest read). Throws, with the reason, for anything else. */
export async function fetchPluginSource(
    fetchFn: FetchFn,
    rawUrl: string,
    hostOk?: (url: URL) => boolean,
): Promise<Fetched> {
    const url = httpsUrl(rawUrl.trim());
    const { body } = await download(fetchFn, url, BUNDLE_MAX_BYTES, url, hostOk);
    if (body.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC)) {
        const sha256 = sha256Of(body);
        const published = await sidecarHash(fetchFn, url, hostOk);
        guard(
            !published || published === sha256,
            `the zip's sha256 is ${sha256}, its .sha256 file says ${published}`,
        );
        const manifest = zipManifest(readZip(body));
        return {
            kind: 'zip',
            url,
            manifest,
            zip: body,
            sha256,
            checksum: published ? 'sidecar' : 'none',
        };
    }
    guard(body.length <= MANIFEST_MAX_BYTES, `${url} is neither a zip nor a manifest`);
    let raw: unknown;
    try {
        raw = JSON.parse(body.toString('utf8'));
    } catch {
        throw new Error(`${url} is neither a zip nor a plugin manifest`);
    }
    const manifest = parseManifest(raw, url);
    guard(
        manifest.bundle,
        `${url} names no bundle: use the release's published manifest.json, or the zip's own URL`,
    );
    return {
        kind: 'manifest',
        url,
        manifest,
        bundle: {
            /* against the URL given, not where redirects ended: GitHub sends a release asset on
             * to a signed CDN URL, beside which the zip isn't. `latest/download/<zip>` and a
             * pinned release's `download/vX/<zip>` both reach the zip; its hash pins it either way */
            url: httpsUrl(manifest.bundle.url, url),
            sha256: manifest.bundle.sha256,
        },
    };
}

/** Downloads a published manifest's zip; refused unless its sha256 is the manifest's. */
export async function downloadBundle(
    fetchFn: FetchFn,
    bundle: { url: string; sha256: string },
    hostOk?: (url: URL) => boolean,
): Promise<Buffer> {
    const { body } = await download(fetchFn, bundle.url, BUNDLE_MAX_BYTES, bundle.url, hostOk);
    const actual = sha256Of(body);
    guard(
        actual === bundle.sha256,
        `the zip's sha256 is ${actual}, the manifest says ${bundle.sha256}`,
    );
    return body;
}

/** The hosts a known plugin's zip may come from (SETTINGS-91): github.com, and the two hosts
 * its release assets redirect to, on the https port. */
const GITHUB_HOSTS = new Set([
    'github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
]);
export const githubHost = (url: URL): boolean => GITHUB_HOSTS.has(url.hostname) && url.port === '';

/** The hosts a plugin's link keeps to, at Add, Install and each update (PLUGINS-104): GitHub's for a
 * github.com link, its manifest, its zip and every redirect; any public one for another link. */
export const hostsOfLink = (link: string): ((url: URL) => boolean) | undefined =>
    new URL(link).hostname === 'github.com' ? githubHost : undefined;

/** A known plugin's zip: exactly its URL, nothing beside it, redirects only to GitHub's hosts;
 * refused unless its sha256 is the index's. */
export async function downloadKnownZip(
    fetchFn: FetchFn,
    pin: { url: string; sha256: string },
): Promise<Buffer> {
    const resp = await get(fetchFn, pin.url, pin.url, githubHost);
    if (resp.status >= SERVER_ERROR) throw new NetworkFailure(`${pin.url}: HTTP ${resp.status}`);
    guard(resp.ok, () => `${pin.url}: HTTP ${resp.status}`);
    const body = await readCapped(resp, BUNDLE_MAX_BYTES, pin.url).catch((e: unknown) => {
        /* a body cut short is the network's; a body over its cap is not */
        throw e instanceof TooLarge ? e : new NetworkFailure(`${pin.url}: ${message(e)}`);
    });
    const actual = sha256Of(body);
    guard(
        actual === pin.sha256,
        () => `the zip's sha256 is ${actual}, the core's index says ${pin.sha256}`,
    );
    return body;
}
