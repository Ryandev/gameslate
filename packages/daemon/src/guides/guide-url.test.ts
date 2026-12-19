import { describe, expect, it } from 'vitest';
import { GUIDE_URL_MAX_CHARS, isGuideOrigin, parseGuideUrl } from './guide-url.js';

describe('parseGuideUrl', () => {
    it.each([
        ['https://www.ign.com/wikis/ocarina-of-time-remake', 'https://www.ign.com'],
        [
            '  https://gamefaqs.gamespot.com/n64/197771-doom-64/faqs/12345  ',
            'https://gamefaqs.gamespot.com',
        ],
        ['https://example.org/a?b=1', 'https://example.org'],
    ])('GUIDES-01: takes %s', (raw, origin) => {
        const r = parseGuideUrl(raw);
        expect(r).toMatchObject({ ok: true, origin });
    });

    it.each([
        ['http://example.org/guide', 'https://'],
        ['javascript:alert(1)', 'https://'],
        ['data:text/html,<b>x</b>', 'https://'],
        ['ftp://example.org/x', 'https://'],
        ['https://user:pw@example.org/x', 'user name'],
        ['https://example.org:8443/x', 'port'],
        ['https://192.168.1.5/x', 'internet'],
        ['https://127.0.0.1/x', 'internet'],
        ['https://[::1]/x', 'internet'],
        ['https://localhost/x', 'internet'],
        ['https://nas.local/x', 'internet'],
        ['https://router/x', 'internet'],
        ['https://[64:ff9b::c0a8:105]/x', 'internet'],
        ['https://guides.example.com;sandbox/x', 'plain web name'],
        ['https://*.com/x', 'plain web name'],
        ['https://x.com,frame-ancestors/x', 'plain web name'],
        ['https://a_b.example.com/x', 'plain web name'],
    ])('GUIDES-01: refuses %s, saying why', (raw, word) => {
        const r = parseGuideUrl(raw);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.problem).toContain(word);
    });

    it('GUIDES-02: keeps the address without its fragment, trimmed', () => {
        expect(parseGuideUrl(' https://example.org/guide#chapter-2 ')).toMatchObject({
            ok: true,
            url: 'https://example.org/guide',
        });
    });

    it('GUIDES-02: refuses an empty address, one that is not an address, and one too long', () => {
        expect(parseGuideUrl('   ').ok).toBe(false);
        expect(parseGuideUrl('not a web address').ok).toBe(false);
        const long = `https://example.org/${'a'.repeat(GUIDE_URL_MAX_CHARS)}`;
        expect(parseGuideUrl(long).ok).toBe(false);
        expect(parseGuideUrl(long.slice(0, GUIDE_URL_MAX_CHARS)).ok).toBe(true);
    });

    it.each([
        ['https://www.ign.com', true],
        ['https://example.org', true],
        ['https://8.8.8.8', true],
        ['http://example.org', false],
        ['https://example.org/path', false],
        ['https://example.org:8443', false],
        ['https://a.com;sandbox', false],
        ['https://*.com', false],
        ['https://localhost', false],
        ['example.org', false],
    ])('GUIDES-06: %s as a frame source: %s', (origin, ok) => {
        expect(isGuideOrigin(origin)).toBe(ok);
    });
});
