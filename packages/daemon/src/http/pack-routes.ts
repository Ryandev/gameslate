import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type http from 'node:http';
import type { PackCatalog } from '../pack/pack-views.js';
import type { Route } from './routes.js';
import { acceptsGzip, ifNoneMatchHas, worthGzip } from './static-files.js';

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' };
/* the gzipped body of each game's latest pack, by the plain body's tag: packed once, not per request */
const zipped = new Map<string, { tag: string; body: Buffer }>();

/** GET /api/packs/<gameId>: the pack data the web app renders a game from. */
export function packRoutes(packs: PackCatalog): Route[] {
    return [
        {
            method: 'GET',
            path: '/api/packs/',
            prefix: true,
            who: 'paired',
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
    /* GAMECODE-16: a game whose pack couldn't be read says so at once; the reason is the log's, not the page's */
    if (!data && packs.unreadableReason(gameId) !== undefined) {
        res.writeHead(503, json);
        res.end(JSON.stringify({ error: `The pack of ${gameId} couldn't be read` }));
        return;
    }
    if (!data) {
        res.writeHead(404, json);
        res.end(JSON.stringify({ error: `No plugin provides ${gameId}` }));
        return;
    }
    const body = JSON.stringify(data);
    const plainTag = crypto.createHash('sha1').update(body).digest('hex');
    /* PACKXFER-01, 02: one rule for gzip as the static files, one tag for each representation */
    const gzip = worthGzip(Buffer.byteLength(body)) && acceptsGzip(req.headers['accept-encoding']);
    const headers = { ...json, Vary: 'Accept-Encoding' };
    const etag = `"${plainTag}${gzip ? '-gzip' : ''}"`;
    if (ifNoneMatchHas(req.headers['if-none-match'], etag)) {
        res.writeHead(304, { ...headers, ETag: etag });
        res.end();
        return;
    }
    if (!gzip) {
        res.writeHead(200, { ...headers, ETag: etag });
        res.end(body);
        return;
    }
    let packed = zipped.get(gameId);
    if (packed?.tag !== plainTag) {
        packed = { tag: plainTag, body: zlib.gzipSync(body) };
        zipped.set(gameId, packed);
    }
    res.writeHead(200, { ...headers, ETag: etag, 'Content-Encoding': 'gzip' });
    res.end(packed.body);
}
