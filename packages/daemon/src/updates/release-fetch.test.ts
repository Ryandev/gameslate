import { describe, expect, it } from 'vitest';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import {
    allowedReleaseUrl,
    fetchReleaseFile,
    latestAssetUrl,
    UpdateUnreachable,
    zipUrl,
} from './release-fetch.js';
import { UpdateRefused } from './signed-files.js';

const LATEST = latestAssetUrl('update-manifest.json');

async function refusal(p: Promise<unknown>): Promise<string> {
    const e: unknown = await p.then(
        () => null,
        (err: unknown) => err,
    );
    if (e instanceof UpdateRefused) return e.reason;
    if (e instanceof UpdateUnreachable) return 'unreachable';
    throw new Error(`expected a refusal, got ${String(e)}`);
}

describe('fetchReleaseFile', () => {
    it("UPDATES-10: fetches only the core's releases on github.com and GitHub's asset hosts, over https", () => {
        expect(LATEST).toBe(
            'https://github.com/Ryandev/gameslate/releases/latest/download/update-manifest.json',
        );
        expect(zipUrl('2.4.0')).toBe(
            'https://github.com/Ryandev/gameslate/releases/download/v2.4.0/GameSlate-2.4.0-windows.zip',
        );
        for (const ok of [
            LATEST,
            'https://objects.githubusercontent.com/x/y?sig=1',
            'https://release-assets.githubusercontent.com/x/y?sig=1',
        ])
            expect(allowedReleaseUrl(ok)).toBe(true);
        for (const bad of [
            'http://github.com/Ryandev/gameslate/releases/latest/download/x',
            'https://github.com/Ryandev/gameslate-n64/releases/latest/download/x',
            'https://github.com/someone/gameslate/releases/download/v1/x',
            'https://github.com/Ryandev/gameslate/issues/1',
            'https://raw.githubusercontent.com/Ryandev/gameslate/main/x',
            'https://objects.githubusercontent.com.evil.example/x',
            'https://github.com:8443/Ryandev/gameslate/releases/x',
            'https://user@github.com/Ryandev/gameslate/releases/x',
            'not a url',
        ])
            expect({ bad, ok: allowedReleaseUrl(bad) }).toEqual({ bad, ok: false });
    });

    it('UPDATES-10: follows redirects to the asset host, and refuses one anywhere else', async () => {
        const routes = new Map<string, FakeRoute>([
            [
                LATEST,
                { location: '/Ryandev/gameslate/releases/download/v2.4.0/update-manifest.json' },
            ],
            [
                'https://github.com/Ryandev/gameslate/releases/download/v2.4.0/update-manifest.json',
                { location: 'https://release-assets.githubusercontent.com/a?sig=1' },
            ],
            ['https://release-assets.githubusercontent.com/a?sig=1', Buffer.from('{}')],
        ]);
        const net = fakeFetch(routes);
        expect((await fetchReleaseFile(net.fetch, LATEST, 100)).toString()).toBe('{}');
        routes.set('https://release-assets.githubusercontent.com/a?sig=1', {
            location: 'https://example.com/elsewhere',
        });
        net.requests.length = 0;
        expect(await refusal(fetchReleaseFile(net.fetch, LATEST, 100))).toBe('wrong-host');
        expect(net.requests).not.toContain('https://example.com/elsewhere');
    });

    it('UPDATES-10: at most 5 redirects, and a body over its cap is refused', async () => {
        const loop = new Map<string, FakeRoute>([[LATEST, { location: LATEST }]]);
        const net = fakeFetch(loop);
        expect(await refusal(fetchReleaseFile(net.fetch, LATEST, 100))).toBe('unreachable');
        expect(net.requests).toHaveLength(6);
        const big = fakeFetch(new Map([[LATEST, Buffer.alloc(101)]]));
        expect(await refusal(fetchReleaseFile(big.fetch, LATEST, 100))).toBe('too-large');
        expect((await fetchReleaseFile(big.fetch, LATEST, 101)).length).toBe(101);
    });

    it('UPDATES-10: an HTTP error or a dead network is unreachable, not a refusal', async () => {
        const net = fakeFetch(new Map());
        expect(await refusal(fetchReleaseFile(net.fetch, LATEST, 100))).toBe('unreachable');
        const dead = () => Promise.reject(new Error('ENOTFOUND'));
        expect(await refusal(fetchReleaseFile(dead, LATEST, 100))).toBe('unreachable');
    });
});
