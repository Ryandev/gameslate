import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { acceptsGzip, fileInside, ifNoneMatchHas, sendFile, statOrNull } from './static-files.js';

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

describe('sendFile, when the file changes or fails under it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-static-'));
    const file = path.join(dir, 'atlas.png');
    fs.writeFileSync(file, 'the whole picture');
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

    async function fetched(asked: string) {
        const server = http.createServer((req, res) => sendFile(req, res, asked, {}));
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        try {
            const { port } = server.address() as AddressInfo;
            const answer = await fetch(`http://127.0.0.1:${port}/`);
            return {
                status: answer.status,
                length: answer.headers.get('content-length'),
                body: await answer.text(),
            };
        } finally {
            server.close();
        }
    }

    it('ASSETS-69: its length is that of the bytes read, not of an earlier look at the file', async () => {
        const earlier = Object.assign(fs.statSync(file), { size: 3 });
        const stat = vi.spyOn(fs, 'statSync').mockReturnValue(earlier);
        try {
            expect(await fetched(file)).toEqual({
                status: 200,
                length: '17',
                body: 'the whole picture',
            });
        } finally {
            stat.mockRestore();
        }
    });

    it('ASSETS-69: a read that fails for another reason is logged and answered 500, naming no file', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            /* a folder can't be read as a file (EISDIR) */
            const answer = await fetched(dir);
            expect(answer.status).toBe(500);
            expect(answer.body).toBe('Internal Server Error');
            expect(log).toHaveBeenCalledOnce();
        } finally {
            log.mockRestore();
        }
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

describe('fileInside (security audit L6)', () => {
    const top = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inside-'));
    const root = path.join(top, 'root');
    const at = (rel: string) => path.join(root, rel);
    fs.mkdirSync(at('folder'), { recursive: true });
    fs.writeFileSync(at('data.bin'), 'x');
    fs.writeFileSync(path.join(top, 'config.json'), '{"token":"secret"}');
    fs.symlinkSync(at('data.bin'), at('alias.svg'));
    fs.symlinkSync(path.join(top, 'config.json'), at('leak.json'));
    fs.symlinkSync(at('loop'), at('loop'));
    afterAll(() => fs.rmSync(top, { recursive: true, force: true }));

    it.each([
        ['a file inside', 'data.bin', at('data.bin')],
        ['a link to a file inside, by the name asked for', 'alias.svg', at('alias.svg')],
        ['a link out of the root', 'leak.json', null],
        ['a folder', 'folder', null],
        ['a missing file', 'none.json', null],
        ['a link loop', 'loop', null],
        ['a path through a file (ENOTDIR)', 'data.bin/x', null],
        ['a NUL in the name', 'a\0b', null],
    ])('%s', (_, rel, expected) => {
        expect(fileInside(root, at(rel))).toBe(expected);
    });

    /* root reads every folder, so there is no EACCES to see */
    it.skipIf(process.getuid?.() === 0)('throws for an unreadable folder: not a 404', () => {
        const locked = at('locked');
        fs.mkdirSync(locked);
        fs.writeFileSync(path.join(locked, 'x'), 'x');
        fs.chmodSync(locked, 0o000);
        try {
            expect(() => fileInside(root, path.join(locked, 'x'))).toThrow(/EACCES/);
        } finally {
            fs.chmodSync(locked, 0o755);
        }
    });
});

describe('statOrNull', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-stat-'));
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('stats a file that is there, and says null for one that is not', () => {
        fs.writeFileSync(path.join(dir, 'a'), 'a');
        expect(statOrNull(path.join(dir, 'a'))?.size).toBe(1);
        expect(statOrNull(path.join(dir, 'missing'))).toBeNull();
        expect(statOrNull(path.join(dir, 'a', 'below-a-file'))).toBeNull();
    });

    /* root reads every folder, so there is no EACCES to see */
    it.skipIf(process.getuid?.() === 0)('throws for an unreadable folder: not "absent"', () => {
        const locked = path.join(dir, 'locked');
        fs.mkdirSync(locked);
        fs.writeFileSync(path.join(locked, 'x'), 'x');
        fs.chmodSync(locked, 0o000);
        try {
            expect(() => statOrNull(path.join(locked, 'x'))).toThrow(/EACCES/);
        } finally {
            fs.chmodSync(locked, 0o755);
        }
    });
});
