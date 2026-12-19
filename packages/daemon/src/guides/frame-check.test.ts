import { describe, expect, it } from 'vitest';
import type { FetchFn } from '../install/fetch-plugin.js';
import { checkFraming, frameVerdictOf } from './frame-check.js';

const headers = (h: Record<string, string>) => new Headers(h);

describe('frameVerdictOf', () => {
    it.each([
        [{ 'x-frame-options': 'DENY' }],
        [{ 'x-frame-options': 'SAMEORIGIN' }],
        [{ 'x-frame-options': 'sameorigin' }],
        [{ 'x-frame-options': 'SAMEORIGIN, DENY' }],
        [{ 'content-security-policy': "frame-ancestors 'none'" }],
        [{ 'content-security-policy': "frame-ancestors 'self'" }],
        [{ 'content-security-policy': "default-src 'self'; frame-ancestors https://a.example" }],
        [{ 'content-security-policy': "frame-ancestors *, frame-ancestors 'none'" }],
        [{ 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'ALLOWALL' }],
    ])('GUIDES-07: %j is refused', h => {
        expect(frameVerdictOf(headers(h))).toBe('refused');
    });

    it.each([
        [{}],
        [{ 'content-type': 'text/html' }],
        [{ 'content-security-policy': "default-src 'self'" }],
        [{ 'content-security-policy': 'frame-ancestors *' }],
        [{ 'content-security-policy': 'frame-ancestors https:' }],
        /* a CSP's frame-ancestors wins over X-Frame-Options, as in a browser */
        [{ 'content-security-policy': 'frame-ancestors *', 'x-frame-options': 'DENY' }],
        [{ 'x-frame-options': 'ALLOW-FROM https://a.example' }],
    ])('GUIDES-07: %j is allowed', h => {
        expect(frameVerdictOf(headers(h))).toBe('allowed');
    });
});

const reply = (status: number, h: Record<string, string> = {}) =>
    new Response('body', { status, headers: h });
const fetchOf =
    (answers: Record<string, Response | Error>): FetchFn =>
    url => {
        const a = answers[url];
        if (a === undefined) return Promise.reject(new Error(`unexpected ${url}`));
        return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    };

describe('checkFraming', () => {
    const verdictOf = async (f: FetchFn, u: string) => (await checkFraming(f, u)).verdict;

    const URL1 = 'https://example.org/guide';

    it('GUIDES-07: reads the verdict from a successful reply', async () => {
        expect(await verdictOf(fetchOf({ [URL1]: reply(200) }), URL1)).toBe('allowed');
        expect(
            await verdictOf(fetchOf({ [URL1]: reply(200, { 'x-frame-options': 'DENY' }) }), URL1),
        ).toBe('refused');
    });

    it.each([403, 404, 429, 500, 503])(
        'GUIDES-08: a %i is unknown, never refused',
        async status => {
            const r = reply(status, { 'x-frame-options': 'DENY' });
            expect(await verdictOf(fetchOf({ [URL1]: r }), URL1)).toBe('unknown');
        },
    );

    it('GUIDES-08: a request that fails is unknown', async () => {
        expect(await verdictOf(fetchOf({ [URL1]: new Error('timed out') }), URL1)).toBe('unknown');
    });

    it('GUIDES-09: follows a redirect and judges where it ends', async () => {
        const fetchFn = fetchOf({
            [URL1]: reply(302, { location: '/moved' }),
            'https://example.org/moved': reply(200, { 'x-frame-options': 'SAMEORIGIN' }),
        });
        expect(await verdictOf(fetchFn, URL1)).toBe('refused');
    });

    it.each(['http://example.org/plain', 'https://192.168.1.5/inside', 'https://nas.local/inside'])(
        'GUIDES-09: a redirect to %s is unknown, and is not fetched',
        async location => {
            const asked: string[] = [];
            /* answering the private hop with a page that allows framing: following it would give
             * `allowed`, so only the rule that stops the hop gives `unknown` */
            const fetchFn: FetchFn = url => {
                asked.push(url);
                return Promise.resolve(url === URL1 ? reply(301, { location }) : reply(200));
            };
            expect(await verdictOf(fetchFn, URL1)).toBe('unknown');
            expect(asked).toEqual([URL1]);
        },
    );

    it('GUIDES-09: a redirect with no Location, and a loop, are unknown', async () => {
        expect(await verdictOf(fetchOf({ [URL1]: reply(302) }), URL1)).toBe('unknown');
        let calls = 0;
        const loop: FetchFn = () => {
            calls += 1;
            return Promise.resolve(reply(302, { location: URL1 }));
        };
        expect(await verdictOf(loop, URL1)).toBe('unknown');
        expect(calls).toBe(6);
    });

    it('GUIDES-07: a redirect to another origin is kept, for the page to allow it in its frame', async () => {
        const fetchFn = fetchOf({
            'https://ign.com/guides': reply(301, { location: 'https://www.ign.com/guides' }),
            'https://www.ign.com/guides': reply(302, { location: '/guides/en' }),
            'https://www.ign.com/guides/en': reply(200),
        });
        const r = await checkFraming(fetchFn, 'https://ign.com/guides');
        expect(r).toEqual({ verdict: 'allowed', via: ['https://www.ign.com'] });
    });

    it('GUIDES-07: the sixth redirect is not followed, so its origin is not kept', async () => {
        const hops: Record<string, Response> = {};
        for (let i = 0; i < 6; i++)
            hops[i === 0 ? URL1 : `https://h${i}.example.org/`] = reply(302, {
                location: `https://h${i + 1}.example.org/`,
            });
        const r = await checkFraming(fetchOf(hops), URL1);
        expect(r.verdict).toBe('unknown');
        expect(r.via).toEqual([1, 2, 3, 4, 5].map(i => `https://h${i}.example.org`));
    });

    it('GUIDES-07: a redirect that stays on the origin adds nothing', async () => {
        const fetchFn = fetchOf({
            [URL1]: reply(302, { location: '/moved' }),
            'https://example.org/moved': reply(200),
        });
        expect((await checkFraming(fetchFn, URL1)).via).toEqual([]);
    });

    it('GUIDES-08: a CSP with no frame-ancestors does not hide X-Frame-Options DENY', async () => {
        const r = reply(200, {
            'content-security-policy': "default-src 'self'; img-src *",
            'x-frame-options': 'DENY',
        });
        expect(await verdictOf(fetchOf({ [URL1]: r }), URL1)).toBe('refused');
    });
});
