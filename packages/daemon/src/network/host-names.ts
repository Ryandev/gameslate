import { z } from 'zod';
import type { Route } from '../http/routes.js';

/* The web app opened by IP address offers to move to one of these names, so a bookmark or a home
 * screen icon keeps working after the router hands the machine a new address. The web app checks
 * each name in order by fetching /api/ping there: a page on the IP is another origin, so the ping
 * must allow any origin. It reveals nothing but that GameSlate answers at that name. */

/** This machine's name as the daemon answers to it (`n64mini`), and the mDNS name it publishes
 * (`gameslate-n64mini.local`), from the system's host name. */
export function hostIdentity(systemHostname: string): { hostname: string; mdnsFqdn: string } {
    const hostname = systemHostname.replace(/[^a-zA-Z0-9-]/g, '-').toLowerCase();
    return { hostname, mdnsFqdn: `gameslate-${hostname}.local` };
}

/** The names the web app may try, best first: the machine's own (`n64mini.local`, published by
 * avahi or Windows), then the one this daemon publishes itself (`gameslate-n64mini.local`). */
export function hostNamesFor(hostname: string, mdnsFqdn: string): string[] {
    return [`${hostname}.local`, mdnsFqdn];
}

/** /api/hostnames' answer: what the web app moves to, and what `gameslate open` tells a GameSlate
 * by (running-copy.ts) */
export const HostNamesSchema = z.object({ names: z.array(z.string()) });
export type HostNames = z.infer<typeof HostNamesSchema>;

/** /api/hostnames, and /api/ping with its preflight. */
export function hostRoutes(names: readonly string[]): Route[] {
    return [
        {
            /* Chrome's older Private Network Access preflight; harmless where it isn't sent. */
            method: 'OPTIONS',
            path: '/api/ping',
            who: 'anyone',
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
            who: 'anyone',
            handle: (_req, res) => {
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'no-store',
                });
                const answer: HostNames = { names: [...names] };
                res.end(JSON.stringify(answer));
            },
        },
        {
            method: 'GET',
            path: '/api/ping',
            who: 'anyone',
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
