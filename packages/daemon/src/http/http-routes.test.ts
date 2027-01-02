import fs from 'node:fs';
import { noGuides } from '../testing/guides.js';
import { FileGrants } from '../plugins/file-grants.js';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DiscResponseSchema, type DiscStatus } from '@mabelguide/sdk';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { daemonLoop } from '../loop-watch.js';
import type { AccessPolicy } from '../network/access.js';
import { handleHttp, handleUpgrade, routesFor, type HttpContext } from './http-routes.js';
import { CROSS_ORIGIN } from '../network/access.js';
import { PLUGIN_FILES_CSP } from './file-routes.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import { InstallRoutes } from '../install/install-routes.js';
import { PluginInstaller } from '../install/installer.js';

import { UpdateRoutes } from '../updates/update-routes.js';
import { noPairing } from '../testing/pairing.js';
import { emptyPluginControl } from '../testing/plugin-control.js';

/* What each route answers, method and headers included, through the whole request handler: the
 * host check, the route table and the web app behind it. */

interface Reply {
    status: number;
    headers: http.IncomingHttpHeaders;
    body: string;
}

/* what a path under /api/ that no route takes answers (PAIRING-70): a 404 as JSON, never the page */
const NO_SUCH_API = JSON.stringify({ error: 'Not Found' });

let tmp = '';
let server: http.Server | null = null;
let port = 0;
let ctx: HttpContext;
let linkMade: boolean[] = [];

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

const policy = (): AccessPolicy => ({
    hostname: 'testhost',
    mdnsFqdn: 'mabel-testhost.local',
    extraHosts: [],
});

beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-routes-'));
    write('web/index.html', '<!doctype html><head></head><p>app</p>');
    write('web/other.html', '<!doctype html><p>other</p>');
    write('web/assets/app.js', 'console.log(1)');
    write('web/LICENSE.txt', 'the licence');
    write('secret.txt', 'outside every served root');
    write('local/g/icons/a.svg', '<svg/>');
    write('local/g/.last-run-times.json', '{"builders":2}');
    write('local/g/.hidden/x.svg', '<svg/>');
    write('plugin/registry/games/g/manifest.json', '{"id":"g"}');
    write('local/g/icons/data.bin', '<svg id="b"/>');
    fs.symlinkSync(path.join(tmp, 'secret.txt'), path.join(tmp, 'local/g/icons/leak.svg'));
    fs.symlinkSync(path.join(tmp, 'local/g/icons/data.bin'), path.join(tmp, 'local/g/icons/b.svg'));
    const links: Array<{ target: string; link: string; type: fs.symlink.Type }> = [
        { target: 'local/g/.hidden', link: 'local/g/plain-dir', type: 'junction' },
        { target: 'local/g/.last-run-times.json', link: 'local/g/plain.json', type: 'file' },
    ];
    linkMade = links.map(({ target, link, type }) => {
        try {
            fs.symlinkSync(path.join(tmp, target), path.join(tmp, link), type);
            return true;
        } catch {
            /* Recovered: a system that refuses links (Windows without the right) skips the link part */
            return false;
        }
    });
    ctx = {
        policy: policy(),
        webDistDir: path.join(tmp, 'web'),
        localAssetsDir: path.join(tmp, 'local'),
        packs: new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        registry: new Map([['g', path.join(tmp, 'plugin/registry')]]),
        pluginControl: emptyPluginControl(tmp),
        problems: null,
        updates: new UpdateRoutes(null),
        uninstall: { routes: () => [] },
        activeGameId: 'g',
        seq: 7,
        disc: () => null,
        network: { routes: () => [] },
        https: { httpsName: null, authority: null, hostname: 'pc' },
        pairing: noPairing(tmp),
        guides: noGuides,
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
        expect(res.body).toMatch(/MABEL_ALLOWED_HOSTS/);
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

    it('LICENCE-04: serves the licence as text a browser shows, asked for again each time', async () => {
        const res = await request('/LICENSE.txt');
        expect(res.status).toBe(200);
        expect(res.body).toBe('the licence');
        expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
        expect(res.headers['cache-control']).toBe('no-cache');
        const etag = String(res.headers.etag);
        const again = await request('/LICENSE.txt', { headers: { 'if-none-match': etag } });
        expect(again.status).toBe(304);
        expect(again.body).toBe('');
    });

    it.each([
        ['an unknown path', '/nope'],
        ['a folder', '/assets'],
        ['.. out of the root', '/../secret.txt'],
        ['%2e%2e out of the root', '/%2e%2e/secret.txt'],
        ['%2f-encoded .. out of the root', '/..%2fsecret.txt'],
        ['malformed percent-encoding', '/%E0'],
        ['a NUL in the name', '/%00'],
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
    it('serves a file to revalidate every time, by a weak ETag, sandboxed (PAIRING-44)', async () => {
        const res = await request('/local-assets/g/icons/a.svg');
        expect(res.status).toBe(200);
        expect(res.body).toBe('<svg/>');
        expect(res.headers['cache-control']).toBe('no-cache');
        expect(res.headers['content-type']).toBe('image/svg+xml');
        expect(res.headers.etag).toMatch(/^W\/"[0-9a-f]+-[0-9a-f]+"$/);
        expect(res.headers['content-security-policy']).toBe(PLUGIN_FILES_CSP);
    });

    it('answers 304 to a device that has it, with the same caching headers and sandbox (PAIRING-44)', async () => {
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
        expect(again.headers['content-security-policy']).toBe(PLUGIN_FILES_CSP);
    });

    it('PAIRING-89: sends same-origin Cross-Origin-Resource-Policy on the file and on its 304', async () => {
        const first = await request('/local-assets/g/icons/a.svg');
        expect(first.headers['cross-origin-resource-policy']).toBe('same-origin');
        const again = await request('/local-assets/g/icons/a.svg', {
            headers: { 'if-none-match': String(first.headers.etag) },
        });
        expect(again.status).toBe(304);
        expect(again.headers['cross-origin-resource-policy']).toBe('same-origin');
    });

    it.each([
        ['a missing file', '/local-assets/g/icons/none.svg'],
        ['.. out of the root', '/local-assets/../secret.txt'],
        ['%2e%2e out of the root', '/local-assets/%2e%2e/secret.txt'],
        ['%2f-encoded .. out of the root', '/local-assets/..%2fsecret.txt'],
        ['malformed percent-encoding', '/local-assets/%E0'],
        ['the root itself', '/local-assets/'],
        ['a symlink out of the root (L6)', '/local-assets/g/icons/leak.svg'],
        ['a NUL in the name', '/local-assets/%00'],
        ['MAP-656: a dot-named file, the run times', '/local-assets/g/.last-run-times.json'],
        ['MAP-656: a dot-named file, encoded', '/local-assets/g/%2Elast-run-times.json'],
        ['MAP-656: a file in a dot-named folder', '/local-assets/g/.hidden/x.svg'],
    ])('answers 404 for %s', async (_, target) => {
        const res = await request(target);
        expect(res.status).toBe(404);
        expect(res.body).toBe('Not Found');
    });
});

describe('/local-assets: the rule looks at the real name', () => {
    it.each([
        [0, '/local-assets/g/plain-dir/x.svg', '/local-assets/g/.hidden/x.svg'],
        [1, '/local-assets/g/plain.json', '/local-assets/g/.last-run-times.json'],
    ])(
        'answers 404 for a plain name that leads to a dot-named file (%i)',
        async (at, link, own) => {
            const asked = linkMade[at] === true ? [link, own] : [own];
            const statuses = await Promise.all(
                asked.map(async target => (await request(target)).status),
            );
            expect(statuses.every(status => status === 404)).toBe(true);
        },
    );

    it('still serves a plain file', async () => {
        expect((await request('/local-assets/g/icons/a.svg')).status).toBe(200);
    });
});

describe('/local-assets through a link inside the root', () => {
    it('serves it with the type of the name asked for', async () => {
        const res = await request('/local-assets/g/icons/b.svg');
        expect(res.status).toBe(200);
        expect(res.body).toBe('<svg id="b"/>');
        expect(res.headers['content-type']).toBe('image/svg+xml');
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
    it("PAIRING-44: serves a game's file from its plugin, revalidated every time, sandboxed", async () => {
        const res = await request('/registry/games/g/manifest.json?r=1');
        expect(res.status).toBe(200);
        expect(res.body).toBe('{"id":"g"}');
        expect(res.headers['cache-control']).toBe('no-cache');
        expect(res.headers['content-security-policy']).toBe(PLUGIN_FILES_CSP);
    });

    it('PAIRING-89: sends same-origin Cross-Origin-Resource-Policy', async () => {
        const res = await request('/registry/games/g/manifest.json');
        expect(res.status).toBe(200);
        expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
    });

    it.each([
        ['a game no plugin carries', '/registry/games/z/manifest.json'],
        ['.. out of the plugin', '/registry/games/g/%2e%2e/%2e%2e/%2e%2e/secret.txt'],
        ['%2f-encoded .. out of the plugin', '/registry/games/g/..%2f..%2f..%2f..%2fsecret.txt'],
        ['a path outside games/', '/registry/index.json'],
        ['a NUL in the name', '/registry/games/g/a%00b'],
    ])('answers 404 for %s', async (_, target) => {
        expect((await request(target)).status).toBe(404);
    });
});

describe('/healthz', () => {
    /* matched on the path like every route; it was the raw URL until the route table (2026-12-08) */
    it('answers with a query too', async () => {
        expect((await request('/healthz?probe=1')).status).toBe(200);
    });

    it('reports the game and the sequence, to any method', async () => {
        for (const method of ['GET', 'POST']) {
            const res = await request('/healthz', { method });
            expect(res.status).toBe(200);
            expect(res.headers['content-type']).toBe('application/json');
            expect(JSON.parse(res.body)).toEqual({
                ok: true,
                activeGameId: 'g',
                seq: 7,
            });
        }
    });
});

/* CHAT-03: chat goes from the device to its AI; the PC relays nothing (2026-12-12) */
describe('no AI relay on the PC', () => {
    it.each([
        ['POST', '/api/llm/stream'],
        ['GET', '/api/llm/quota'],
    ])('CHAT-03: %s %s is the web app, not a relay', async (method, target) => {
        const res = await request(target, { method });
        expect(res.status).toBe(404);
        expect(res.body).toBe(NO_SUCH_API);
    });
});

describe('/api/packs', () => {
    it('answers GET (JSON, for a game no plugin covers 404) and leaves the rest to the web app', async () => {
        expect((await request('/api/packs/g')).status).toBe(404);
        expect((await request('/api/packs/g')).headers['content-type']).toBe('application/json');
        const post = await request('/api/packs/g', { method: 'POST' });
        expect(post.status).toBe(404);
        expect(post.body).toBe(NO_SUCH_API);
    });
});

/* Called directly, not through a server: a throw out of the handler fails the test here, where on
 * the daemon it would be an uncaught exception that takes the process down. */
/** A socket that says it is this computer's loopback, as the PC's own page's is. */
function loopbackSocket(): net.Socket {
    const socket = new net.Socket();
    Object.defineProperty(socket, 'remoteAddress', { value: '127.0.0.1' });
    return socket;
}

function answerDirectly(target: string): { status: number; type: unknown; body: string } {
    const req = new http.IncomingMessage(loopbackSocket());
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
    it('lists plugins to anyone, never cached', async () => {
        const res = await request('/api/plugins');
        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(JSON.parse(res.body)).toMatchObject({ plugins: [] });
    });

    /* it said `true` to every device, unpaired ones included (the 2026-12-19 audit's Note 4):
     * who may change plugins is GET /api/pairing's answer */
    it('says nothing of pairing', async () => {
        expect(JSON.parse((await request('/api/plugins')).body)).not.toHaveProperty('paired');
    });

    it.each([['/api/jobs/cancel'], ['/api/jobs/start'], ['/api/plugins/feature']])(
        "refuses %s from another site's page",
        async target => {
            const headers = { origin: 'http://evil.example' };
            const res = await request(target, { method: 'POST', headers, body: '{}' });
            expect(res.status).toBe(403);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(JSON.parse(res.body)).toEqual({ error: CROSS_ORIGIN });
        },
    );

    it('answers a change, a bad body and a refused one', async () => {
        const post = (target: string, body: string) => request(target, { method: 'POST', body });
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
        const res = await request(target, { method, body: '{}' });
        expect(res.status).toBe(404);
        expect(res.body).toBe(NO_SUCH_API);
    });

    it('are not there without a plugin control', async () => {
        const control = ctx.pluginControl;
        ctx = { ...ctx, pluginControl: null };
        try {
            expect((await request('/api/plugins')).status).toBe(404);
            const res = await request('/api/jobs/cancel', { method: 'POST' });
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
            names: ['testhost.local', 'mabel-testhost.local'],
        });
        expect(names.headers['cache-control']).toBe('no-store');
        expect((await request('/api/ping', { method: 'OPTIONS' })).status).toBe(204);
        expect((await request('/api/ping', { method: 'POST' })).status).toBe(404);
    });
});

/* The Origin check is what keeps another site's page in the player's own browser, the PC's
 * included, from changing anything, so a POST route added without it fails here */
describe('every change route', () => {
    it('refuses a page from another site, the routes for plugins added by URL among them', async () => {
        const installer = new PluginInstaller({
            root: path.join(tmp, 'installed'),
            fetch: () => Promise.reject(new Error('no network in this test')),
            now: () => 0,
            inspect: () => null,
            loaded: () => [],
            isRunning: () => false,
            reload: async () => {},
            fileGrants: new FileGrants(tmp, () => {}),
        });
        const withInstall: HttpContext = {
            ...ctx,
            pluginControl: emptyPluginControl(tmp, {
                installer,
                routes: new InstallRoutes(installer),
            }),
        };
        const posts = routesFor(withInstall).filter(r => r.method === 'POST');
        expect(posts.map(r => r.path)).toEqual(
            expect.arrayContaining(['/api/plugins/feature', '/api/plugins/install']),
        );
        const s = http.createServer((req, res) => handleHttp(withInstall, req, res));
        await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
        const address = s.address();
        const p = typeof address === 'object' && address ? address.port : 0;
        try {
            for (const route of posts) {
                const resp = await fetch(
                    `http://127.0.0.1:${p}${route.path}${route.prefix ? 'x' : ''}`,
                    {
                        method: 'POST',
                        headers: { origin: 'http://evil.example' },
                        body: '{}',
                    },
                );
                expect({ path: route.path, status: resp.status, body: await resp.json() }).toEqual({
                    path: route.path,
                    status: 403,
                    body: { error: CROSS_ORIGIN },
                });
            }
        } finally {
            s.close();
        }
    });
});

describe('a route that throws', () => {
    /* a registry whose lookup throws stands for any route's bug */
    class ThrowingRegistry extends Map<string, string> {
        override get(): string | undefined {
            throw new Error('a bug in a route');
        }
    }

    it('answers 500 without the error, and the daemon answers the next request', async () => {
        const registry = ctx.registry;
        ctx = { ...ctx, registry: new ThrowingRegistry() };
        try {
            const res = await request('/registry/games/g/manifest.json');
            expect(res.status).toBe(500);
            expect(res.body).toBe('Internal Server Error');
        } finally {
            ctx = { ...ctx, registry };
        }
        expect((await request('/healthz')).status).toBe(200);
    });

    it('a NUL in the path is a 404, and the daemon answers the next request', async () => {
        expect((await request('/%00')).status).toBe(404);
        expect((await request('/healthz')).status).toBe(200);
    });
});

describe('the disc (/api/disc)', () => {
    it('DISC-05: GET answers the status the search gave, names only, never cached; nothing sets it', async () => {
        const status: DiscStatus = {
            kind: 'found',
            game: 'Game A',
            file: 'game.cue',
            folder: '~/Games/PSX',
        };
        const before = ctx.disc;
        ctx.disc = () => status;
        try {
            const res = await request('/api/disc');
            expect(res.status).toBe(200);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(DiscResponseSchema.parse(JSON.parse(res.body))).toEqual({ disc: status });
            for (const method of ['POST', 'PUT', 'DELETE']) {
                const set = await request('/api/disc', {
                    method,
                    headers: { 'content-type': 'application/json' },
                    body: '{"path":"/home/user/x.cue"}',
                });
                expect(set.status, method).not.toBe(200);
            }
        } finally {
            ctx.disc = before;
        }
    });
});

describe('REPORTS-28: an answer that holds the event loop is named', () => {
    it("REPORTS-28: a route runs under the table's own path, never the request's", async () => {
        const run = vi.spyOn(daemonLoop, 'run');
        try {
            expect((await request('/api/permissions?secret=1')).status).toBe(200);
            expect((await request('/registry/games/g/manifest.json')).status).toBe(200);
            const names = run.mock.calls.map(([name]) => name);
            expect(names[0]).toBe('the answer to /api/permissions');
            expect(names).toHaveLength(2);
            expect(names[1]).not.toContain('manifest.json');
        } finally {
            run.mockRestore();
        }
    });
});
