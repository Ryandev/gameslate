import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, STRICT_CSP } from '../http/file-routes.js';

const directives = (csp: string) => csp.split('; ');

describe('contentSecurityPolicy', () => {
    it('GUIDES-06: with no guides saved it is the policy it was, with no frame-src', () => {
        expect(contentSecurityPolicy([])).toBe(STRICT_CSP);
        expect(STRICT_CSP).not.toContain('frame-src');
        expect(directives(STRICT_CSP)).toContain("frame-ancestors 'none'");
        expect(directives(STRICT_CSP)).toContain("default-src 'self'");
    });

    it('GUIDES-06: frame-src is self and exactly the saved https origins', () => {
        const csp = contentSecurityPolicy(['https://www.ign.com', 'https://zeldadungeon.net']);
        expect(directives(csp)).toContain(
            "frame-src 'self' https://www.ign.com https://zeldadungeon.net",
        );
        expect(directives(csp)).toContain("frame-ancestors 'none'");
        expect(csp).not.toMatch(/frame-src[^;]*\*/);
    });

    it.each([
        ["https://a.example; script-src 'unsafe-inline'"],
        ['https://a.example/path'],
        ['http://a.example'],
        ['*'],
        ['https:'],
        ['not a url'],
        ['https://a.example https://b.example'],
        ['https://a.example;sandbox'],
        ['https://*.com'],
        ['https://x.com,frame-ancestors'],
        ['https://a.example:8443'],
    ])('GUIDES-06: a saved value %j cannot add a source or a directive', bad => {
        const csp = contentSecurityPolicy([bad, 'https://ok.example']);
        expect(csp).toBe(contentSecurityPolicy(['https://ok.example']));
        expect(directives(csp).filter(d => d.startsWith('script-src'))).toEqual([
            "script-src 'self'",
        ]);
    });
});

describe('the images the page may load', () => {
    it('GUIDES-12: img-src gains no site, whatever guides are saved', () => {
        const img = (csp: string) => directives(csp).find(d => d.startsWith('img-src'));
        expect(img(contentSecurityPolicy(['https://www.ign.com']))).toBe(
            "img-src 'self' data: blob:",
        );
        expect(img(STRICT_CSP)).toBe("img-src 'self' data: blob:");
    });
});
