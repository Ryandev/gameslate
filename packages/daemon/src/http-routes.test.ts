import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccessPolicy } from './access.js';
import { handleHttp, handleUpgrade, type HttpContext } from './http-routes.js';
import { NOT_PAIRED } from './install/install-routes.js';
import { LlmProxy } from './llm-proxy.js';
import { NO_MISSION_LABELS } from './mission-labels.js';
import { PackCatalog } from './pack-views.js';
import { PluginControl } from './plugin-control.js';
import { PluginSettings } from './plugin-settings.js';

/* What each route answers, method and headers included, through the whole request handler: the
 * host check, the route table and the web app behind it. */

const TOKEN = 'abc123abc123';

interface Reply {
    status: number;
    headers: http.IncomingHttpHeaders;
    body: string;
}

let tmp = '';
let server: http.Server | null = null;
let port = 0;
let ctx: HttpContext;

function request(
    target: string,
    opts: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Reply> {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: '127.0.0.1',
                port,
                /* a fresh socket each: one the server closed after an unread body isn't reused */
                agent: false,
                method: opts.method ?? 'GET',
                path: target,
                headers: { host: `127.0.0.1:${port}`, ...opts.headers },
            },
            res => {
                let body = '';
                res.on('data', (c: Buffer) => (body += c.toString('utf8')));
                res.on('end', () =>
                    resolve({ status: res.statusCode ?? 0, headers: res.headers, body }),
                );
            },
        );
        req.on('error', reject);
        req.end(opts.body);
    });
}

function write(rel: string, text: string): void {
    const file = path.join(tmp, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
}

function pluginControl(): PluginControl {
    return new PluginControl({
        loaded: {
            plugins: [],
            packs: [],
            sources: [],
            assets: new Map(),
            registry: new Map(),
            registryManifests: new Map(),
            hidden: [],
            refused: [],
            sandboxes: new Map(),
        },
        settings: new PluginSettings(tmp),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(tmp, 'local'),
        downloads: { fileFor: () => Promise.reject(new Error('no downloads here')) },
        onLiveSources: () => {},
        onAssetsUpdated: () => {},
        log: () => {},
        startAssetJob: () => ({ done: new Promise(() => {}), cancel: () => {} }),
    });
}

const policy = (tokenScope: AccessPolicy['tokenScope']): AccessPolicy => ({
    pairingToken: TOKEN,
    tokenScope,
    hostname: 'testhost',
    mdnsFqdn: 'gameslate-testhost.local',
    extraHosts: [],
});

beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-routes-'));
    write('web/index.html', '<!doctype html><p>app</p>');
    write('web/other.html', '<!doctype html><p>other</p>');
    write('web/assets/app.js', 'console.log(1)');
    write('secret.txt', 'outside every served root');
    write('local/g/icons/a.svg', '<svg/>');
    write('plugin/registry/games/g/manifest.json', '{"id":"g"}');
    ctx = {
        policy: policy('changes'),
        webDistDir: path.join(tmp, 'web'),
        localAssetsDir: path.join(tmp, 'local'),
        llm: new LlmProxy(path.join(tmp, 'llm.json')),
        packs: new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        registry: new Map([['g', path.join(tmp, 'plugin/registry')]]),
        pluginControl: pluginControl(),
        activeGameId: 'g',
        seq: 7,
    };
    server = http.createServer((req, res) => handleHttp(ctx, req, res));
    await new Promise<void>(r => server?.listen(0, '127.0.0.1', r));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;
});

afterAll(() => {
    server?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
});

describe('every answer', () => {
    it.each([['/'], ['/nope'], ['/api/plugins'], ['/healthz']])(
        'forbids sniffing and referrers (%s)',
        async target => {
            const res = await request(target);
            expect(res.headers['x-content-type-options']).toBe('nosniff');
            expect(res.headers['referrer-policy']).toBe('no-referrer');
        },
    );

    it('refuses a name that is not this machine before any route, with the same headers', async () => {
        const res = await request('/healthz', { headers: { host: `evil.example:${port}` } });
        expect(res.status).toBe(403);
        expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.body).toMatch(/GAMESLATE_ALLOWED_HOSTS/);
    });
});

