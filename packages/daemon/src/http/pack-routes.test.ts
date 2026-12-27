import http from 'node:http';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PackCatalog } from '../pack/pack-views.js';
import { packRoutes } from './pack-routes.js';

/* PACKXFER-01, 02: the pack data is gzipped like the static files, one ETag per representation. */

let server: http.Server;
let port = 0;
let data: unknown = {};
/* a second game, whose pack is its own */
let other: unknown = {};
beforeEach(async () => {
    data = { items: Array.from({ length: 400 }, (_, i) => ({ id: `item-${i}`, name: 'Sword' })) };
    other = {
        items: Array.from({ length: 300 }, (_, i) => ({ id: `other-${i}`, name: 'Shield' })),
    };
    const catalog = { findData: (id: string) => (id === 'h' ? other : data) };
    const [route] = packRoutes(catalog as unknown as PackCatalog);
    server = http.createServer((req, res) =>
        route?.handle(req, res, (req.url ?? '').split('/').pop() ?? ''),
    );
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    port = (server.address() as { port: number }).port;
});
afterEach(() => new Promise<void>(r => server.close(() => r())));

interface Answer {
    status: number;
    headers: http.IncomingHttpHeaders;
    raw: Buffer;
}
const get = (headers: Record<string, string> = {}, game = 'g') =>
    new Promise<Answer>((resolve, reject) => {
        http.get({ port, host: '127.0.0.1', path: `/api/packs/${game}`, headers }, res => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () =>
                resolve({
                    status: res.statusCode ?? 0,
                    headers: res.headers,
                    raw: Buffer.concat(chunks),
                }),
            );
        }).on('error', reject);
    });

describe('PACKXFER-01: gzipped for a client that takes it', () => {
    it('PACKXFER-01: gzip is sent when accepted, and unzips to the plain body', async () => {
        const plain = await get();
        const zipped = await get({ 'Accept-Encoding': 'gzip, br' });
        expect(zipped.headers['content-encoding']).toBe('gzip');
        expect(zipped.raw.length).toBeLessThan(plain.raw.length / 4);
        expect(zlib.gunzipSync(zipped.raw).toString()).toBe(plain.raw.toString());
    });

    it.each([[undefined], ['identity'], ['gzip;q=0'], ['br']])(
        'PACKXFER-01: a client sending Accept-Encoding %s gets the plain body',
        async accept => {
            const answer = await get(accept === undefined ? {} : { 'Accept-Encoding': accept });
            expect(answer.headers['content-encoding']).toBeUndefined();
            expect(JSON.parse(answer.raw.toString())).toEqual(data);
        },
    );

    it('PACKXFER-01: a body under the size static files compress from is sent plain', async () => {
        data = { a: 1 };
        const answer = await get({ 'Accept-Encoding': 'gzip' });
        expect(answer.headers['content-encoding']).toBeUndefined();
        expect(answer.headers['vary']).toBe('Accept-Encoding');
    });
});

describe('PACKXFER-02: one ETag per representation', () => {
    it('PACKXFER-02: the two representations have different tags, and both say Vary', async () => {
        const plain = await get();
        const zipped = await get({ 'Accept-Encoding': 'gzip' });
        expect(plain.headers.etag).toBeDefined();
        expect(zipped.headers.etag).toBeDefined();
        expect(zipped.headers.etag).not.toBe(plain.headers.etag);
        expect(plain.headers['vary']).toBe('Accept-Encoding');
        expect(zipped.headers['vary']).toBe('Accept-Encoding');
        expect(zipped.headers['cache-control']).toBe('no-cache');
    });

    it('PACKXFER-02: a matching tag is a 304 with no body, for the representation asked for', async () => {
        const zipped = await get({ 'Accept-Encoding': 'gzip' });
        const again = await get({
            'Accept-Encoding': 'gzip',
            'If-None-Match': String(zipped.headers.etag),
        });
        expect(again.status).toBe(304);
        expect(again.raw.length).toBe(0);
        expect(again.headers['vary']).toBe('Accept-Encoding');
        expect(again.headers.etag).toBe(zipped.headers.etag);
    });

    it('PACKXFER-02: the other representation’s tag is no match, and a changed pack has a new tag', async () => {
        const plain = await get();
        const zipped = await get({ 'Accept-Encoding': 'gzip' });
        const crossed = await get({
            'Accept-Encoding': 'gzip',
            'If-None-Match': String(plain.headers.etag),
        });
        expect(crossed.status).toBe(200);
        data = { items: [{ id: 'x' }], more: 'y'.repeat(2000) };
        const changed = await get({
            'Accept-Encoding': 'gzip',
            'If-None-Match': String(zipped.headers.etag),
        });
        expect(changed.status).toBe(200);
        expect(changed.headers.etag).not.toBe(zipped.headers.etag);
        /* the body is the new pack, not the packed one of before */
        expect(JSON.parse(zlib.gunzipSync(changed.raw).toString())).toEqual(data);
        const again = await get({ 'Accept-Encoding': 'gzip' });
        expect(again.raw.equals(changed.raw)).toBe(true);
    });

    it('PACKXFER-02: two games’ packed bodies are never mixed up', async () => {
        const gzip = { 'Accept-Encoding': 'gzip' };
        const g = await get(gzip, 'g');
        const h = await get(gzip, 'h');
        expect(JSON.parse(zlib.gunzipSync(h.raw).toString())).toEqual(other);
        expect(JSON.parse(zlib.gunzipSync(g.raw).toString())).toEqual(data);
        expect(h.headers.etag).not.toBe(g.headers.etag);
        /* asked again in the other order: each still gets its own */
        const g2 = await get(gzip, 'g');
        expect(g2.raw.equals(g.raw)).toBe(true);
    });
});
