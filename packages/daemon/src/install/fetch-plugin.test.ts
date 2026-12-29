import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fakeFetch, makeRelease, serve, type FakeRoute } from '../testing/plugin-release.js';
import { zipEntries } from '../../../sdk/build/zip.mjs';
import {
    downloadBundle,
    fetchPluginSource,
    httpsUrl,
    parseManifest,
    zipManifest,
    zipMismatch,
} from './fetch-plugin.js';
import { SDK_VERSION } from '@gameslate/sdk';
import { readZip } from './zip.js';

const BASE = 'https://github.com/o/gameslate-demo/releases/download/v1.0.0';
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describe('fetchPluginSource: a published manifest', () => {
    it('validates it and resolves its zip against the URL it was served from', async () => {
        const routes = new Map<string, Buffer | string>();
        const release = makeRelease();
        serve(routes, BASE, release);
        const { fetch } = fakeFetch(routes);
        const fetched = await fetchPluginSource(fetch, `${BASE}/manifest.json`);
        expect(fetched.kind).toBe('manifest');
        if (fetched.kind !== 'manifest') return;
        expect(fetched.manifest.id).toBe('demo');
        expect(fetched.bundle).toEqual({
            url: `${BASE}/demo-1.0.0.zip`,
            sha256: sha(release.zip),
        });
    });

    /* Review fix: GitHub redirects a release asset on to a signed CDN URL, beside which the zip
     * isn't; resolving against the end of the redirects broke every install from latest/ */
    it('resolves the zip against the URL given, not where redirects ended', async () => {
        const release = makeRelease();
        const latest = 'https://github.com/o/gameslate-demo/releases/latest/download';
        const cdn = 'https://release-assets.githubusercontent.com/asset/123/abc?X-Amz-Signature=x';
        const routes = new Map<string, FakeRoute>([
            [`${latest}/manifest.json`, { location: cdn }],
            [cdn, JSON.stringify(release.published)],
        ]);
        const fetched = await fetchPluginSource(fakeFetch(routes).fetch, `${latest}/manifest.json`);
        expect(fetched.kind === 'manifest' && fetched.bundle.url).toBe(`${latest}/demo-1.0.0.zip`);
    });

    /* Review fix: redirects were followed by fetch before any check, so an https URL could lead
     * the daemon to http or to a machine on the player's network */
    it.each([
        ['http://example.com/manifest.json', /only https/],
        ['https://127.0.0.1/manifest.json', /local network address/],
        ['https://192.168.1.1/manifest.json', /local network address/],
        ['https://[fe80::1]/manifest.json', /local network address/],
        ['https://localhost/manifest.json', /is this machine/],
        ['https://router.local/manifest.json', /local network name/],
        /* the sdk's name rule, shared with credit links since #32 */
        ['https://nas.lan/manifest.json', /local network name/],
        ['https://printer.home.arpa/manifest.json', /local network name/],
        ['https://build.internal/manifest.json', /local network name/],
    ])('refuses a redirect to %s', async (to, why) => {
        const routes = new Map<string, FakeRoute>([
            [`${BASE}/manifest.json`, { location: to }],
            [to, JSON.stringify(makeRelease().published)],
        ]);
        const { fetch, requests } = fakeFetch(routes);
        await expect(fetchPluginSource(fetch, `${BASE}/manifest.json`)).rejects.toThrow(why);
        expect(requests).toEqual([`${BASE}/manifest.json`]);
    });

    it('follows a relative Location, up to five hops', async () => {
        const release = makeRelease();
        const routes = new Map<string, FakeRoute>([
            [`${BASE}/m5`, JSON.stringify(release.published)],
        ]);
        for (let i = 0; i < 5; i++) routes.set(`${BASE}/m${i}`, { location: `m${i + 1}` });
        const fetched = await fetchPluginSource(fakeFetch(routes).fetch, `${BASE}/m0`);
        expect(fetched.manifest.id).toBe('demo');
        routes.set(`${BASE}/m6`, { location: 'm0' });
        await expect(fetchPluginSource(fakeFetch(routes).fetch, `${BASE}/m6`)).rejects.toThrow(
            /more than 5 redirects/,
        );
    });

    it('refuses a redirect without a Location', async () => {
        const bare = () => Promise.resolve(new Response(null, { status: 301 }));
        await expect(fetchPluginSource(bare, `${BASE}/manifest.json`)).rejects.toThrow(
            /HTTP 301 without a Location/,
        );
    });

    it('refuses a manifest that fails the schema, or names no zip', async () => {
        const routes = new Map<string, Buffer | string>([
            [`${BASE}/bad.json`, JSON.stringify({ id: 'Bad Id' })],
            [`${BASE}/built.json`, JSON.stringify(makeRelease().manifest)],
        ]);
        const { fetch } = fakeFetch(routes);
        await expect(fetchPluginSource(fetch, `${BASE}/bad.json`)).rejects.toThrow(
            /isn't a valid plugin manifest/,
        );
        await expect(fetchPluginSource(fetch, `${BASE}/built.json`)).rejects.toThrow(
            /names no bundle/,
        );
    });

    it('refuses anything but https, a failed request and an oversized body', async () => {
        const { fetch } = fakeFetch(new Map([[`${BASE}/big`, Buffer.alloc(300 * 1024, 32)]]));
        await expect(fetchPluginSource(fetch, 'http://example.com/manifest.json')).rejects.toThrow(
            /only https/,
        );
        await expect(fetchPluginSource(fetch, `${BASE}/missing.json`)).rejects.toThrow(/HTTP 404/);
        await expect(fetchPluginSource(fetch, `${BASE}/big`)).rejects.toThrow(
            /neither a zip nor a manifest/,
        );
        const huge = () =>
            Promise.resolve(
                new Response('x', { headers: { 'content-length': String(1024 * 1024 * 1024) } }),
            );
        await expect(fetchPluginSource(huge, `${BASE}/manifest.json`)).rejects.toThrow(
            /larger than/,
        );
    });
});

