import type http from 'node:http';
import { allowedHosts, hostOf, interfaceAddresses, isAllowedHost } from './host-allowlist.js';
import { isLoopbackAddress } from './listeners.js';

/**
 * Who the daemon answers to: fixed for the daemon's life. There is no pairing token: GameSlate is
 * served over plain http, where a token crosses the Wi-Fi in the clear, so any screen on the home
 * network may view and change (decided 2026-12-12, docs/architecture.md "Security").
 */
export interface AccessPolicy {
    hostname: string;
    mdnsFqdn: string;
    /** Host names to answer to besides this machine's own (`GAMESLATE_ALLOWED_HOSTS`). */
    extraHosts: readonly string[];
}

/** Printed under the links (`gameslate status`, the daemon's start): what plain http means. */
export const UNSECURED_NOTICE =
    'The connection is unsecured: anyone on your local network or Wi-Fi can open these links, ' +
    'see what GameSlate shows and change it (pins, plugins, map builds), and a plugin installed ' +
    'from here can read files on the PC.';

/** The refusal for a change sent from another site's page (`fromOwnPage`). */
export const CROSS_ORIGIN = "refused: changes are taken only from GameSlate's own page";

/** Whether the request names this machine (see host-allowlist.ts). */
export function allowsHost(policy: AccessPolicy, req: http.IncomingMessage): boolean {
    const hosts = allowedHosts(
        [policy.hostname, `${policy.hostname}.local`, policy.mdnsFqdn],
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
export function fromOwnPage(req: http.IncomingMessage): boolean {
    const origin = req.headers.origin;
    const hostHeader = req.headers.host;
    if (!origin || !hostHeader) return true;
    try {
        return new URL(origin).host === hostHeader;
    } catch {
        return false;
    }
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
