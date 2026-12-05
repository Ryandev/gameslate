import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptsGzip, ifNoneMatchHas, sendFile } from './static-files.js';

describe('acceptsGzip', () => {
    it.each([
        ['gzip, deflate, br', true],
        ['br;q=1.0, gzip;q=0.8', true],
        ['*', true],
        ['gzip;q=0', false],
        ['gzip;q=0.0, br', false],
        ['identity', false],
        [undefined, false],
    ])('%s → %s', (header, expected) => {
        expect(acceptsGzip(header)).toBe(expected);
    });
});

describe('sendFile', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-static-'));
    const mesh = Buffer.alloc(64 * 1024, 7);
    fs.writeFileSync(path.join(dir, 'mesh.bin'), mesh);
    fs.writeFileSync(path.join(dir, 'atlas.png'), mesh);
    fs.writeFileSync(path.join(dir, 'tiny.json'), '{}');
    let server: http.Server;
    let base = '';
    beforeAll(async () => {
        server = http.createServer((req, res) => {
            sendFile(req, res, path.join(dir, (req.url ?? '/').slice(1)), {
                'Cache-Control': 'no-cache',
            });
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => server.close());

    /* raw bytes and headers, without fetch's transparent decoding */
    const get = (file: string, acceptEncoding?: string) =>
        new Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
            const headers = acceptEncoding ? { 'Accept-Encoding': acceptEncoding } : {};
            http.get(`${base}/${file}`, { headers }, res => {
                const chunks: Buffer[] = [];
                res.on('data', (c: Buffer) => chunks.push(c));
                res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
            }).on('error', reject);
        });

    it('gzips a mesh for a device that accepts it, keeping the given headers', async () => {
        const { headers, body } = await get('mesh.bin', 'gzip, br');
        expect(headers['content-encoding']).toBe('gzip');
        expect(headers['vary']).toBe('Accept-Encoding');
        expect(headers['cache-control']).toBe('no-cache');
        expect(body.length).toBeLessThan(mesh.length / 10);
        expect(zlib.gunzipSync(body).equals(mesh)).toBe(true);
    });

    it('sends it plain, with its length, to a device that does not', async () => {
        const { headers, body } = await get('mesh.bin');
        expect(headers['content-encoding']).toBeUndefined();
        expect(headers['content-length']).toBe(String(mesh.length));
        expect(body.equals(mesh)).toBe(true);
    });

    it('never re-compresses images, nor bothers with tiny files', async () => {
        expect((await get('atlas.png', 'gzip')).headers['content-encoding']).toBeUndefined();
        expect((await get('tiny.json', 'gzip')).headers['content-encoding']).toBeUndefined();
    });

    it('answers 404 for a file that vanished, and survives a client hanging up mid-download', async () => {
        const gone = path.join(dir, 'gone.bin');
        const server2 = http.createServer((req, res) => sendFile(req, res, gone, {}));
        await new Promise<void>(r => server2.listen(0, '127.0.0.1', r));
        const port = (server2.address() as AddressInfo).port;
        const status = await new Promise<number>(r =>
            http.get(`http://127.0.0.1:${port}/`, res => {
                res.resume();
                r(res.statusCode ?? 0);
            }),
        );
        expect(status).toBe(404);
        server2.close();
        await new Promise<void>(resolve => {
            const req = http.get(
                `${base}/mesh.bin`,
                { headers: { 'Accept-Encoding': 'gzip' } },
                res => {
                    res.once('data', () => req.destroy());
                },
            );
            req.on('close', () => resolve());
            req.on('error', () => resolve());
        });
        /* the server still answers afterwards */
        expect((await get('mesh.bin')).body.length).toBe(mesh.length);
    });
});

describe('caching helpers (review fixes)', () => {
    it.each([
        ['W/"a-1"', 'W/"a-1"', true],
        ['"x", W/"a-1"', 'W/"a-1"', true],
        ['"a-1"', 'W/"a-1"', true],
        ['*', 'W/"a-1"', true],
        ['W/"b-2"', 'W/"a-1"', false],
        [undefined, 'W/"a-1"', false],
    ])('If-None-Match %j vs %s → %s', (header, etag, expected) => {
        expect(ifNoneMatchHas(header, etag)).toBe(expected);
    });
});