describe('the web app', () => {
    it.each([['/'], ['/index.html'], ['/?x=1'], ['/other.html']])(
        'serves %s as HTML that is never cached and carries the CSP',
        async target => {
            const res = await request(target);
            expect(res.status).toBe(200);
            expect(res.headers['cache-control']).toBe('no-cache');
            expect(res.headers['content-security-policy']).toMatch(/^default-src 'self'; /);
            expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
        },
    );

    it('serves built assets to cache forever, without the CSP', async () => {
        const res = await request('/assets/app.js');
        expect(res.status).toBe(200);
        expect(res.body).toBe('console.log(1)');
        expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(res.headers['content-security-policy']).toBeUndefined();
    });

    it.each([
        ['an unknown path', '/nope'],
        ['a folder', '/assets'],
        ['.. out of the root', '/../secret.txt'],
        ['%2e%2e out of the root', '/%2e%2e/secret.txt'],
        ['%2f-encoded .. out of the root', '/..%2fsecret.txt'],
        ['malformed percent-encoding', '/%E0'],
    ])('answers 404 for %s', async (_, target) => {
        const res = await request(target);
        expect(res.status).toBe(404);
        expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
        expect(res.body).toBe('Not Found');
    });

    it('answers whatever the method', async () => {
        expect((await request('/assets/app.js', { method: 'POST' })).status).toBe(200);
    });
});

describe('/local-assets', () => {
    it('serves a file to revalidate every time, by a weak ETag', async () => {
        const res = await request('/local-assets/g/icons/a.svg');
        expect(res.status).toBe(200);
        expect(res.body).toBe('<svg/>');
        expect(res.headers['cache-control']).toBe('no-cache');
        expect(res.headers['content-type']).toBe('image/svg+xml');
        expect(res.headers.etag).toMatch(/^W\/"[0-9a-f]+-[0-9a-f]+"$/);
    });

    it('answers 304 to a device that has it, with the same caching headers', async () => {
        const first = await request('/local-assets/g/icons/a.svg?r=3');
        const etag = String(first.headers.etag);
        const again = await request('/local-assets/g/icons/a.svg', {
            headers: { 'if-none-match': etag },
        });
        expect(again.status).toBe(304);
        expect(again.body).toBe('');
        expect(again.headers.etag).toBe(etag);
        expect(again.headers['cache-control']).toBe('no-cache');
        expect(again.headers['content-type']).toBe('image/svg+xml');
    });

    it.each([
        ['a missing file', '/local-assets/g/icons/none.svg'],
        ['.. out of the root', '/local-assets/../secret.txt'],
        ['%2e%2e out of the root', '/local-assets/%2e%2e/secret.txt'],
        ['%2f-encoded .. out of the root', '/local-assets/..%2fsecret.txt'],
        ['malformed percent-encoding', '/local-assets/%E0'],
        ['the root itself', '/local-assets/'],
    ])('answers 404 for %s', async (_, target) => {
        const res = await request(target);
        expect(res.status).toBe(404);
        expect(res.body).toBe('Not Found');
    });
});

describe('/local-assets without a folder for them', () => {
    it("leaves the path to the web app's 404", async () => {
        const localAssetsDir = ctx.localAssetsDir;
        ctx = { ...ctx, localAssetsDir: undefined };
        try {
            const res = await request('/local-assets/g/icons/a.svg');
            expect(res.status).toBe(404);
            expect(res.body).toBe('Not Found');
            expect(res.headers['cache-control']).toBeUndefined();
        } finally {
            ctx = { ...ctx, localAssetsDir };
        }
    });
});

describe('/registry', () => {
    it("serves a game's file from its plugin, revalidated every time", async () => {
        const res = await request('/registry/games/g/manifest.json?r=1');
        expect(res.status).toBe(200);
        expect(res.body).toBe('{"id":"g"}');
        expect(res.headers['cache-control']).toBe('no-cache');
    });

    it.each([
        ['a game no plugin carries', '/registry/games/z/manifest.json'],
        ['.. out of the plugin', '/registry/games/g/%2e%2e/%2e%2e/%2e%2e/secret.txt'],
        ['%2f-encoded .. out of the plugin', '/registry/games/g/..%2f..%2f..%2f..%2fsecret.txt'],
        ['a path outside games/', '/registry/index.json'],
    ])('answers 404 for %s', async (_, target) => {
        expect((await request(target)).status).toBe(404);
    });
});

