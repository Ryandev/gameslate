import { describe, expect, it } from 'vitest';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import {
    allowedRedirect,
    isOwnReleaseUrl,
    fetchReleaseFile,
    latestAssetUrl,
    UpdateUnreachable,
    zipUrl,
} from './release-fetch.js';
import { UpdateRefused } from './signed-files.js';

const LATEST = latestAssetUrl('update-manifest.json');
/* what could be reached before #897: the core's own address, or what an asset host leads to */
const reachable = (raw: string) =>
    isOwnReleaseUrl(raw) ||
    (URL.canParse(raw) && allowedRedirect(raw, 'https://objects.githubusercontent.com/x'));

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
            'https://github.com/mabelguide/mabelguide/releases/latest/download/update-manifest.json',
        );
        expect(zipUrl('2.4.0')).toBe(
            'https://github.com/mabelguide/mabelguide/releases/download/v2.4.0/Mabel-2.4.0-windows.zip',
        );
        for (const ok of [
            LATEST,
            'https://objects.githubusercontent.com/x/y?sig=1',
            'https://release-assets.githubusercontent.com/x/y?sig=1',
        ])
            expect(reachable(ok)).toBe(true);
        for (const bad of [
            'http://github.com/mabelguide/mabelguide/releases/latest/download/x',
            'https://github.com/mabelguide/mabelguide-n64/releases/latest/download/x',
            'https://github.com/someone/mabel/releases/download/v1/x',
            'https://github.com/mabelguide/mabelguide/issues/1',
            'https://raw.githubusercontent.com/mabelguide/mabelguide/main/x',
            'https://objects.githubusercontent.com.evil.example/x',
            'https://github.com:8443/mabelguide/mabelguide/releases/x',
            'https://user@github.com/mabelguide/mabelguide/releases/x',
            'not a url',
        ])
            expect({ bad, ok: reachable(bad) }).toEqual({ bad, ok: false });
    });

    it('UPDATES-10: follows redirects to the asset host, and refuses one anywhere else', async () => {
        const routes = new Map<string, FakeRoute>([
            [
                LATEST,
                {
                    location:
                        '/mabelguide/mabelguide/releases/download/v2.4.0/update-manifest.json',
                },
            ],
            [
                'https://github.com/mabelguide/mabelguide/releases/download/v2.4.0/update-manifest.json',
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

    it("UPDATES-29: a redirect from the core's address to another owner's releases is followed", async () => {
        const moved = 'https://github.com/NewOrg/mabelguide-core/releases/download/v2.5.0/x.json';
        const net = fakeFetch(
            new Map<string, FakeRoute>([
                [LATEST, { location: moved }],
                [moved, { location: 'https://release-assets.githubusercontent.com/a?sig=1' }],
                ['https://release-assets.githubusercontent.com/a?sig=1', Buffer.from('{}')],
            ]),
        );
        expect((await fetchReleaseFile(net.fetch, LATEST, 100)).toString()).toBe('{}');
        expect(net.requests).toContain(moved);
    });

    it("UPDATES-29: the first request is the core's own address only, never another owner's", async () => {
        const other = 'https://github.com/NewOrg/mabelguide-core/releases/download/v2.5.0/x.json';
        const net = fakeFetch(new Map<string, FakeRoute>([[other, Buffer.from('{}')]]));
        expect(await refusal(fetchReleaseFile(net.fetch, other, 100))).toBe('wrong-host');
        const asset = 'https://release-assets.githubusercontent.com/a?sig=1';
        expect(await refusal(fetchReleaseFile(net.fetch, asset, 100))).toBe('wrong-host');
        expect(net.requests).toEqual([]);
    });

    it('UPDATES-30: a redirect to any other page, host, scheme, port or login is refused, unrequested', async () => {
        const bads = [
            'https://github.com/NewOrg/mabel/issues/1',
            'https://github.com/login',
            'https://github.com/NewOrg/mabel/releases',
            'https://github.com/NewOrg/mabel/releasesx/download/x',
            'https://github.com/NewOrg/releases/x',
            'https://github.com.evil.test/NewOrg/mabel/releases/download/x',
            'https://evilgithub.com/NewOrg/mabel/releases/download/x',
            'https://GitHub.com.evil.test/NewOrg/mabel/releases/download/x',
            'http://github.com/NewOrg/mabel/releases/download/x',
            'https://github.com:8443/NewOrg/mabel/releases/download/x',
            'https://user@github.com/NewOrg/mabel/releases/download/x',
            'https://user:pw@github.com/NewOrg/mabel/releases/download/x',
            'https://example.com/NewOrg/mabel/releases/download/x',
            'https://raw.githubusercontent.com/NewOrg/mabel/releases/x',
        ];
        for (const bad of bads) {
            const net = fakeFetch(
                new Map<string, FakeRoute>([
                    [LATEST, { location: bad }],
                    [bad, Buffer.from('{}')],
                ]),
            );
            expect({
                bad,
                refusal: await refusal(fetchReleaseFile(net.fetch, LATEST, 100)),
            }).toEqual({
                bad,
                refusal: 'wrong-host',
            });
            expect({ bad, requests: net.requests }).toEqual({ bad, requests: [LATEST] });
        }
    });

    it('UPDATES-34: only plain names, and no dot-dot, encoded slash or backslash in the path', async () => {
        const bads = [
            'https://github.com/New%2FOrg/mabel/releases/download/x',
            'https://github.com/NewOrg/game%2Fslate/releases/download/x',
            'https://github.com/NewOrg/mabel/releases/%2e%2e/x',
            'https://github.com/NewOrg/mabel/releases/download/%2Fx',
            'https://github.com/NewOrg/mabel/releases/download/%5cx',
            'https://github.com/NewOrg/mabel/releases/../../evil/x/releases/y',
            'https://github.com/NewOrg/mabel/releases/a\\b',
            'https://github.com/../mabelguide/releases/x',
            'https://github.com/./mabel/releases/x',
            'https://github.com/NewOrg/../releases/x',
            'https://github.com/New Org/mabel/releases/x',
            'https://github.com/New_Org/mabel/releases/x',
            `https://github.com/${'a'.repeat(40)}/mabel/releases/x`,
            `https://github.com/NewOrg/${'a'.repeat(101)}/releases/x`,
        ];
        for (const bad of bads) {
            const net = fakeFetch(
                new Map<string, FakeRoute>([
                    [LATEST, { location: bad }],
                    [bad, Buffer.from('{}')],
                ]),
            );
            expect({
                bad,
                refusal: await refusal(fetchReleaseFile(net.fetch, LATEST, 100)),
            }).toEqual({
                bad,
                refusal: 'wrong-host',
            });
        }
        const goods = [
            'https://github.com/New-Org1/game.slate_core-2/releases/download/v1/x',
            `https://github.com/${'a'.repeat(39)}/${'b'.repeat(100)}/releases/x`,
        ];
        for (const good of goods) {
            const net = fakeFetch(
                new Map<string, FakeRoute>([
                    [LATEST, { location: good }],
                    [good, Buffer.from('{}')],
                ]),
            );
            expect((await fetchReleaseFile(net.fetch, LATEST, 100)).toString()).toBe('{}');
        }
    });

    it('UPDATES-33: each hop of a chain is checked, and a loop or more than 5 hops is refused', async () => {
        const a = 'https://github.com/OrgA/r/releases/download/x';
        const b = 'https://github.com/OrgB/r/releases/download/x';
        const end = 'https://release-assets.githubusercontent.com/a?sig=1';
        const fine = fakeFetch(
            new Map<string, FakeRoute>([
                [LATEST, { location: a }],
                [a, { location: b }],
                [b, { location: end }],
                [end, Buffer.from('{}')],
            ]),
        );
        expect((await fetchReleaseFile(fine.fetch, LATEST, 100)).toString()).toBe('{}');
        const badSecond = 'https://github.com/OrgB/r/issues/1';
        const bad = fakeFetch(
            new Map<string, FakeRoute>([
                [LATEST, { location: a }],
                [a, { location: badSecond }],
                [badSecond, Buffer.from('{}')],
            ]),
        );
        expect(await refusal(fetchReleaseFile(bad.fetch, LATEST, 100))).toBe('wrong-host');
        expect(bad.requests).toEqual([LATEST, a]);
        const loop = fakeFetch(
            new Map<string, FakeRoute>([
                [LATEST, { location: a }],
                [a, { location: b }],
                [b, { location: a }],
            ]),
        );
        expect(await refusal(fetchReleaseFile(loop.fetch, LATEST, 100))).toBe('unreachable');
        expect(loop.requests).toHaveLength(6);
    });

    it('UPDATES-29: an asset host never leads on to a github.com address', async () => {
        const asset = 'https://release-assets.githubusercontent.com/a?sig=1';
        const back = 'https://github.com/NewOrg/mabel/releases/download/x';
        const net = fakeFetch(
            new Map<string, FakeRoute>([
                [LATEST, { location: asset }],
                [asset, { location: back }],
                [back, Buffer.from('{}')],
            ]),
        );
        expect(await refusal(fetchReleaseFile(net.fetch, LATEST, 100))).toBe('wrong-host');
        expect(net.requests).not.toContain(back);
    });

    it('UPDATES-10: an HTTP error or a dead network is unreachable, not a refusal', async () => {
        const net = fakeFetch(new Map());
        expect(await refusal(fetchReleaseFile(net.fetch, LATEST, 100))).toBe('unreachable');
        const dead = () => Promise.reject(new Error('ENOTFOUND'));
        expect(await refusal(fetchReleaseFile(dead, LATEST, 100))).toBe('unreachable');
    });
});
