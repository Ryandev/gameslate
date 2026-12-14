/*
 * What a URL's host says about where it leads, judged by its form alone (no lookups, no Node
 * APIs): the one source for the daemon's install check (packages/daemon/src/install/public-host.ts,
 * which also resolves names) and the credit-URL rule (plugin-credits.ts, #32).
 */

/* Suffixes that name the home network, never a public site: mDNS (.local), what home routers
 * hand out (.lan), RFC 8375 (.home.arpa) and ICANN's private-use name (.internal). */
const LOCAL_SUFFIXES = ['.local', '.lan', '.home.arpa', '.internal'] as const;

/* `localhost.` and `localhost..` reach the same machine as `localhost`: every trailing dot goes */
const withoutTrailingDot = (host: string) => host.toLowerCase().replace(/\.+$/, '');

/** Whether a URL hostname is an IP address rather than a name: IPv6 (bracketed, as `URL` gives
 * it) or IPv4 in any spelling. A host whose last label is a number is read as IPv4 by every
 * browser (the URL standard's "ends in a number"), `0x7f.1` and `2130706433` included. */
export function isIpLiteral(urlHostname: string): boolean {
    const host = withoutTrailingDot(urlHostname);
    if (host.startsWith('[') || host.includes(':')) return true;
    const last = host.slice(host.lastIndexOf('.') + 1);
    return /^(?:\d+|0x[0-9a-f]*)$/.test(last);
}

/** Why a host name (not an IP address) names this machine or the home network, or null. */
export function localNameProblem(urlHostname: string): string | null {
    const host = withoutTrailingDot(urlHostname);
    if (host === 'localhost' || host.endsWith('.localhost')) return `${host} is this machine`;
    /* no public name has an empty label (`a..b`, `.a`); left in, it could hide a suffix */
    if (host.split('.').includes('')) return `${urlHostname} has an empty label`;
    if (!host.includes('.') || LOCAL_SUFFIXES.some(s => host.endsWith(s) || host === s.slice(1)))
        return `${host} is a local network name`;
    return null;
}
