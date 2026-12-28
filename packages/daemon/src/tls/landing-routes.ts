import type http from 'node:http';
import { isIP } from 'node:net';
import tls from 'node:tls';
import { hostOf } from '../network/host-allowlist.js';
import { isLoopbackAddress } from '../network/listeners.js';
import type { Route } from '../http/routes.js';
import { CERTIFICATE_PATH, LANDING_CSP, PROBE_PATH, landingPage } from './landing-page.js';
import { guard } from '@gameslate/sdk';
import { PRODUCT_NAME } from '../brand.js';

/*
 * What each way in answers (PAIRING-03, 05, 30, 33). Over TLS and on this computer's own
 * loopback, the whole app. Over plain http from the network, only the landing page, GameSlate's
 * certificate and turning the network switch off: any other path goes to the landing page, and
 * `/ws` is refused.
 */

/** How a request arrived: over TLS, over plain http on this computer's loopback (by its socket,
 * as before https: NETWORK-11), or over plain http from the network. */
export type Way = 'tls' | 'loopback-http' | 'network-http';

export function wayOf(req: Pick<http.IncomingMessage, 'socket'>): Way {
    if (req.socket instanceof tls.TLSSocket) return 'tls';
    return isLoopbackAddress(req.socket.remoteAddress) ? 'loopback-http' : 'network-http';
}

/** What the https pieces give the routes: the one https name and GameSlate's certificate, each
 * null until https first starts. */
export interface HttpsFacts {
    httpsName: string | null;
    authority: { der: Buffer; name: string } | null;
    /** the PC's host name as the daemon answers to it, for the certificate's file name */
    hostname: string;
}

/* 1×1 transparent PNG: the probe needs only to load */
const PROBE_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
);

/** GameSlate's certificate (PAIRING-30) and the probe image (PAIRING-33): on every way in. */
export function certificateRoutes(facts: HttpsFacts): Route[] {
    return [
        {
            method: 'GET',
            path: CERTIFICATE_PATH,
            who: 'anyone',
            handle: (_req, res) => {
                if (facts.authority === null) {
                    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                    res.end(
                        `${PRODUCT_NAME}'s certificate is made once other devices may connect.`,
                    );
                    return;
                }
                res.writeHead(200, {
                    'Content-Type': 'application/x-x509-ca-cert',
                    'Content-Disposition': `attachment; filename="gameslate-${facts.hostname}.crt"`,
                    'Cache-Control': 'no-store',
                });
                res.end(facts.authority.der);
            },
        },
        {
            method: 'GET',
            path: PROBE_PATH,
            who: 'anyone',
            handle: (_req, res) => {
                res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
                res.end(PROBE_PNG);
            },
        },
    ];
}

/** Network http's routes (PAIRING-03): the landing page at `/`, GameSlate's certificate, and
 * `switchOff` (POST /api/network, which takes `{ lan: false }` from any device). */
export function landingRoutes(facts: HttpsFacts, switchOff: readonly Route[]): Route[] {
    return [
        {
            method: 'GET',
            path: '/',
            who: 'anyone',
            handle: (req, res) => serveLanding(facts, req, res),
        },
        ...certificateRoutes(facts).filter(r => r.path === CERTIFICATE_PATH),
        ...switchOff,
    ];
}

function serveLanding(
    facts: HttpsFacts,
    req: http.IncomingMessage,
    res: http.ServerResponse,
): void {
    const secure = secureAddressFor(facts.httpsName, req.headers.host);
    /* the network is let in only once https has started (network-access.ts), and the Host
     * passed the allowlist: neither can be missing here */
    guard(
        facts.authority !== null && secure !== null,
        'the landing page was asked for with no https or no Host',
    );
    res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': LANDING_CSP,
    });
    res.end(landingPage({ authorityName: facts.authority.name, ...secure }));
}

/** Where the landing page continues to: the one https name (PAIRING-05), whatever name it was
 * opened on, since the server certificate holds no other; by address, the same address, with
 * the name's host to try first (PAIRING-36). The port is the one the page was opened on. */
export function secureAddressFor(
    httpsName: string | null,
    hostHeader: string | undefined,
): { host: string; hostname: string; namedHost: string | null } | null {
    const opened = hostOf(hostHeader);
    if (httpsName === null || hostHeader === undefined || opened === null) return null;
    const port = /:(\d+)$/.exec(hostHeader)?.[1];
    const named = port === undefined ? httpsName : `${httpsName}:${port}`;
    if (isIP(opened) !== 0) return { host: hostHeader, hostname: opened, namedHost: named };
    return { host: named, hostname: httpsName, namedHost: null };
}

/** Any other page over network http goes to the landing page; anything but a GET is refused,
 * so a HEAD of `/` isn't sent round to itself. */
export function sendToLanding(req: http.IncomingMessage, res: http.ServerResponse): void {
    if (req.method !== 'GET') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Open this page in a browser to set up this device.');
        return;
    }
    res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' });
    res.end();
}

/** Over TLS on another of the PC's `.local` names, the same path on the one https name
 * (PAIRING-05), so a device's settings live in one place. By address it stays (PAIRING-36).
 * The answer's Location, or null when the request is already where it should be. */
export function oneNameLocation(
    facts: HttpsFacts,
    req: Pick<http.IncomingMessage, 'headers' | 'url'>,
): string | null {
    const host = req.headers.host;
    const hostname = hostOf(host);
    if (
        facts.httpsName === null ||
        host === undefined ||
        hostname === null ||
        !hostname.endsWith('.local') ||
        hostname === facts.httpsName
    ) {
        return null;
    }
    const port = /:(\d+)$/.exec(host)?.[1];
    return `https://${facts.httpsName}${port === undefined ? '' : `:${port}`}${req.url ?? '/'}`;
}
