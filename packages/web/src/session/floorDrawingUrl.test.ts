import { describe, expect, it } from 'vitest';
import { floorDrawingUrl } from './floorDrawingUrl.js';

const PAGE = 'http://192.168.1.250:7777/';
const NOWHERE = '/registry/no-such-floor.svg';

describe('MAP-645: the page asks for a floor drawing from its own address only', () => {
    it.each([
        ['a registry file', 'games/g/maps/a.svg', '/registry/games/g/maps/a.svg'],
        ['a local file', '/local-assets/g/maps/a.svg', '/local-assets/g/maps/a.svg'],
        ['its own address in full', `${PAGE}registry/a.svg`, `${PAGE}registry/a.svg`],
    ])('keeps %s', (_what, svg, url) => {
        expect(floorDrawingUrl('/registry', svg, PAGE)).toBe(url);
    });

    it.each([
        ['two slashes', '//host/x.svg'],
        ['a slash and a backslash', '/\\host/x.svg'],
        ['another host', 'https://host/x.svg'],
        ['another port', 'http://192.168.1.250:9999/x.svg'],
        ['http:', 'http://host/x.svg'],
        ['data:', 'data:image/svg+xml,<svg/>'],
        ['javascript:', 'javascript:alert(1)'],
        ['file:', 'file:///etc/hosts'],
    ])('leaves out %s, as a floor the PC does not have', (_what, svg) => {
        expect(floorDrawingUrl('/registry', svg, PAGE)).toBe(NOWHERE);
    });

    it('keeps two backslashes under the registry, where they stay on its own host', () => {
        const url = floorDrawingUrl('/registry', '\\\\host\\x.svg', PAGE);
        expect(new URL(url, PAGE).origin).toBe(new URL(PAGE).origin);
    });

    it('leaves out a data: drawing when the page itself has no origin', () => {
        expect(floorDrawingUrl('/registry', 'data:image/svg+xml,<svg/>', 'file:///a/b.html')).toBe(
            NOWHERE,
        );
    });
});
