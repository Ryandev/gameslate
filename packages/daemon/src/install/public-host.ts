import net from 'node:net';
import type { FetchFn } from './fetch-plugin.js';

/*
 * A plugin URL may only reach the public internet. Without this a pasted (or redirected-to) URL
 * could make the daemon fetch from the player's router, other LAN devices or itself, and a
 * page's answer would show in the cog's error text.
 */

const PRIVATE_V4 = [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10] /* carrier-grade NAT, Tailscale */,
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['224.0.0.0', 4] /* multicast */,
    ['240.0.0.0', 4],
] as const;
const PRIVATE_V6 = [
    ['::', 128],
    ['::1', 128],
    ['fc00::', 7],
    ['fe80::', 10],
    ['ff00::', 8],
] as const;

const privateRanges = new net.BlockList();
for (const [net4, bits] of PRIVATE_V4) privateRanges.addSubnet(net4, bits, 'ipv4');
for (const [net6, bits] of PRIVATE_V6) privateRanges.addSubnet(net6, bits, 'ipv6');

/** Whether an IP address is loopback, link-local, private, multicast or reserved (BlockList
 * checks an IPv4-mapped IPv6 address against the IPv4 ranges). */
export function isPrivateAddress(ip: string): boolean {
    const family = net.isIP(ip);
    if (family === 0) throw new Error(`not an IP address: ${ip}`);
    return privateRanges.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

/** Why a URL's host isn't on the public internet, or null. Names are judged by their form here;
 * `publicOnlyFetch` checks what they resolve to. */
export function privateHostProblem(urlHostname: string): string | null {
    const host = urlHostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (net.isIP(host) !== 0)
        return isPrivateAddress(host) ? `${host} is a local network address` : null;
    if (host === 'localhost' || host.endsWith('.localhost')) return `${host} is this machine`;
    if (host.endsWith('.local') || !host.includes('.')) return `${host} is a local network name`;
    return null;
}

export type LookupFn = (host: string) => Promise<readonly string[]>;

/** A `FetchFn` that refuses names resolving to a private address and doesn't follow redirects
 * (fetch-plugin.ts follows them itself, checking each hop). The address is checked before the
 * connection, so a name that changes its answer in between could still slip through: a check
 * at connect time needs undici's dispatcher, which Node doesn't expose. */
export function publicOnlyFetch(
    lookup: LookupFn,
    fetchImpl: (url: string, init: RequestInit) => Promise<Response>,
    timeoutMs: number,
): FetchFn {
    return async url => {
        const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
        const addresses = net.isIP(host) !== 0 ? [host] : await lookup(host);
        const local = addresses.find(isPrivateAddress);
        if (local !== undefined) throw new Error(`${host} is on the local network (${local})`);
        return fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    };
}