describe('fetchPluginSource: a body that never says its size', () => {
    it('stops reading once it passes the limit', async () => {
        const chunk = new Uint8Array(1024 * 1024);
        let sent = 0;
        const endless = () =>
            Promise.resolve(
                new Response(
                    new ReadableStream<Uint8Array>({
                        pull(controller) {
                            sent++;
                            controller.enqueue(chunk);
                        },
                    }),
                ),
            );
        await expect(fetchPluginSource(endless, `${BASE}/manifest.json`)).rejects.toThrow(
            /larger than/,
        );
        expect(sent).toBeLessThan(70);
    });
});

describe('fetchPluginSource: a plain zip', () => {
    const release = makeRelease();
    const zipUrl = `${BASE}/demo-1.0.0.zip`;

    it("reads the zip's own manifest, and its .sha256 when one sits beside it", async () => {
        const routes = new Map<string, Buffer | string>([
            [zipUrl, release.zip],
            [`${zipUrl}.sha256`, `${sha(release.zip)}  demo-1.0.0.zip\n`],
        ]);
        const fetched = await fetchPluginSource(fakeFetch(routes).fetch, zipUrl);
        expect(fetched.kind === 'zip' && [fetched.manifest.version, fetched.checksum]).toEqual([
            '1.0.0',
            'sidecar',
        ]);
    });

    it('has no checksum without a .sha256, and refuses one that disagrees', async () => {
        const routes = new Map<string, Buffer | string>([[zipUrl, release.zip]]);
        const plain = await fetchPluginSource(fakeFetch(routes).fetch, zipUrl);
        expect(plain.kind === 'zip' && plain.checksum).toBe('none');
        routes.set(`${zipUrl}.sha256`, `${'0'.repeat(64)}  demo-1.0.0.zip\n`);
        await expect(fetchPluginSource(fakeFetch(routes).fetch, zipUrl)).rejects.toThrow(
            /its \.sha256 file says/,
        );
    });

    it('refuses when the .sha256 request fails other than with a 404', async () => {
        const failing = (url: string) =>
            Promise.resolve(
                url.endsWith('.sha256')
                    ? new Response('', { status: 500 })
                    : new Response(new Uint8Array(release.zip)),
            );
        await expect(fetchPluginSource(failing, zipUrl)).rejects.toThrow(/HTTP 500/);
    });

    it("refuses a .sha256 that doesn't start with a hash", async () => {
        const routes = new Map<string, FakeRoute>([
            [zipUrl, release.zip],
            [`${zipUrl}.sha256`, `demo-1.0.0.zip  ${sha(release.zip)}\n`],
        ]);
        await expect(fetchPluginSource(fakeFetch(routes).fetch, zipUrl)).rejects.toThrow(
            /doesn't start with a sha256/,
        );
    });

    it('checks where the .sha256 redirects to, like any other request', async () => {
        const routes = new Map<string, FakeRoute>([
            [zipUrl, release.zip],
            [`${zipUrl}.sha256`, { location: 'http://example.com/demo.zip.sha256' }],
        ]);
        await expect(fetchPluginSource(fakeFetch(routes).fetch, zipUrl)).rejects.toThrow(
            /only https/,
        );
    });
});

describe('downloadBundle', () => {
    it("refuses a zip whose sha256 isn't the manifest's", async () => {
        const release = makeRelease();
        const routes = new Map<string, Buffer | string>([[`${BASE}/z.zip`, release.zip]]);
        const { fetch } = fakeFetch(routes);
        const url = `${BASE}/z.zip`;
        await expect(downloadBundle(fetch, { url, sha256: sha(release.zip) })).resolves.toEqual(
            release.zip,
        );
        await expect(downloadBundle(fetch, { url, sha256: 'f'.repeat(64) })).rejects.toThrow(
            /the manifest says/,
        );
    });
});

describe('zipMismatch', () => {
    const { published } = makeRelease();
    it('accepts the published manifest without its bundle', () => {
        expect(zipMismatch(published, makeRelease().manifest)).toBeNull();
    });
    it('refuses another id or version, or anything else that differs', () => {
        expect(zipMismatch(published, makeRelease({ version: '1.0.1' }).manifest)).toMatch(
            /holds demo 1\.0\.1/,
        );
        expect(zipMismatch(published, makeRelease({ games: ['other'] }).manifest)).toMatch(
            /differs/,
        );
    });
});

