import { createHash } from 'node:crypto';
import { SDK_API, type PluginManifest } from '@gameslate/sdk';
import { zipEntries } from '../../../sdk/build/zip.mjs';

/*
 * A plugin release as `gameslate-plugin build --release` makes one (the zip, the published
 * manifest naming it), served by a fake fetch: for the install tests, which never touch a network.
 */

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

export interface ReleaseOptions {
    id?: string;
    version?: string;
    games?: string[];
    /** with an asset extractor reading these folders */
    folders?: string[];
}

export interface Release {
    /** the manifest inside the zip */
    manifest: PluginManifest;
    zip: Buffer;
    /** the published manifest: `manifest` plus `bundle` */
    published: PluginManifest;
}

export function makeRelease(opts: ReleaseOptions = {}): Release {
    const id = opts.id ?? 'demo';
    const version = opts.version ?? '1.0.0';
    const live = `/* ${id} ${version} */\n`;
    const assets = '/* assets */\n';
    const manifest: PluginManifest = {
        id,
        name: `Demo ${id}`,
        version,
        sdkApi: SDK_API,
        testedWith: ['9.9.9'],
        code: { file: 'live.js', sha256: sha256(live) },
        ...(opts.folders ? { assets: { file: 'assets.js', sha256: sha256(assets) } } : {}),
        games: (opts.games ?? ['demo-game']).map(g => ({
            id: g,
            title: `Game ${g}`,
            inputs: opts.folders ? [{ label: 'Files', folders: opts.folders }] : [],
        })),
    };
    const zip = zipEntries([
        { name: `${id}/manifest.json`, data: Buffer.from(JSON.stringify(manifest)) },
        { name: `${id}/live.js`, data: Buffer.from(live) },
        ...(opts.folders ? [{ name: `${id}/assets.js`, data: Buffer.from(assets) }] : []),
    ]);
    const zipName = `${id}-${version}.zip`;
    return {
        manifest,
        zip,
        published: { ...manifest, bundle: { url: zipName, sha256: sha256(zip) } },
    };
}

/** A fetch over a table of URLs (absent: 404), counting the requests. */
export function fakeFetch(routes: Map<string, Buffer | string>): {
    fetch: (url: string) => Promise<Response>;
    requests: string[];
} {
    const requests: string[] = [];
    return {
        requests,
        fetch: url => {
            requests.push(url);
            const body = routes.get(url);
            return Promise.resolve(
                body === undefined
                    ? new Response('not found', { status: 404 })
                    : new Response(typeof body === 'string' ? body : new Uint8Array(body), {
                          status: 200,
                      }),
            );
        },
    };
}

/** Serves `release` the way a GitHub release does: `<base>/manifest.json` beside its zip. */
export function serve(routes: Map<string, Buffer | string>, base: string, release: Release): void {
    routes.set(`${base}/manifest.json`, JSON.stringify(release.published));
    routes.set(`${base}/${release.manifest.id}-${release.manifest.version}.zip`, release.zip);
}
