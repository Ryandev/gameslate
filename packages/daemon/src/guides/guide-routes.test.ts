import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CROSS_ORIGIN } from '../access.js';
import { handleHttp, type HttpContext } from '../http-routes.js';
import type { FetchFn } from '../install/fetch-plugin.js';
import { NO_MISSION_LABELS } from '../mission-labels.js';
import { PackCatalog } from '../pack-views.js';
import { PlayerStore } from '../player-store.js';
import { noPairing } from '../testing/pairing.js';
import { UpdateRoutes } from '../updates/update-routes.js';
import { z } from 'zod';
import { GuideRoutes } from './guide-routes.js';
import { GuideSchema } from './guide-store.js';

/* The guide routes through the whole request handler (GUIDES-10, GUIDES-16). */

let tmp = '';
let configDir = '';
let server: http.Server | null = null;
let port = 0;
let store: PlayerStore;
let asked: string[] = [];
let answer: () => Response = () => new Response('ok', { status: 200 });
let ids = 0;

const fakeFetch: FetchFn = url => {
    asked.push(url);
    return Promise.resolve(answer());
};

type Reply = { status: number; body: string; csp: string };

function request(
    target: string,
    opts: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Reply> {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: '127.0.0.1',
                port,
                agent: false,
                method: opts.method ?? 'GET',
                path: target,
                headers: { host: `127.0.0.1:${port}`, ...opts.headers },
            },
            res => {
                let body = '';
                res.on('data', (c: Buffer) => (body += c.toString('utf8')));
                res.on('end', () =>
                    resolve({
                        status: res.statusCode ?? 0,
                        body,
                        csp: String(res.headers['content-security-policy'] ?? ''),
                    }),
                );
            },
        );
        req.on('error', reject);
        req.end(opts.body);
    });
}

const post = (target: string, body: unknown, headers: Record<string, string> = {}) =>
    request(target, {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: { 'content-type': 'application/json', ...headers },
    });
const bodyOf = (r: Reply): unknown => JSON.parse(r.body);
const guideOf = (r: Reply) => z.object({ guide: GuideSchema }).parse(bodyOf(r)).guide;
const listOf = (r: Reply) =>
    z.object({ guides: z.record(z.string(), z.array(GuideSchema)) }).parse(bodyOf(r)).guides;
const errorOf = (r: Reply) => z.object({ error: z.string() }).parse(bodyOf(r)).error;
const GUIDE = { gameId: 'oot', url: 'https://www.ign.com/wikis/ocarina-of-time', name: 'IGN' };

function mount(checkFetch: FetchFn | null = fakeFetch): void {
    store = new PlayerStore(configDir);
    const routes = new GuideRoutes(store, checkFetch ?? undefined, () => `g${++ids}`);
    const webDistDir = path.join(tmp, 'web');
    const ctx: HttpContext = {
        policy: { hostname: 'testhost', mdnsFqdn: 'gameslate-testhost.local', extraHosts: [] },
        webDistDir,
        localAssetsDir: undefined,
        packs: new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        registry: new Map(),
        pluginControl: null,
        problems: null,
        pairing: noPairing(tmp),
        guides: routes,
        updates: new UpdateRoutes(null),
        uninstall: { routes: () => [] },
        activeGameId: null,
        seq: 0,
        disc: () => null,
        network: { routes: () => [] },
        https: { httpsName: null, authority: null, hostname: 'pc' },
    };
    server = http.createServer((req, res) => handleHttp(ctx, req, res));
}

beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-guide-routes-'));
    fs.mkdirSync(path.join(tmp, 'web'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'web', 'index.html'), '<html></html>');
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function listen(): Promise<void> {
    await new Promise<void>(r => server?.listen(0, '127.0.0.1', r));
    const address = server?.address();
    port = typeof address === 'object' && address ? address.port : 0;
}
const close = () => new Promise<void>(r => (server ? server.close(() => r()) : r()));

beforeEach(async () => {
    configDir = fs.mkdtempSync(path.join(tmp, 'cfg-'));
    asked = [];
    answer = () => new Response('ok', { status: 200 });
    mount();
    await listen();
});
afterEach(async () => {
    await close();
    vi.restoreAllMocks();
});

