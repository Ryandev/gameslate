import { resolveLayerSvgUrl } from '@mabelguide/sdk';
import debug from 'debug';

const log = debug('mabel:map');

/**
 * Where the page asks for a floor's drawing (MAP-645): `resolveLayerSvgUrl`'s address, when it
 * resolves against the page's own location to the page's own origin. Any other (another host,
 * `//host/…`, `\host`, `data:`, `javascript:`, `file:`) is answered as a drawing the PC doesn't
 * have: a file of the registry that isn't there, so the floor draws nothing and asks nothing of
 * anyone else. The manifest is a plugin's, so its text is not trusted to name a host.
 */
export function floorDrawingUrl(
    registryBaseUrl: string,
    svg: string,
    pageHref: string = pageLocation(),
): string {
    const url = resolveLayerSvgUrl(registryBaseUrl, svg);
    if (sameOrigin(url, pageHref)) return url;
    log('a floor names a drawing outside this page; it is left out');
    return `${registryBaseUrl.replace(/\/+$/, '')}/no-such-floor.svg`;
}

/* Where the page is. Only a test runs with no page: a made-up host then stands for "here", so a
 * path of the page's own still resolves to it and any other host does not. */
const NO_PAGE_HREF = 'http://page.invalid/';
const pageLocation = (): string =>
    typeof window === 'undefined' ? NO_PAGE_HREF : window.location.href;

function sameOrigin(url: string, pageHref: string): boolean {
    try {
        const own = new URL(pageHref).origin;
        /* an opaque origin ("null": data:, file:) is the same as any other, so it is never equal */
        return own !== 'null' && new URL(url, pageHref).origin === own;
    } catch {
        /* Recovered: an address that can't be read is no address of this page's, so it is refused. */
        return false;
    }
}
