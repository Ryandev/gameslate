import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CROSS_ORIGIN } from '../network/access.js';
import { handleHttp, type HttpContext } from '../http/http-routes.js';
import type { FetchFn } from '../install/fetch-plugin.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import { PlayerStore } from '../player/player-store.js';
import { noPairing } from '../testing/pairing.js';
import { ONLY_PAIRED, type Pairing } from '../pairing/pairing.js';
import { UpdateRoutes } from '../updates/update-routes.js';
import { z } from 'zod';
import { GuideRoutes } from './guide-routes.js';
import { GuideSchema } from './guide-store.js';
import { decodePng } from './icon/png-decode.js';
import { makeIco, makePng } from './icon/png-fixtures.js';

/* The guide routes through the whole request handler (GUIDES-10, GUIDES-16). */

let tmp = '';
let configDir = '';
let server: http.Server | null = null;
let port = 0;
let store: PlayerStore;
let asked: string[] = [];
let answer: (url: string) => Response = () => new Response('ok', { status: 200 });
let ids = 0;
let pairing: Pairing;

const fakeFetch: FetchFn = url => {
    asked.push(url);
    return Promise.resolve(answer(url));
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
const FAVICON = 'https://www.ign.com/favicon.ico';
const GUIDE = { gameId: 'oot', url: 'https://www.ign.com/wikis/ocarina-of-time', name: 'IGN' };

let changes = 0;

function mount(checkFetch: FetchFn | null = fakeFetch): void {
    pairing = noPairing(tmp);
    store = new PlayerStore(configDir);
    const routes = new GuideRoutes(
        store,
        checkFetch ?? undefined,
        () => `g${++ids}`,
        () => {
            changes += 1;
        },
    );
    const webDistDir = path.join(tmp, 'web');
    const ctx: HttpContext = {
        policy: { hostname: 'testhost', mdnsFqdn: 'gameslate-testhost.local', extraHosts: [] },
        webDistDir,
        localAssetsDir: undefined,
        packs: new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        registry: new Map(),
        pluginControl: null,
        problems: null,
        pairing,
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
    fs.writeFileSync(path.join(tmp, 'web', 'index.html'), '<html><head></head></html>');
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
            icon: false,
        });
        expect(asked).toEqual([GUIDE.url, FAVICON]);
        expect(listOf(await request('/api/guides')).oot).toHaveLength(1);
    });

    it('GUIDES-10: asks the site at the address it keeps, never the text typed', async () => {
        await post('/api/guides', { ...GUIDE, url: `  ${GUIDE.url}#chapter-2 ` });
        expect(asked).toEqual([GUIDE.url, FAVICON]);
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

describe('before the site is asked', () => {
    it.each([
        ['a duplicate address', { ...GUIDE }],
        ['a name too long', { ...GUIDE, url: 'https://example.org/other', name: 'x'.repeat(41) }],
        ['a game with no name', { ...GUIDE, gameId: '   ' }],
    ])('GUIDES-10: a save that must fail (%s) never contacts the site', async (_, body) => {
        await post('/api/guides', GUIDE);
        asked.length = 0;
        const r = await post('/api/guides', body);
        expect(r.status).toBe(400);
        expect(asked).toEqual([]);
    });

    it('GUIDES-10: the 13th guide for a game never contacts the site', async () => {
        for (let i = 0; i < 12; i++)
            await post('/api/guides', { ...GUIDE, url: `https://example.org/${i}` });
        asked.length = 0;
        const r = await post('/api/guides', { ...GUIDE, url: 'https://example.org/13' });
        expect(r.status).toBe(400);
        expect(asked).toEqual([]);
    });
});

describe('two saves at once', () => {
    it('GUIDES-10: both are kept: the list is read again after the site answers', async () => {
        const releases: Array<() => void> = [];
        const slow: FetchFn = url => {
            asked.push(url);
            return new Promise(resolve => releases.push(() => resolve(new Response('ok'))));
        };
        await close();
        mount(slow);
        await listen();
        const a = post('/api/guides', { ...GUIDE, url: 'https://example.org/a' });
        const b = post('/api/guides', { ...GUIDE, url: 'https://example.org/b' });
        for (let i = 0; i < 200 && releases.length < 4; i++)
            await new Promise(r => setTimeout(r, 10));
        expect(releases).toHaveLength(4); /* each save asks the site's page and its favicon */
        releases.forEach(release => release());
        expect([(await a).status, (await b).status]).toEqual([200, 200]);
        expect(store.guides.oot?.map(g => g.url).sort()).toEqual([
            'https://example.org/a',
            'https://example.org/b',
        ]);
    }, 15_000);
});

describe('who may change the list', () => {
    it('GUIDES-10, PAIRING-69: a device that is not paired may not read the list, save or remove, and no site is asked', async () => {
        const saved = guideOf(await post('/api/guides', GUIDE));
        asked.length = 0;
        vi.spyOn(pairing, 'askerOf').mockReturnValue({ kind: 'unpaired' });
        const add = await post('/api/guides', { ...GUIDE, url: 'https://example.org/other' });
        const del = await post('/api/guides/remove', { gameId: 'oot', id: saved.id });
        const list = await request('/api/guides');
        expect([add.status, del.status, list.status]).toEqual([403, 403, 403]);
        expect(list.body).toBe(JSON.stringify({ error: ONLY_PAIRED }));
        expect(add.body).toContain(ONLY_PAIRED);
        expect(asked).toEqual([]);
        expect(store.guides.oot).toHaveLength(1);
    });
});

describe('what the page may frame now', () => {
    it('GUIDES-16: every answer carries the origins the page is allowed to frame, redirects included', async () => {
        answer = url =>
            url === 'https://example.org/g'
                ? new Response('', {
                      status: 301,
                      headers: { location: 'https://www.example.org/g' },
                  })
                : new Response('ok');
        const saved = await post('/api/guides', { gameId: 'oot', url: 'https://example.org/g' });
        const both = ['https://example.org', 'https://www.example.org'];
        expect(JSON.parse(saved.body)).toMatchObject({ frameOrigins: both });
        expect(JSON.parse((await request('/api/guides')).body)).toMatchObject({
            frameOrigins: both,
        });
        const guide = guideOf(saved);
        const removed = await post('/api/guides/remove', { gameId: 'oot', id: guide.id });
        expect(JSON.parse(removed.body)).toMatchObject({ frameOrigins: [] });
    });

    it('GUIDES-16: the page it serves allows a redirect origin too', async () => {
        answer = url =>
            url === 'https://example.org/g'
                ? new Response('', {
                      status: 301,
                      headers: { location: 'https://www.example.org/g' },
                  })
                : new Response('ok');
        await post('/api/guides', { gameId: 'oot', url: 'https://example.org/g' });
        expect((await request('/')).csp).toContain(
            "frame-src 'self' https://example.org https://www.example.org",
        );
    });
});

describe('telling the other screens', () => {
    beforeEach(() => {
        changes = 0;
    });

    it('GUIDES-18: a saved guide is announced once, after it is kept', async () => {
        await post('/api/guides', GUIDE);
        expect(changes).toBe(1);
        expect(store.guides.oot).toHaveLength(1);
    });

    it('GUIDES-18: a removed guide is announced', async () => {
        const guide = guideOf(await post('/api/guides', GUIDE));
        await post('/api/guides/remove', { gameId: 'oot', id: guide.id });
        expect(changes).toBe(2);
    });

    it.each([
        ['a refused address', '/api/guides', { gameId: 'oot', url: 'http://example.com' }],
        ['a guide that is not there', '/api/guides/remove', { gameId: 'oot', id: 'nope' }],
    ])('GUIDES-18: %s changes nothing, so announces nothing', async (_, route, body) => {
        await post(route, body);
        expect(changes).toBe(0);
    });
});

describe('a guide’s icon', () => {
    const png = (side = 32) =>
        makePng({ width: side, height: side, raw: Buffer.alloc((side * 4 + 1) * side, 0) });
    const iconAnswer =
        (bytes: Buffer, status = 200) =>
        (url: string) =>
            url === FAVICON
                ? new Response(new Uint8Array(bytes), { status })
                : new Response('ok', { status: 200 });

    it('GUIDES-12: is made from the site’s favicon, kept, and served as a 64-pixel PNG from our own origin', async () => {
        answer = iconAnswer(png());
        const guide = guideOf(await post('/api/guides', GUIDE));
        expect(guide.icon).toBe(true);
        const r = await new Promise<{ status: number; type: string | undefined; bytes: Buffer }>(
            resolve => {
                http.get(
                    {
                        host: '127.0.0.1',
                        port,
                        path: `/api/guides/icon/${guide.id}`,
                        headers: { host: `127.0.0.1:${port}` },
                    },
                    res => {
                        const parts: Buffer[] = [];
                        res.on('data', (c: Buffer) => parts.push(c));
                        res.on('end', () =>
                            resolve({
                                status: res.statusCode ?? 0,
                                type: res.headers['content-type'],
                                bytes: Buffer.concat(parts),
                            }),
                        );
                    },
                );
            },
        );
        expect([r.status, r.type]).toEqual([200, 'image/png']);
        const decoded = decodePng(r.bytes);
        expect(decoded.ok && [decoded.image.width, decoded.image.height]).toEqual([64, 64]);
        expect(r.bytes.equals(png())).toBe(false);
    });

    it('GUIDES-12: is taken from an ICO that holds a PNG', async () => {
        answer = iconAnswer(makeIco([{ side: 32, data: png() }]));
        expect(guideOf(await post('/api/guides', GUIDE)).icon).toBe(true);
    });

    it.each([
        ['a page, not an image', iconAnswer(Buffer.from('<html>nope</html>'))],
        ['a missing favicon', iconAnswer(Buffer.from('x'), 404)],
        ['a file past the size limit', iconAnswer(Buffer.alloc(300 * 1024, 1))],
        ['an icon that is not square', iconAnswer(makePng({ width: 4, height: 2 }))],
    ])('GUIDES-12: a guide whose site gives %s has no icon, and is still saved', async (_, a) => {
        answer = a;
        const guide = guideOf(await post('/api/guides', GUIDE));
        expect(guide.icon).toBe(false);
        expect((await request(`/api/guides/icon/${guide.id}`)).status).toBe(404);
    });

    it.each([
        ['http://www.ign.com/favicon.ico'],
        ['https://192.168.1.5/favicon.ico'],
        ['https://nas.local/favicon.ico'],
    ])('GUIDES-12: a favicon redirected to %s is not fetched', async location => {
        answer = url =>
            url === FAVICON
                ? new Response('', { status: 302, headers: { location } })
                : new Response('ok');
        const guide = guideOf(await post('/api/guides', GUIDE));
        expect(guide.icon).toBe(false);
        expect(asked).not.toContain(location);
    });

    it('GUIDES-12: a favicon that says it is past the size limit is refused before it is read', async () => {
        answer = url =>
            url === FAVICON
                ? new Response(new Uint8Array(png()), { headers: { 'content-length': '999999' } })
                : new Response('ok');
        expect(guideOf(await post('/api/guides', GUIDE)).icon).toBe(false);
    });

    it('GUIDES-12: follows a redirect on the same site to the icon', async () => {
        answer = url =>
            url === FAVICON
                ? new Response('', { status: 301, headers: { location: '/assets/icon.png' } })
                : url === 'https://www.ign.com/assets/icon.png'
                  ? new Response(new Uint8Array(png()))
                  : new Response('ok');
        expect(guideOf(await post('/api/guides', GUIDE)).icon).toBe(true);
    });

    it('GUIDES-12: is asked for at a save only, at /favicon.ico of the site the player gave', async () => {
        await post('/api/guides', GUIDE);
        await request('/api/guides');
        expect(asked).toEqual([GUIDE.url, FAVICON]);
    });

    it.each(['nope', '../secret', '..%2Fsecret', '../../secret', 'a/b', ''])(
        'GUIDES-12: asks for %j and gets no file, though a file of that name is there to be found',
        async id => {
            answer = iconAnswer(png());
            await post('/api/guides', GUIDE);
            /* a PNG one folder up from guide-icons, where "../secret" would reach it */
            fs.writeFileSync(path.join(configDir, 'secret.png'), png());
            fs.writeFileSync(path.join(configDir, 'guide-icons', 'a.png'), png());
            expect((await request(`/api/guides/icon/${id}`)).status).toBe(404);
        },
    );

    it('GUIDES-12: a file in the icons folder is served only for a saved guide that has an icon', async () => {
        /* no icon at the site: the guide is saved with icon:false */
        answer = iconAnswer(Buffer.from('<html></html>'));
        const guide = guideOf(await post('/api/guides', GUIDE));
        expect(guide.icon).toBe(false);
        fs.mkdirSync(path.join(configDir, 'guide-icons'), { recursive: true });
        fs.writeFileSync(path.join(configDir, 'guide-icons', `${guide.id}.png`), png());
        expect((await request(`/api/guides/icon/${guide.id}`)).status).toBe(404);
        /* and a file for an id no guide has */
        fs.writeFileSync(path.join(configDir, 'guide-icons', 'stranger.png'), png());
        expect((await request('/api/guides/icon/stranger')).status).toBe(404);
    });

    it('GUIDES-12: a guide whose icon cannot be written is saved without one, never with a broken one', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        answer = iconAnswer(png());
        /* a file where the icons folder must be: the write fails */
        fs.writeFileSync(path.join(configDir, 'guide-icons'), 'in the way');
        const saved = await post('/api/guides', GUIDE);
        expect(saved.status).toBe(200);
        expect(guideOf(saved).icon).toBe(false);
        expect(store.guides.oot?.[0]?.icon).toBe(false);
        expect(err).toHaveBeenCalled();
    });

    it('GUIDES-12: a save refused after its icon was kept leaves no icon file behind', async () => {
        /* two saves of one address at once: both pass the early check, one is kept, the other is
         * refused as a duplicate once the site has answered, and its icon must not stay */
        const releases: Array<() => void> = [];
        await close();
        mount((url: string) => {
            asked.push(url);
            return new Promise(resolve => releases.push(() => resolve(iconAnswer(png())(url))));
        });
        await listen();
        const a = post('/api/guides', GUIDE);
        const b = post('/api/guides', GUIDE);
        for (let i = 0; i < 200 && releases.length < 4; i++)
            await new Promise(r => setTimeout(r, 10));
        releases.forEach(release => release());
        expect([(await a).status, (await b).status].sort()).toEqual([200, 400]);
        const kept = (store.guides.oot ?? []).filter(g => g.icon).map(g => `${g.id}.png`);
        expect(kept).toHaveLength(1);
        expect(fs.readdirSync(path.join(configDir, 'guide-icons'))).toEqual(kept);
    }, 15_000);

    it('GUIDES-12: a removal still answers when the icon file cannot be removed', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        answer = iconAnswer(png());
        const guide = guideOf(await post('/api/guides', GUIDE));
        vi.spyOn(store, 'removeGuideIcon').mockImplementation(() => {
            console.error('could not remove');
        });
        const removed = await post('/api/guides/remove', { gameId: 'oot', id: guide.id });
        expect(removed.status).toBe(200);
        expect(store.guides.oot).toBeUndefined();
        expect(err).toHaveBeenCalled();
    });

    it('GUIDES-12: is removed with its guide', async () => {
        answer = iconAnswer(png());
        const guide = guideOf(await post('/api/guides', GUIDE));
        expect(store.guideIcon(guide.id)).not.toBeNull();
        await post('/api/guides/remove', { gameId: 'oot', id: guide.id });
        expect(store.guideIcon(guide.id)).toBeNull();
        expect((await request(`/api/guides/icon/${guide.id}`)).status).toBe(404);
    });

    it("GUIDES-12: is not served to another site's page", async () => {
        answer = iconAnswer(png());
        const guide = guideOf(await post('/api/guides', GUIDE));
        const r = await request(`/api/guides/icon/${guide.id}`, {
            headers: { origin: 'https://evil.example' },
        });
        expect(r.status).toBe(403);
    });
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

    const kept = () => `${file()}.unreadable`;
    const GOOD = {
        id: 'a',
        name: 'Good',
        url: 'https://example.org/a',
        frame: 'allowed' as const,
        icon: false,
    };

    it('GUIDES-10: drops, saying why, a guide that no longer passes the address rules, and keeps the file as it was', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const text = JSON.stringify({
            oot: [
                GOOD,
                { id: 'b', name: 'Plain', url: 'http://example.org/b' },
                { id: 'c', name: 'Home', url: 'https://192.168.1.5/c' },
                { id: 'd', name: '<b>x</b>', url: 'https://example.org/d' },
            ],
            mm: 'not a list',
        });
        fs.writeFileSync(file(), text);
        expect(new PlayerStore(configDir).guides).toEqual({ oot: [GOOD] });
        const said = warn.mock.calls.map(c => String(c[0])).join('\n');
        expect(said).toContain('mm: not a list of guides');
        expect(said.match(/Dropped a guide/g)).toHaveLength(4);
        expect(fs.readFileSync(kept(), 'utf8')).toBe(text);
    });

    it('GUIDES-10: a file that is not JSON starts the guides empty, says so, and is kept; the next save leaves the copy alone', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        fs.writeFileSync(file(), '{ broken');
        const store = new PlayerStore(configDir);
        expect(store.guides).toEqual({});
        expect(warn).toHaveBeenCalled();
        expect(fs.readFileSync(kept(), 'utf8')).toBe('{ broken');
        store.setGuides({ oot: [GOOD] });
        expect(fs.readFileSync(kept(), 'utf8')).toBe('{ broken');
        expect(JSON.parse(fs.readFileSync(file(), 'utf8'))).toEqual({ oot: [GOOD] });
        /* a clean file leaves no copy, and a later bad read never overwrites the first copy */
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        fs.writeFileSync(file(), '{ broken again');
        new PlayerStore(configDir);
        expect(fs.readFileSync(kept(), 'utf8')).toBe('{ broken');
        /* ...it is kept under a name of its own, and the same bad file read again is not kept twice */
        expect(fs.readFileSync(`${kept()}.1`, 'utf8')).toBe('{ broken again');
        new PlayerStore(configDir);
        expect(fs.existsSync(`${kept()}.2`)).toBe(false);
    });

    it('GUIDES-10: a clean file leaves no copy', () => {
        fs.writeFileSync(file(), JSON.stringify({ oot: [GOOD] }));
        expect(new PlayerStore(configDir).guides).toEqual({ oot: [GOOD] });
        expect(fs.existsSync(kept())).toBe(false);
    });

    it('GUIDES-10: an id used twice, across games, keeps the first and drops the rest; a game past the limit is cut, saying so', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const many = Array.from({ length: 14 }, (_, i) => ({
            id: `m${i}`,
            name: `G${i}`,
            url: `https://example.org/${i}`,
            frame: 'allowed',
        }));
        fs.writeFileSync(
            file(),
            JSON.stringify({
                oot: [GOOD],
                mm: [{ ...GOOD, url: 'https://example.org/z' }],
                doom: many,
            }),
        );
        const guides = new PlayerStore(configDir).guides;
        expect(guides.oot).toEqual([GOOD]);
        expect(guides.mm).toBeUndefined();
        expect(guides.doom).toHaveLength(12);
        const said = warn.mock.calls.map(c => String(c[0])).join('\n');
        expect(said).toContain('id a is used twice');
        expect(said).toContain('more than 12 guides');
    });

    it('GUIDES-10: a save that cannot be written throws and changes nothing the screens are told', () => {
        const store = new PlayerStore(configDir);
        fs.mkdirSync(file(), { recursive: true });
        expect(() => store.setGuides({ oot: [GOOD] })).toThrow();
        expect(store.guides).toEqual({});
    });
});
