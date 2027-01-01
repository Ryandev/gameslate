import { z } from 'zod';
import type { Route } from '../http/routes.js';

/* The web app opened by IP address offers to move to the PC's one https name, so a bookmark or a home
 * screen icon keeps working after the router hands the machine a new address. It tries that name
 * first by fetching /api/ping there: a page on the IP is another origin, so the ping must allow any
 * origin. It reveals nothing but that Mabel answers at that name. */

/** This machine's name as the daemon answers to it (`n64mini`), and the mDNS name it publishes
 * (`mabel-n64mini.local`), from the system's host name. */
export function hostIdentity(systemHostname: string): { hostname: string; mdnsFqdn: string } {
    const hostname = systemHostname.replace(/[^a-zA-Z0-9-]/g, '-').toLowerCase();
    return { hostname, mdnsFqdn: `mabel-${hostname}.local` };
}

/** The names `mabel open` knows this computer's Mabel by: the machine's own (`n64mini.local`), then the
 * one this daemon publishes itself (`mabel-n64mini.local`). Made from the host name alone, so the
 * first can be another PC's on this network: never one to send a device to. */
export function hostNamesFor(hostname: string, mdnsFqdn: string): string[] {
    return [`${hostname}.local`, mdnsFqdn];
}

/** What `mabel open` reads of /api/hostnames, and tells a Mabel by (running-copy.ts). The web app reads
 * `httpsName` alone; `mabel open` asks nothing of it, for a Mabel of an older version sends none. */
export const HostNamesSchema = z.object({ names: z.array(z.string()) });
type HostNames = z.infer<typeof HostNamesSchema> & {
    /** the one name this PC serves https at (https-name.ts), as avahi really publishes it; null until
     * https first starts */
    httpsName: string | null;
};

/** /api/hostnames, and /api/ping with its preflight. */
export function hostRoutes(names: readonly string[], httpsName: string | null): Route[] {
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
                const answer: HostNames = { names: [...names], httpsName };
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
