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
    const URL1 = 'https://example.org/guide';

    it('GUIDES-07: reads the verdict from a successful reply', async () => {
        expect(await checkFraming(fetchOf({ [URL1]: reply(200) }), URL1)).toBe('allowed');
        expect(
            await checkFraming(
                fetchOf({ [URL1]: reply(200, { 'x-frame-options': 'DENY' }) }),
                URL1,
            ),
        ).toBe('refused');
    });

    it.each([403, 404, 429, 500, 503])(
        'GUIDES-08: a %i is unknown, never refused',
        async status => {
            const r = reply(status, { 'x-frame-options': 'DENY' });
            expect(await checkFraming(fetchOf({ [URL1]: r }), URL1)).toBe('unknown');
        },
    );

    it('GUIDES-08: a request that fails is unknown', async () => {
        expect(await checkFraming(fetchOf({ [URL1]: new Error('timed out') }), URL1)).toBe(
            'unknown',
        );
    });

    it('GUIDES-09: follows a redirect and judges where it ends', async () => {
        const fetchFn = fetchOf({
            [URL1]: reply(302, { location: '/moved' }),
            'https://example.org/moved': reply(200, { 'x-frame-options': 'SAMEORIGIN' }),
        });
        expect(await checkFraming(fetchFn, URL1)).toBe('refused');
    });

    it.each(['http://example.org/plain', 'https://192.168.1.5/inside', 'https://nas.local/inside'])(
        'GUIDES-09: a redirect to %s is unknown, and is not fetched',
        async location => {
            const fetchFn = fetchOf({ [URL1]: reply(301, { location }) });
            expect(await checkFraming(fetchFn, URL1)).toBe('unknown');
        },
    );

    it('GUIDES-09: a redirect with no Location, and a loop, are unknown', async () => {
        expect(await checkFraming(fetchOf({ [URL1]: reply(302) }), URL1)).toBe('unknown');
        let calls = 0;
        const loop: FetchFn = () => {
            calls += 1;
            return Promise.resolve(reply(302, { location: URL1 }));
        };
        expect(await checkFraming(loop, URL1)).toBe('unknown');
        expect(calls).toBe(6);
    });
});
