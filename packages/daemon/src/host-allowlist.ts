import os from 'node:os';

/* DNS rebinding: a web page on evil.example can point its own name at this machine and then
 * read and drive the daemon as a same-origin page. Its requests still carry `Host: evil.example`,
 * so the daemon answers only to the names and addresses that are its own. */

/** The host part of a Host header (lower case, port and IPv6 brackets dropped), or null. */
export function hostOf(header: string | undefined): string | null {
    if (!header) return null;
    const h = header.trim().toLowerCase();
    if (h.startsWith('[')) {
        const end = h.indexOf(']');
        return end > 1 ? h.slice(1, end) : null;
    }
    const host = h.replace(/:\d*$/, '');
    return host.length > 0 ? host : null;
}

/** Every address on this machine's interfaces (loopback, LAN, VPN). */
export function interfaceAddresses(
    nets: Record<string, ReadonlyArray<{ address: string }> | undefined> = os.networkInterfaces(),
): string[] {
    return Object.values(nets).flatMap(addrs =>
        (addrs ?? []).map(a => a.address.toLowerCase().replace(/%.*$/, '')),
    );
}

/** The names this daemon answers to: loopback, the machine's own names, its mDNS name, its
 * addresses and any the player added (`GAMESLATE_ALLOWED_HOSTS`, e.g. a router's `pc.lan`). */
export function allowedHosts(
    machineNames: readonly string[],
    addresses: readonly string[],
    extra: readonly string[],
): Set<string> {
    return new Set(
        ['localhost', '127.0.0.1', '::1', ...machineNames, ...addresses, ...extra].map(h =>
            h.trim().toLowerCase(),
        ),
    );
}

/** Whether a request's Host header names this machine. */
export function isAllowedHost(header: string | undefined, allowed: ReadonlySet<string>): boolean {
    const host = hostOf(header);
    return host !== null && allowed.has(host);
}

/** `GAMESLATE_ALLOWED_HOSTS` as a list (comma separated; empty when unset). */
export function extraAllowedHosts(raw: string | undefined): string[] {
    return (raw ?? '')
        .split(',')
        .map(h => h.trim().toLowerCase())
        .filter(h => h.length > 0);
}
