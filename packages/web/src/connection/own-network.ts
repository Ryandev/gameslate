/*
 * Whether an address is on the player's own machine or home network (SETTINGS-34): only there
 * does Ollama / LM Studio run without a charge, so only there is it exempt from a usage limit. A
 * "local" entry pointed anywhere else may be a paid proxy, and needs a limit like any other.
 */

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/* loopback 127/8, RFC 1918 (10/8, 172.16/12, 192.168/16), link-local 169.254/16 */
function isPrivateIpv4(host: string): boolean {
    const m = IPV4.exec(host);
    if (!m) return false;
    const [a, b] = [Number(m[1]), Number(m[2])];
    return (
        a === 127 ||
        a === 10 ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 169 && b === 254)
    );
}

/* loopback ::1 and link-local fe80::/10 */
function isPrivateIpv6(host: string): boolean {
    return host === '::1' || /^fe[89ab][0-9a-f]?:/.test(host);
}

/** Whether `hostname` (as `URL.hostname` gives it) is this machine, the home network, or the
 * gaming PC's page host. */
export function isOwnNetworkHost(hostname: string, pageHost: string): boolean {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return false;
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
    if (pageHost && host === pageHost.toLowerCase()) return true;
    return isPrivateIpv4(host) || isPrivateIpv6(host);
}

/** The same for a whole address; false for one that isn't a URL. */
export function isOwnNetworkAddress(address: string, pageHost: string): boolean {
    try {
        return isOwnNetworkHost(new URL(address.trim()).hostname, pageHost);
    } catch {
        /* Recovered: not a URL (yet): not shown to be on the home network */
        return false;
    }
}
