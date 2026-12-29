/*
 * The app opened by GameSlate's entry in Steam (docs/specs/steam-entry.md, STEAMENTRY-02): a browser
 * with no bars, worked by a controller. A second window there covers the app and nothing on the pad
 * closes it, so a link that leaves the app isn't followed: the page says where it leads instead.
 */

/** What the entry adds to the app's address (deploy/gs-steam-entry). */
const STEAM_PARAM = 'steam';

export const isSteamEntry = (loc: Pick<Location, 'search'>): boolean =>
    new URLSearchParams(loc.search).has(STEAM_PARAM);

/** Where a link leads as a person would type it elsewhere: no scheme, no query, no fragment. */
function typedAddress(url: URL): string {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return url.pathname;
    return `${url.host}${url.pathname}`.replace(/\/$/, '');
}

/** What to say in place of following `link`, or null when it stays in the app. */
export function leavingWords(link: HTMLAnchorElement, loc: Location): string | null {
    /* a file made on this page is saved, not opened */
    if (link.protocol === 'blob:' || link.protocol === 'data:') return null;
    const url = new URL(link.href, loc.href);
    const ownWindow = link.target === '' || link.target === '_self';
    const samePage = url.origin === loc.origin && url.pathname === loc.pathname;
    if (ownWindow && samePage) return null;
    /* the PC's own address opens nothing from another device, and nobody types a query (a problem
     * report is all in its query) */
    if (url.origin === loc.origin || url.search !== '')
        return 'Open this in GameSlate on your phone or computer.';
    return `Open this on your phone or computer: ${typedAddress(url)}`;
}