describe('/healthz', () => {
    /* matched on the path like every route; it was the raw URL until the route table (2026-12-08) */
    it('answers with a query too', async () => {
        expect((await request('/healthz?probe=1')).status).toBe(200);
    });

    it('reports the game, the sequence and the server LLM, to any method', async () => {
        for (const method of ['GET', 'POST']) {
            const res = await request('/healthz', { method });
            expect(res.status).toBe(200);
            expect(res.headers['content-type']).toBe('application/json');
            expect(JSON.parse(res.body)).toEqual({
                ok: true,
                activeGameId: 'g',
                seq: 7,
                serverLlm: expect.objectContaining({ available: false }),
            });
        }
    });
});

describe('/api/llm', () => {
    it('streams only for a paired same-origin screen (here: no token configured upstream, 503)', async () => {
        const paired = { 'x-gameslate-token': TOKEN };
        expect((await request('/api/llm/stream', { method: 'POST' })).status).toBe(403);
        const crossOrigin = await request('/api/llm/stream', {
            method: 'POST',
            headers: { ...paired, origin: 'http://evil.example' },
        });
        expect(crossOrigin.status).toBe(403);
        expect(JSON.parse(crossOrigin.body)).toEqual({ error: 'Forbidden' });
        const res = await request('/api/llm/stream', { method: 'POST', headers: paired });
        expect(res.status).toBe(503);
    });

    it('serves the quota to any same-origin screen when the token guards only changes', async () => {
        const res = await request('/api/llm/quota');
        expect(res.status).toBe(200);
        expect(JSON.parse(res.body)).toMatchObject({ ok: true, serverLlm: { available: false } });
        const crossOrigin = await request('/api/llm/quota', {
            headers: { origin: 'http://evil.example' },
        });
        expect(crossOrigin.status).toBe(403);
    });

    it('guards the quota by the token when it guards everything', async () => {
        ctx = { ...ctx, policy: policy('everything') };
        try {
            expect((await request('/api/llm/quota')).status).toBe(403);
            const paired = { 'x-gameslate-token': TOKEN };
            expect((await request('/api/llm/quota', { headers: paired })).status).toBe(200);
        } finally {
            ctx = { ...ctx, policy: policy('changes') };
        }
    });

    it.each([
        ['GET', '/api/llm/stream'],
        ['POST', '/api/llm/quota'],
    ])('leaves %s %s to the web app (404)', async (method, target) => {
        const res = await request(target, { method, headers: { 'x-gameslate-token': TOKEN } });
        expect(res.status).toBe(404);
        expect(res.body).toBe('Not Found');
    });
});

describe('/api/packs', () => {
    it('answers GET (JSON, for a game no plugin covers 404) and leaves the rest to the web app', async () => {
        expect((await request('/api/packs/g')).status).toBe(404);
        expect((await request('/api/packs/g')).headers['content-type']).toBe('application/json');
        const post = await request('/api/packs/g', { method: 'POST' });
        expect(post.status).toBe(404);
        expect(post.body).toBe('Not Found');
    });
});

/* Called directly, not through a server: a throw out of the handler fails the test here, where on
 * the daemon it would be an uncaught exception that takes the process down. */
function answerDirectly(target: string): { status: number; type: unknown; body: string } {
    const req = new http.IncomingMessage(new net.Socket());
    req.method = 'GET';
    req.url = target;
    req.headers = { host: '127.0.0.1:4310' };
    const res = new http.ServerResponse(req);
    let body = '';
    res.end = ((chunk?: unknown) => {
        body = typeof chunk === 'string' ? chunk : '';
        return res;
    }) as typeof res.end;
    handleHttp(ctx, req, res);
    return { status: res.statusCode, type: res.getHeader('content-type'), body };
}

