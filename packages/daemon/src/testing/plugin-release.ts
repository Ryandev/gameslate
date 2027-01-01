import { createHash } from 'node:crypto';
import { SDK_API, type GameBuild, type PluginManifest } from '@mabelguide/sdk';
import { zipEntries } from '../../../sdk/build/zip.mjs';

/*
 * A plugin release as `mabel-plugin build --release` makes one (the zip, the published
 * manifest naming it), served by a fake fetch: for the install tests, which never touch a network.
 */

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

export interface ReleaseOptions {
    id?: string;
    version?: string;
    games?: string[];
    /** with an asset extractor reading these folders */
    folders?: string[];
    /** the files its location declares, when it declares any */
    files?: string[];
    /** with an older contract's `extract` module (code outside the sandbox), which no manifest
     * may name any more */
    extract?: boolean;
    /** the builds each game declares it reads ({ id, name }) */
    builds?: GameBuild[];
    /** the oldest core sdk it needs (a build with gameCodeSha1 needs 0.29.0) */
    minSdk?: string;
    /** the contract it is built for (4: no build says its kind) */
    sdkApi?: number;
    /** the text of its live.js, when the test needs code that does something */
    live?: string;
}

export interface Release {
    /** the manifest inside the zip */
    manifest: PluginManifest;
    zip: Buffer;
    /** the published manifest: `manifest` plus `bundle` */
    published: PluginManifest;
    /** keys the files carry beyond `manifest` (an `extract` module) */
    unknownKeys: Record<string, unknown>;
}

/* the manifest's `minSdk`: the one asked for, else the one declared files need, else none */
function minSdkField(opts: ReleaseOptions): { minSdk?: string } {
    if (opts.minSdk) return { minSdk: opts.minSdk };
    return opts.files ? { minSdk: '0.15.0' } : {};
}

export function makeRelease(opts: ReleaseOptions = {}): Release {
    const id = opts.id ?? 'demo';
    const version = opts.version ?? '1.0.0';
    const live = opts.live ?? `/* ${id} ${version} */\n`;
    const assets = '/* assets */\n';
    const extract = `export default { id: ${JSON.stringify(id)} };\n`;
    const manifest: PluginManifest = {
        id,
        name: `Demo ${id}`,
        version,
        sdkApi: opts.sdkApi ?? SDK_API,
        testedWith: ['9.9.9'],
        code: { file: 'live.js', sha256: sha256(live) },
        ...minSdkField(opts),
        ...(opts.folders ? { assets: { file: 'assets.js', sha256: sha256(assets) } } : {}),
        games: (opts.games ?? ['demo-game']).map(g => ({
            id: g,
            title: `Game ${g}`,
            inputs: opts.folders
                ? [
                      {
                          label: 'Files',
                          folders: opts.folders,
                          ...(opts.files ? { files: opts.files } : {}),
                      },
                  ]
                : [],
            downloads: [],
            /* every game read lists its builds (SETTINGS-47) */
            builds: opts.builds ?? [{ id: 'aaaa', name: 'game.exe', kind: 'program' }],
        })),
    };
    const unknownKeys = opts.extract
        ? { extract: { file: 'extract.mjs', sha256: sha256(extract) } }
        : {};
    const zip = zipEntries([
        {
            name: `${id}/manifest.json`,
            data: Buffer.from(JSON.stringify({ ...manifest, ...unknownKeys })),
        },
        { name: `${id}/live.js`, data: Buffer.from(live) },
        ...(opts.folders ? [{ name: `${id}/assets.js`, data: Buffer.from(assets) }] : []),
        ...(opts.extract ? [{ name: `${id}/extract.mjs`, data: Buffer.from(extract) }] : []),
    ]);
    const zipName = `${id}-${version}.zip`;
    return {
        manifest,
        zip,
        published: { ...manifest, bundle: { url: zipName, sha256: sha256(zip) } },
        unknownKeys,
    };
}

/** What a fake URL answers: a body, or a redirect to `location` (absolute or relative). */
export type FakeRoute = Buffer | string | { location: string };

/** A fetch over a table of URLs (absent: 404), counting the requests. Like the real one
 * (`publicOnlyFetch`) it doesn't follow redirects. */
export function fakeFetch(routes: Map<string, FakeRoute>): {
    fetch: (url: string) => Promise<Response>;
    requests: string[];
} {
    const requests: string[] = [];
    const answer = (route: FakeRoute | undefined): Response => {
        if (route === undefined) return new Response('not found', { status: 404 });
        if (typeof route === 'string') return new Response(route, { status: 200 });
        if (Buffer.isBuffer(route)) return new Response(new Uint8Array(route), { status: 200 });
        return new Response(null, { status: 302, headers: { location: route.location } });
    };
    return {
        requests,
        fetch: url => {
            requests.push(url);
            return Promise.resolve(answer(routes.get(url)));
        },
    };
}

/** Serves `release` the way a GitHub release does: `<base>/manifest.json` beside its zip. */
export function serve(routes: Map<string, FakeRoute>, base: string, release: Release): void {
    routes.set(
        `${base}/manifest.json`,
        JSON.stringify({ ...release.published, ...release.unknownKeys }),
    );
    routes.set(`${base}/${release.manifest.id}-${release.manifest.version}.zip`, release.zip);
}
