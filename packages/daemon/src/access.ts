import crypto from 'node:crypto';
import type http from 'node:http';
import { allowedHosts, interfaceAddresses, isAllowedHost } from './host-allowlist.js';

/** What the pairing token guards: every screen and request, or only the requests that change
 * the PC (installing plugins, building assets, spending the server's LLM quota). */
export type TokenScope = 'everything' | 'changes';

/** Who may reach the daemon and what they may do: fixed for the daemon's life. */
export interface AccessPolicy {
    /** null when none is configured: then nothing may change the PC. */
    pairingToken: string | null;
    tokenScope: TokenScope;
    hostname: string;
    mdnsFqdn: string;
    /** Host names to answer to besides this machine's own (`GAMESLATE_ALLOWED_HOSTS`). */
    extraHosts: readonly string[];
}

/** Whether the request names this machine (see host-allowlist.ts). */
export function allowsHost(policy: AccessPolicy, req: http.IncomingMessage): boolean {
    const hosts = allowedHosts(
        [policy.hostname, `${policy.hostname}.local`, policy.mdnsFqdn],
        interfaceAddresses(),
        policy.extraHosts,
    );
    return isAllowedHost(req.headers.host, hosts);
}

/** May this request read what the token guards? (Only changes, in the `changes` scope.) */
export function allowsView(policy: AccessPolicy, req: http.IncomingMessage): boolean {
    return policy.tokenScope === 'changes'
        ? sameOrigin(req)
        : sameOrigin(req) && hasToken(policy.pairingToken, req);
}

/** May this request change the PC? Always needs the token: none configured, none allowed. */
export function allowsChange(policy: AccessPolicy, req: http.IncomingMessage): boolean {
    return policy.pairingToken !== null && sameOrigin(req) && hasToken(policy.pairingToken, req);
}

function sameOrigin(req: http.IncomingMessage): boolean {
    const origin = req.headers.origin;
    const hostHeader = req.headers.host;
    if (origin && hostHeader) {
        try {
            if (new URL(origin).host !== hostHeader) return false;
        } catch {
            return false;
        }
    }
    return true;
}

/** True when no token is configured, else whether the request carries it. */
function hasToken(pairingToken: string | null, req: http.IncomingMessage): boolean {
    if (!pairingToken) return true;
    return tokenMatches(pairingToken, String(req.headers['x-gameslate-token'] ?? ''));
}

/** Constant-time comparison with the pairing token; false when none is configured. */
export function tokenMatches(pairingToken: string | null, provided: string | undefined): boolean {
    if (!pairingToken) return false;
    const expected = Buffer.from(pairingToken, 'utf8');
    const actual = Buffer.from(provided ?? '', 'utf8');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
