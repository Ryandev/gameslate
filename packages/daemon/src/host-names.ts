import type { Route } from './routes.js';

/* The web app opened by IP address offers to move to one of these names, so a bookmark or a home
 * screen icon keeps working after the router hands the machine a new address. The web app checks
 * each name in order by fetching /api/ping there: a page on the IP is another origin, so the ping
 * must allow any origin. It reveals nothing but that GameSlate answers at that name. */

/** The names the web app may try, best first: the machine's own (`n64mini.local`, published by
 * avahi or Windows), then the one this daemon publishes itself (`gameslate-n64mini.local`). */
export function hostNamesFor(hostname: string, mdnsFqdn: string): string[] {
    return [`${hostname}.local`, mdnsFqdn];
}

/** /api/hostnames, and /api/ping with its preflight. */
export function hostRoutes(names: readonly string[]): Route[] {
    return [
        {
            /* Chrome's older Private Network Access preflight; harmless where it isn't sent. */
            method: 'OPTIONS',
            path: '/api/ping',
            handle: (_req, res) => {
                res.writeHead(204, {
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Private-Network': 'true',
                });
                res.end();
            },
        },
        {
            method: 'GET',
            path: '/api/hostnames',
            handle: (_req, res) => {
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'no-store',
                });
                res.end(JSON.stringify({ names }));
            },
        },
        {
            method: 'GET',
            path: '/api/ping',
            handle: (_req, res) => {
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'no-store',
                    'Access-Control-Allow-Origin': '*',
                });
                res.end(JSON.stringify({ ok: true }));
            },
        },
    ];
}