describe('httpsUrl', () => {
    it('resolves a relative URL against its base', () => {
        expect(httpsUrl('a.zip', 'https://h.example/x/manifest.json')).toBe(
            'https://h.example/x/a.zip',
        );
        expect(() => httpsUrl('file:///etc/passwd')).toThrow(/only https/);
        expect(() => httpsUrl('not a url')).toThrow(/not a URL/);
    });
});

describe('zipManifest', () => {
    const entry = (name: string, data: string) => ({ name, data: Buffer.from(data) });
    const { manifest, published } = makeRelease();
    const read = (...entries: { name: string; data: Buffer }[]) =>
        zipManifest(readZip(zipEntries(entries)));

    it.each([
        ['no <top>/manifest.json', [entry('demo/live.js', '')], /has no demo\/manifest\.json/],
        ['a manifest that is not JSON', [entry('demo/manifest.json', '{')], /isn't JSON/],
        [
            'a folder named for another plugin',
            [entry('other/manifest.json', JSON.stringify(manifest))],
            /folder other holds plugin demo/,
        ],
        [
            'an inner manifest naming a bundle',
            [entry('demo/manifest.json', JSON.stringify(published))],
            /names a bundle/,
        ],
    ])('refuses %s', (_what, entries, why) => {
        expect(() => read(...entries)).toThrow(why);
    });

    it("reads the plugin's own manifest", () => {
        expect(read(entry('demo/manifest.json', JSON.stringify(manifest)))).toEqual(manifest);
    });
});

/* "Closing the sandbox": an extract module ran as plain Node; the manifest schema has no such
 * key any more, so a plugin naming one fails it */
describe('a plugin with an extract module', () => {
    const release = makeRelease({ extract: true });

    it('is refused at its published manifest', async () => {
        const routes = new Map<string, FakeRoute>();
        serve(routes, BASE, release);
        await expect(
            fetchPluginSource(fakeFetch(routes).fetch, `${BASE}/manifest.json`),
        ).rejects.toThrow(/isn't a valid plugin manifest: .*Unrecognized key.*'extract'/);
    });

    it('is refused as a plain zip, and inside a zip', async () => {
        const zipUrl = `${BASE}/demo.zip`;
        const routes = new Map<string, FakeRoute>([[zipUrl, release.zip]]);
        await expect(fetchPluginSource(fakeFetch(routes).fetch, zipUrl)).rejects.toThrow(
            /Unrecognized key.*'extract'/,
        );
        expect(() => zipManifest(readZip(release.zip))).toThrow(/Unrecognized key.*'extract'/);
    });
});

describe('parseManifest: minSdk', () => {
    const manifestWith = (minSdk?: string) => ({
        ...makeRelease().published,
        ...(minSdk ? { minSdk } : {}),
    });

    it('SETTINGS-66: refuses, at install, a plugin that needs a newer sdk, naming both versions', () => {
        expect(() => parseManifest(manifestWith('99.0.0'), 'the manifest')).toThrow(
            `the manifest: This plugin needs a newer GameSlate: update GameSlate and try again (it needs sdk 99.0.0 or later; this one has ${SDK_VERSION}).`,
        );
    });

    it('SETTINGS-147: refuses, before the schema is read, a manifest that needs a newer GameSlate', () => {
        /* a field an older core's schema doesn't know: the schema error would hide the reason */
        const newer = { ...manifestWith('99.0.0'), aFieldFromTheFuture: { shape: 'unknown' } };
        expect(() => parseManifest(newer, 'the manifest')).toThrow(
            /^the manifest: This plugin needs a newer GameSlate/,
        );
        expect(() => parseManifest({ ...newer, id: 5 }, 'the manifest')).toThrow(
            /This plugin needs a newer GameSlate/,
        );
        /* without minSdk the schema's own words stand */
        expect(() => parseManifest({ id: 5 }, 'the manifest')).toThrow(
            /isn't a valid plugin manifest/,
        );
    });

    it.each([[undefined], [SDK_VERSION]])(
        'SETTINGS-67: installs one whose minSdk is %s',
        minSdk => {
            expect(parseManifest(manifestWith(minSdk), 'the manifest').id).toBe('demo');
        },
    );
});

describe('parseManifest: another contract (SETTINGS-50, SETTINGS-832)', () => {
    it('tells a real contract-4 manifest its contract, in exactly those words, with an unknown key too', () => {
        const four = {
            id: 'demo',
            name: 'Demo',
            version: '1.0.0',
            sdkApi: 4,
            retiredKey: 'x',
            games: [{ id: 'g', title: 'G', builds: [{ id: 'NTST.2', name: 'G' }] }],
        };
        expect(() => parseManifest(four, 'the manifest')).toThrow(
            'the manifest: built for plugin contract 4, this core speaks 5',
        );
    });
});
