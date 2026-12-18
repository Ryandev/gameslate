import type http from 'node:http';
import tls from 'node:tls';
import { allowedHosts, hostOf, interfaceAddresses, isAllowedHost } from './host-allowlist.js';
import { hostIdentity } from './host-names.js';
import { isLoopbackAddress } from './listeners.js';

/**
 * Who the daemon answers to. There is no pairing yet: any screen on the home network may view
 * and change, over https on the network and plain http on loopback (docs/specs/pairing.md, #17;
 * the http-only decision of 2026-12-12 in docs/architecture.md is replaced on the network).
 */
export interface AccessPolicy {
    hostname: string;
    mdnsFqdn: string;
    /** Host names to answer to besides this machine's own (`GAMESLATE_ALLOWED_HOSTS`). */
    extraHosts: readonly string[];
    /** The https name avahi publishes, when it isn't `<hostname>.local` (`chimeraos-2.local`
     * after another PC took the name: tls/https-name.ts), or null before https starts. */
    httpsName?: () => string | null;
}

/** Printed under the links (`gameslate status`, the daemon's start): what plain http means. */
export const UNSECURED_NOTICE =
    'The connection is unsecured: anyone on your local network or Wi-Fi can open these links, ' +
    'see what GameSlate shows and change it (pins, plugins, map builds), and a plugin installed ' +
    'from here can read files on the PC.';

/** The refusal for a change sent from another site's page (`fromOwnPage`). */
export const CROSS_ORIGIN = "refused: changes are taken only from GameSlate's own page";

/** The daemon's policy: this machine's names from its host name, the player's extra hosts, and
 * the https name as it is now. */
export function accessPolicy(
    systemHostname: string,
    extraHosts: readonly string[] | undefined,
    httpsName: () => string | null,
): AccessPolicy {
    return { ...hostIdentity(systemHostname), extraHosts: extraHosts ?? [], httpsName };
}

const publishedName = (policy: AccessPolicy): string[] => {
    const name = policy.httpsName?.() ?? null;
    return name === null ? [] : [name];
};

/** Whether the request names this machine (see host-allowlist.ts). */
export function allowsHost(policy: AccessPolicy, req: http.IncomingMessage): boolean {
    const hosts = allowedHosts(
        [policy.hostname, `${policy.hostname}.local`, policy.mdnsFqdn, ...publishedName(policy)],
        interfaceAddresses(),
        policy.extraHosts,
    );
    return isAllowedHost(req.headers.host, hosts);
}

/**
 * Whether a request comes from GameSlate's own page, or from no page at all (a tool, curl). This
 * stays without the token: it guards against websites open in the player's own browser, which can
 * reach the PC whatever the transport. A browser always sends the page's Origin on a cross-site
 * POST or WebSocket, so a site posting to the PC (or upgrading to /ws) is refused here; a site
 * that rebinds its own name to the PC's address is refused by `allowsHost`.
 */
export function fromOwnPage(req: Pick<http.IncomingMessage, 'headers' | 'socket'>): boolean {
    const origin = req.headers.origin;
    const hostHeader = req.headers.host;
    if (!origin || !hostHeader) return true;
    let page: URL;
    try {
        page = new URL(origin);
    } catch {
        return false;
    }
    /* Over TLS, only the https page itself (PAIRING-25): the http landing page on the same host
     * and port is another origin, and the browser sends it the same cookies. */
    if (req.socket instanceof tls.TLSSocket && page.protocol !== 'https:') return false;
    return page.host === hostHeader;
}

/* Headers a proxy adds to what it forwards. A proxy on the PC itself (`tailscale serve`)
 * connects from loopback, so its socket alone would make every device behind it "the PC".
 * `via` is the one HTTP requires of a proxy (Caddy, Apache send it); `cf-connecting-ip` is
 * cloudflared's. A forwarder that adds none (raw TCP, a bare nginx `proxy_pass`) can't be told
 * from the PC: NETWORK-03 says so. */
const PROXY_HEADERS = ['x-forwarded-for', 'forwarded', 'x-real-ip', 'via', 'cf-connecting-ip'];
const PROXY_HEADER_PREFIXES = ['x-forwarded-', 'tailscale-'];

/** What `isThisComputer` reads of a request: its socket's remote address and its headers. */
export type AskingRequest = {
    socket: { remoteAddress?: string | undefined };
    headers: http.IncomingHttpHeaders;
};

function carriesProxyHeader(req: AskingRequest): boolean {
    return Object.keys(req.headers).some(
        name => PROXY_HEADERS.includes(name) || PROXY_HEADER_PREFIXES.some(p => name.startsWith(p)),
    );
}

/** Whether the Host header is a loopback name: `localhost`, `127.x.x.x` or `[::1]`, any port. */
function namesLoopback(header: string | undefined): boolean {
    const host = hostOf(header);
    return host !== null && (host === 'localhost' || isLoopbackAddress(host));
}

/**
 * Whether a request comes from GameSlate on the PC itself (NETWORK-03, #46): its socket is
 * loopback, its Host is a loopback name, and it carries no proxy header. The socket alone isn't
 * enough: a proxy on the PC forwards other devices' requests from loopback, under their Host and
 * with its own headers. Headers alone prove nothing either: the socket is the only thing a
 * device on the network can't set.
 */
export function isThisComputer(req: AskingRequest): boolean {
    return (
        isLoopbackAddress(req.socket.remoteAddress) &&
        namesLoopback(req.headers.host) &&
        !carriesProxyHeader(req)
    );
}
