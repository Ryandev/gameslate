import crypto from 'node:crypto';
import type http from 'node:http';
import type { PackCatalog } from './pack-views.js';
import type { Route } from './routes.js';
import { ifNoneMatchHas } from './static-files.js';

/** GET /api/packs/<gameId>: the pack data the web app renders a game from. */
export function packRoutes(packs: PackCatalog): Route[] {
    return [
        {
            method: 'GET',
            path: '/api/packs/',
            prefix: true,
            handle: (req, res, rest) => servePack(packs, req, res, decodeURIComponent(rest)),
        },
    ];
}

/** A game's pack data; 404 for a game no loaded plugin covers. A rebuild changes the labels in
 * it, so devices revalidate every time (a 304 by ETag). */
function servePack(
    packs: PackCatalog,
    req: http.IncomingMessage,
    res: http.ServerResponse,
    gameId: string,
): void {
    const json = { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' };
    const data = packs.findData(gameId);
    if (!data) {
        res.writeHead(404, json);
        res.end(JSON.stringify({ error: `No plugin provides ${gameId}` }));
        return;
    }
    const body = JSON.stringify(data);
    const etag = `"${crypto.createHash('sha1').update(body).digest('hex')}"`;
    if (ifNoneMatchHas(req.headers['if-none-match'], etag)) {
        res.writeHead(304, { ...json, ETag: etag });
        res.end();
        return;
    }
    res.writeHead(200, { ...json, ETag: etag });
    res.end(body);
}