describe('POST /api/guides', () => {
    it('GUIDES-10: saves a guide, asks its site once, and lists it', async () => {
        const saved = await post('/api/guides', GUIDE);
        expect(saved.status).toBe(200);
        expect(guideOf(saved)).toEqual({
            id: 'g1',
            name: 'IGN',
            url: GUIDE.url,
            frame: 'allowed',
        });
        expect(asked).toEqual([GUIDE.url]);
        expect(listOf(await request('/api/guides')).oot).toHaveLength(1);
    });

    it('GUIDES-10: asks the site at the address it keeps, never the text typed', async () => {
        await post('/api/guides', { ...GUIDE, url: `  ${GUIDE.url}#chapter-2 ` });
        expect(asked).toEqual([GUIDE.url]);
        expect(store.guides.oot?.[0]?.url).toBe(GUIDE.url);
    });

    it('GUIDES-10: keeps what the site said about being framed', async () => {
        answer = () => new Response('', { status: 200, headers: { 'x-frame-options': 'DENY' } });
        expect(guideOf(await post('/api/guides', GUIDE)).frame).toBe('refused');
        answer = () => new Response('', { status: 403 });
        const other = { ...GUIDE, url: 'https://zeldadungeon.net/oot' };
        expect(guideOf(await post('/api/guides', other)).frame).toBe('unknown');
    });

    it('GUIDES-10: a site that cannot be asked is saved as unknown, not refused', async () => {
        answer = () => {
            throw new Error('no route to host');
        };
        expect(guideOf(await post('/api/guides', GUIDE)).frame).toBe('unknown');
    });

    it('GUIDES-10: with no way to ask, a guide is saved as unknown', async () => {
        await close();
        mount(null);
        await listen();
        expect(guideOf(await post('/api/guides', GUIDE)).frame).toBe('unknown');
        expect(asked).toEqual([]);
    });

    it('GUIDES-10: survives a restart', async () => {
        await post('/api/guides', GUIDE);
        expect(new PlayerStore(configDir).guides.oot?.[0]?.url).toBe(GUIDE.url);
    });

    it.each([
        ['an http address', { ...GUIDE, url: 'http://example.org/g' }],
        ['a home-network address', { ...GUIDE, url: 'https://192.168.1.5/g' }],
        ['a script address', { ...GUIDE, url: 'javascript:alert(1)' }],
    ])('GUIDES-10: refuses %s without asking any site', async (_, body) => {
        const r = await post('/api/guides', body);
        expect(r.status).toBe(400);
        expect(errorOf(r)).toEqual(expect.any(String));
        expect(asked).toEqual([]);
        expect(store.guides).toEqual({});
    });

    it('GUIDES-10: refuses the same address twice', async () => {
        await post('/api/guides', GUIDE);
        const again = await post('/api/guides', GUIDE);
        expect(again.status).toBe(400);
        expect(errorOf(again)).toMatch(/already saved/);
        expect(store.guides.oot).toHaveLength(1);
    });

    it.each([
        ['not JSON', 'nope'],
        ['a field it does not take', { ...GUIDE, extra: 1 }],
        ['no game', { url: GUIDE.url }],
    ])('GUIDES-10: refuses a body that is %s', async (_, body) => {
        expect((await post('/api/guides', body)).status).toBe(400);
        expect(store.guides).toEqual({});
    });

    it('GUIDES-10: refuses a body that is too large', async () => {
        const r = await post('/api/guides', { ...GUIDE, name: 'x'.repeat(5000) });
        expect(r.status).toBe(413);
    });
});

describe('POST /api/guides/remove', () => {
    it('GUIDES-10: removes a guide, and says so for one that is not there', async () => {
        const id = guideOf(await post('/api/guides', GUIDE)).id;
        expect((await post('/api/guides/remove', { gameId: 'oot', id: 'nope' })).status).toBe(404);
        const removed = await post('/api/guides/remove', { gameId: 'oot', id });
        expect(removed.status).toBe(200);
        expect(listOf(removed)).toEqual({});
        expect(new PlayerStore(configDir).guides).toEqual({});
    });
});

describe('who may ask', () => {
    const ROUTES: Array<[string, string, unknown]> = [
        ['GET', '/api/guides', undefined],
        ['POST', '/api/guides', GUIDE],
        ['POST', '/api/guides/remove', { gameId: 'oot', id: 'x' }],
    ];

    it.each(ROUTES)(
        "GUIDES-10: %s %s refuses another site's page",
        async (method, target, body) => {
            const r = await request(target, {
                method,
                headers: { origin: 'https://evil.example', 'content-type': 'text/plain' },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });
            expect(r.status).toBe(403);
            expect(r.body).toContain(CROSS_ORIGIN);
            expect(asked).toEqual([]);
            expect(store.guides).toEqual({});
        },
    );

    it.each(ROUTES)(
        'GUIDES-10: %s %s refuses a Host that is not this machine',
        async (method, target) => {
            const r = await request(target, { method, headers: { host: 'evil.example' } });
            expect(r.status).toBe(403);
        },
    );
});

describe('the page it serves', () => {
    it('GUIDES-16: allows a frame from a saved guide, and from nothing else', async () => {
        expect((await request('/')).csp).not.toContain('frame-src');
        const id = guideOf(await post('/api/guides', GUIDE)).id;
        const framed = (await request('/')).csp;
        expect(framed).toContain("frame-src 'self' https://www.ign.com");
        expect(framed).toContain("frame-ancestors 'none'");
        await post('/api/guides/remove', { gameId: 'oot', id });
        expect((await request('/')).csp).not.toContain('frame-src');
    });
});

describe('the saved file', () => {
    const file = () => path.join(configDir, 'guides.json');

    it('GUIDES-10: is owner-only', async () => {
        await post('/api/guides', GUIDE);
        if (process.platform !== 'win32') expect(fs.statSync(file()).mode & 0o077).toBe(0);
    });

    it('GUIDES-10: drops, saying so, a guide that no longer passes the address rules', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const good = { id: 'a', name: 'Good', url: 'https://example.org/a', frame: 'allowed' };
        fs.writeFileSync(
            file(),
            JSON.stringify({
                oot: [
                    good,
                    { id: 'b', name: 'Plain', url: 'http://example.org/b' },
                    { id: 'c', name: 'Home', url: 'https://192.168.1.5/c' },
                    { id: 'd', name: '<b>x</b>', url: 'https://example.org/d' },
                ],
                mm: 'not a list',
            }),
        );
        expect(new PlayerStore(configDir).guides).toEqual({ oot: [good] });
        expect(warn).toHaveBeenCalledTimes(3);
    });

    it('GUIDES-10: a file that is not JSON starts the guides empty, and says so', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        fs.writeFileSync(file(), '{ broken');
        expect(new PlayerStore(configDir).guides).toEqual({});
        expect(warn).toHaveBeenCalled();
    });
});