describe('a malformed percent-escape in the path', () => {
    it('answers /api/packs/* with a JSON 400 instead of throwing', () => {
        const res = answerDirectly('/api/packs/%E0');
        expect(res.status).toBe(400);
        expect(res.type).toBe('application/json');
        expect(JSON.parse(res.body)).toEqual({
            error: 'malformed percent-encoding in the game id',
        });
    });

    it.each([['/%E0'], ['/local-assets/%E0'], ['/registry/games/g/%E0']])(
        'answers %s with a 404 instead of throwing',
        target => {
            expect(answerDirectly(target).status).toBe(404);
        },
    );

    it('closes a WebSocket upgrade to an unparseable URL instead of throwing', () => {
        const req = new http.IncomingMessage(new net.Socket());
        req.url = '//[';
        req.headers = { host: '127.0.0.1:4310' };
        const socket = new net.Socket();
        let destroyed = false;
        socket.destroy = () => {
            destroyed = true;
            return socket;
        };
        const connected: unknown[] = [];
        handleUpgrade(
            ctx.policy,
            {} as Parameters<typeof handleUpgrade>[1],
            { req, socket, head: Buffer.alloc(0) },
            ws => connected.push(ws),
        );
        expect(destroyed).toBe(true);
        expect(connected).toEqual([]);
    });
});

describe("the cog's plugin and job routes", () => {
    const paired = { 'x-gameslate-token': TOKEN };

    it('lists plugins to anyone, never cached, saying whether the screen is paired', async () => {
        const res = await request('/api/plugins');
        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(JSON.parse(res.body)).toMatchObject({ plugins: [], paired: false });
        const asPaired = await request('/api/plugins', { headers: paired });
        expect(JSON.parse(asPaired.body)).toMatchObject({ paired: true });
        const crossOrigin = await request('/api/plugins', {
            headers: { ...paired, origin: 'http://evil.example' },
        });
        expect(JSON.parse(crossOrigin.body)).toMatchObject({ paired: false });
    });

    it.each([['/api/jobs/cancel'], ['/api/jobs/start'], ['/api/plugins/feature']])(
        'refuses %s without the token, or with it from another origin',
        async target => {
            for (const headers of [{}, { ...paired, origin: 'http://evil.example' }]) {
                const res = await request(target, { method: 'POST', headers, body: '{}' });
                expect(res.status).toBe(403);
                expect(res.headers['cache-control']).toBe('no-store');
                expect(JSON.parse(res.body)).toEqual({ error: NOT_PAIRED });
            }
        },
    );

    it('answers a paired change, a bad body and a refused one', async () => {
        const post = (target: string, body: string) =>
            request(target, { method: 'POST', headers: paired, body });
        expect((await post('/api/jobs/cancel', '')).status).toBe(200);
        expect((await post('/api/jobs/start', '{')).status).toBe(400);
        const refused = await post('/api/jobs/start', '{"gameId":"g","folder":"~/x"}');
        expect(refused.status).toBe(409);
        expect(JSON.parse(refused.body)).toEqual({ error: 'nothing extracts assets for g' });
        expect((await post('/api/jobs/cancel', 'x'.repeat(5000))).status).toBe(413);
    });

    it.each([
        ['GET', '/api/jobs/cancel'],
        ['PUT', '/api/plugins'],
        /* no installer configured: the routes for plugins added by URL aren't there */
        ['POST', '/api/plugins/install'],
    ])('leaves %s %s to the web app (404)', async (method, target) => {
        const res = await request(target, { method, headers: paired, body: '{}' });
        expect(res.status).toBe(404);
        expect(res.body).toBe('Not Found');
    });

    it('are not there without a plugin control', async () => {
        const control = ctx.pluginControl;
        ctx = { ...ctx, pluginControl: null };
        try {
            expect((await request('/api/plugins')).status).toBe(404);
            const res = await request('/api/jobs/cancel', { method: 'POST', headers: paired });
            expect(res.status).toBe(404);
        } finally {
            ctx = { ...ctx, pluginControl: control };
        }
    });
});

describe('the host routes', () => {
    it('name this machine and answer a ping from any origin', async () => {
        const names = await request('/api/hostnames');
        expect(JSON.parse(names.body)).toEqual({
            names: ['testhost.local', 'gameslate-testhost.local'],
        });
        expect(names.headers['cache-control']).toBe('no-store');
        expect((await request('/api/ping', { method: 'OPTIONS' })).status).toBe(204);
        expect((await request('/api/ping', { method: 'POST' })).status).toBe(404);
    });
});
