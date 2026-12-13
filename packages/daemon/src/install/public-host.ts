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

/* IPv6 forms that carry an IPv4 address the packet ends up at: judged by that address, so
 * NAT64 to a public host (how an IPv6-only network reaches GitHub) still works while one to
 * 192.168.x.x doesn't. The local-use NAT64 prefix (RFC 8215) places the address by a prefix
 * length only the network knows, so it is refused whole. */
const LOCAL_USE_NAT64 = new net.BlockList();
LOCAL_USE_NAT64.addSubnet('64:ff9b:1::', 48, 'ipv6');

/** The eight 16-bit groups of an IPv6 address (`::` expanded, a dotted IPv4 tail split). */
function ipv6Groups(ip: string): number[] {
    const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
    const hex = dotted
        ? ip.slice(0, dotted.index) +
          [Number(dotted[1]) * 256 + Number(dotted[2]), Number(dotted[3]) * 256 + Number(dotted[4])]
              .map(n => n.toString(16))
              .join(':')
        : ip;
    const [head = '', tail] = hex.split('::');
    const parts = (s: string) => (s === '' ? [] : s.split(':').map(g => parseInt(g, 16)));
    const front = parts(head);
    const back = tail === undefined ? [] : parts(tail);
    return [...front, ...new Array<number>(8 - front.length - back.length).fill(0), ...back];
}

const groupsToV4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/* Where each form keeps its IPv4 address: the groups that must match, then the two groups
 * holding the address. */
const EMBEDDINGS: ReadonlyArray<{ prefix: readonly number[]; at: number }> = [
    { prefix: [0x64, 0xff9b, 0, 0, 0, 0], at: 6 } /* NAT64, 64:ff9b::/96 */,
    { prefix: [0x2002], at: 1 } /* 6to4, 2002::/16 */,
    { prefix: [0, 0, 0, 0, 0, 0], at: 6 } /* IPv4-compatible, ::/96 */,
];

/** The IPv4 address a NAT64, 6to4 or IPv4-compatible address carries, or undefined. */
function embeddedV4(ip: string): string | undefined {
    const g = ipv6Groups(ip);
    const form = EMBEDDINGS.find(e => e.prefix.every((v, i) => g[i] === v));
    return form && groupsToV4(g[form.at] ?? 0, g[form.at + 1] ?? 0);
}

/** Whether an IP address is loopback, link-local, private, multicast or reserved (BlockList
 * checks an IPv4-mapped IPv6 address against the IPv4 ranges; NAT64, 6to4 and IPv4-compatible
 * forms are judged by the IPv4 address they carry). */
export function isPrivateAddress(ip: string): boolean {
    const family = net.isIP(ip);
    if (family === 0) throw new Error(`not an IP address: ${ip}`);
    if (family === 4) return privateRanges.check(ip, 'ipv4');
    if (privateRanges.check(ip, 'ipv6') || LOCAL_USE_NAT64.check(ip, 'ipv6')) return true;
    const v4 = embeddedV4(ip);
    return v4 !== undefined && privateRanges.check(v4, 'ipv4');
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
