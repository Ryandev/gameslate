import crypto from 'node:crypto';
import type http from 'node:http';
import type { PackCatalog } from '../pack/pack-views.js';
import type { Route } from './routes.js';
import { ifNoneMatchHas } from './static-files.js';

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' };

/** GET /api/packs/<gameId>: the pack data the web app renders a game from. */
export function packRoutes(packs: PackCatalog): Route[] {
    return [
        {
            method: 'GET',
            path: '/api/packs/',
            prefix: true,
            who: 'anyone',
            handle: (req, res, rest) => {
                const gameId = decodedOrNull(rest);
                if (gameId === null) {
                    res.writeHead(400, JSON_HEADERS);
                    res.end(JSON.stringify({ error: 'malformed percent-encoding in the game id' }));
                } else servePack(packs, req, res, gameId);
            },
        },
    ];
}

/* A URL from any screen on the LAN: a malformed escape (`%E0`) is the sender's mistake, and must
 * not throw out of the request handler (that would end the daemon). */
function decodedOrNull(segment: string): string | null {
    try {
        return decodeURIComponent(segment);
    } catch {
        /* Recovered: a malformed percent-escape in the path is not a pack id, so null */
        return null;
    }
}

/** A game's pack data; 404 for a game no loaded plugin covers. A rebuild changes the labels in
 * it, so devices revalidate every time (a 304 by ETag). */
function servePack(
    packs: PackCatalog,
    req: http.IncomingMessage,
    res: http.ServerResponse,
    gameId: string,
): void {
    const json = JSON_HEADERS;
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
