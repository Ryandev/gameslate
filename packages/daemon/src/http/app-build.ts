import fs from 'node:fs';
import path from 'node:path';
import type { Route } from './routes.js';

/* SHELL-67: which web app the PC serves. A page compares this with its own and reloads when they
 * differ. It is the built `index.html`'s own /assets/ file names (content-hashed by the build, so
 * they change exactly when the app does), never GameSlate's version number: a deploy to the PC
 * changes the app and not the number. The page reads the same names from the document it loaded
 * (`buildOfDocument` in the web app's session/appUpdate.ts), so the two spell it the same way. */

const ASSET_NAME = /(?:src|href)="(\/assets\/[^"]+)"/g;

/** The `/assets/` file names an `index.html` names, sorted and joined; empty when it names none. */
export function appBuildOf(indexHtml: string): string {
    const names = new Set([...indexHtml.matchAll(ASSET_NAME)].map(m => m[1] ?? ''));
    return [...names].sort().join(',');
}

/** GET /api/app-build: `{ build }`, or 404 where the web app isn't built (nothing to compare). */
export function appBuildRoutes(webDistDir: string): Route[] {
    return [
        {
            method: 'GET',
            path: '/api/app-build',
            who: 'anyone',
            handle: (_req, res) => {
                const build = appBuildOf(readIndex(webDistDir));
                if (build === '') {
                    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                    res.end('No built web app');
                    return;
                }
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'no-store',
                });
                res.end(JSON.stringify({ build }));
            },
        },
    ];
}

function readIndex(webDistDir: string): string {
    try {
        return fs.readFileSync(path.join(webDistDir, 'index.html'), 'utf8');
    } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
            /* Recovered: no built web app yet (a checkout never built), so there is no build to name */
            return '';
        }
        throw error;
    }
}
