import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fakeFetch, makeRelease, serve } from '../testing/plugin-release.js';
import { downloadBundle, fetchPluginSource, httpsUrl, zipMismatch } from './fetch-plugin.js';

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
        const redirected = () => {
            const resp = new Response(JSON.stringify(release.published));
            Object.defineProperty(resp, 'url', {
                value: 'https://release-assets.githubusercontent.com/asset/123/abc?X-Amz-Signature=x',
            });
            return Promise.resolve(resp);
        };
        const latest = 'https://github.com/o/gameslate-demo/releases/latest/download';
        const fetched = await fetchPluginSource(redirected, `${latest}/manifest.json`);
        expect(fetched.kind === 'manifest' && fetched.bundle.url).toBe(`${latest}/demo-1.0.0.zip`);
    });

    it('refuses redirects that end outside https', async () => {
        const toHttp = () => {
            const resp = new Response('{}');
            Object.defineProperty(resp, 'url', { value: 'http://example.com/manifest.json' });
            return Promise.resolve(resp);
        };
        await expect(fetchPluginSource(toHttp, `${BASE}/manifest.json`)).rejects.toThrow(
            /only https/,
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
        expect(httpsUrl('a.zip', 'https://h/x/manifest.json')).toBe('https://h/x/a.zip');
        expect(() => httpsUrl('file:///etc/passwd')).toThrow(/only https/);
        expect(() => httpsUrl('not a url')).toThrow(/not a URL/);
    });
});
