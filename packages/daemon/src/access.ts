import type http from 'node:http';
import { allowedHosts, interfaceAddresses, isAllowedHost } from './host-allowlist.js';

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
