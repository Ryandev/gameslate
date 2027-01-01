import fs from 'node:fs';
import { noGuides } from '../testing/guides.js';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleHttp, type HttpContext } from '../http/http-routes.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import { fakeFetch } from '../testing/plugin-release.js';
import { newKey } from '../testing/tester-release.js';
import { UpdateRoutes, type PluginUpdates } from './update-routes.js';
import { Updater } from './updater.js';
import { noPairing } from '../testing/pairing.js';

let tmp = '';
let server: http.Server | null = null;
beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-update-routes-'));
});
afterEach(async () => {
    await new Promise<void>(r => (server ? server.close(() => r()) : r()));
    server = null;
    fs.rmSync(tmp, { recursive: true, force: true });
});

/* the daemon's request handler with only the update routes, over an updater with no network */
function fakePlugins(o: { on?: boolean } = {}) {
    const calls: string[] = [];
    let on = o.on ?? true;
    const plugins: PluginUpdates = {
        on: () => on,
        setOn: value => {
            calls.push(`setOn ${value}`);
            on = value;
        },
        checkNow: () => {
            calls.push('check');
            return Promise.resolve();
        },
        record: () => ({ lastCheckAt: 5, lastSuccessAt: 4, failure: 'unreachable' }),
    };
    return { plugins, calls };
}

async function serve(withUpdater: boolean, o: { noKey?: boolean; plugins?: PluginUpdates } = {}) {
    const net = fakeFetch(new Map());
    const updater = withUpdater
        ? new Updater({
              updateDir: path.join(tmp, 'update'),
              installed: '2.3.0',
              rootKey: o.noKey ? null : newKey().publicKey,
              floor: null,
              fetch: net.fetch,
              fetchZip: net.fetch,
              now: () => 0,
              isGameRead: () => false,
              restart: () => {},
          })
        : null;
    const routes = new UpdateRoutes(updater);
    if (o.plugins) routes.plugins = o.plugins;
    const ctx: HttpContext = {
        policy: { hostname: 'testhost', mdnsFqdn: 'mabel-testhost.local', extraHosts: [] },
        webDistDir: tmp,
        localAssetsDir: undefined,
        packs: new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        registry: new Map(),
        pluginControl: null,
        problems: null,
        updates: routes,
        uninstall: { routes: () => [] },
        activeGameId: null,
        seq: 0,
        disc: () => null,
        network: { routes: () => [] },
        https: { httpsName: null, authority: null, hostname: 'pc' },
        pairing: noPairing(tmp),
        guides: noGuides,
    };
    server = http.createServer((req, res) => handleHttp(ctx, req, res));
    await new Promise<void>(r => server?.listen(0, '127.0.0.1', r));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('not listening');
    /* http.request, not fetch: fetch won't send another Host */
    const call = (
        method: string,
        route: string,
        body?: string,
        headers: Record<string, string> = {},
    ) =>
        new Promise<{ status: number; body: unknown }>((resolve, reject) => {
            const req = http.request(
                {
                    host: '127.0.0.1',
                    port: address.port,
                    path: route,
                    method,
                    headers: { 'Content-Type': 'application/json', ...headers },
                },
                res => {
                    let text = '';
                    res.on('data', (c: Buffer) => (text += c.toString()));
                    res.on('end', () => {
                        let parsed: unknown = null;
                        try {
                            parsed = JSON.parse(text);
                        } catch {
                            parsed = null;
                        }
                        resolve({ status: res.statusCode ?? 0, body: parsed });
                    });
                },
            );
            req.on('error', reject);
            req.end(body);
        });
    return { call, net, updater };
}

describe('UpdateRoutes', () => {
    it('UPDATES-08: outside the tester’s build the GET says there is no updater and the POSTs are refused', async () => {
        const { call } = await serve(false);
        expect(await call('GET', '/api/updates')).toEqual({
            status: 200,
            body: {
                updater: false,
                plugins: { on: true, lastCheckAt: null, lastSuccessAt: null, failure: null },
            },
        });
        expect((await call('POST', '/api/updates/switch', '{"on":true}')).status).toBe(404);
    });

    it('UPDATES-07: with no update key every change is refused with the reason, and nothing is fetched', async () => {
        const { call, net } = await serve(true, { noKey: true });
        for (const [route, body] of [
            ['/api/updates/switch', '{"on":true}'],
            ['/api/updates/check', '{}'],
            ['/api/updates/install', '{}'],
            ['/api/updates/accept', JSON.stringify({ manifestSha256: 'a'.repeat(64) })],
        ] as const)
            expect(await call('POST', route, body)).toEqual({
                status: 409,
                body: { error: 'updates are off: this build has no update key' },
            });
        expect(net.requests).toEqual([]);
    });

    it('UPDATES-18: a change from another site’s page is refused', async () => {
        const { call, updater } = await serve(true);
        const other = { Origin: 'https://evil.example' };
        for (const [route, body] of [
            ['/api/updates/switch', '{"on":true}'],
            ['/api/updates/check', '{}'],
            ['/api/updates/install', '{}'],
            ['/api/updates/accept', JSON.stringify({ manifestSha256: 'a'.repeat(64) })],
        ] as const)
            expect((await call('POST', route, body, other)).status).toBe(403);
        expect(updater?.view().on).toBe(false);
    });

    it('UPDATES-18: a request to another host name is refused (allowsHost)', async () => {
        const { call } = await serve(true);
        const res = await call('POST', '/api/updates/switch', '{"on":true}', {
            Host: 'rebound.example',
        });
        expect(res.status).toBe(403);
    });

    it('UPDATES-18: bodies are bounded: no URL, path, version or text is taken', async () => {
        const { call, net } = await serve(true);
        expect((await call('POST', '/api/updates/switch', '{"on":"yes"}')).status).toBe(400);
        expect(
            (await call('POST', '/api/updates/check', JSON.stringify({ url: 'https://x' }))).status,
        ).toBe(400);
        expect(
            (await call('POST', '/api/updates/accept', JSON.stringify({ manifestSha256: '../x' })))
                .status,
        ).toBe(400);
        expect(
            (await call('POST', '/api/updates/install', `{"a":"${'x'.repeat(300)}"}`)).status,
        ).toBe(413);
        expect(net.requests).toEqual([]);
        const on = await call('POST', '/api/updates/switch', '{"on":true}');
        expect(on).toMatchObject({ status: 200, body: { updater: true, on: true } });
    });

    it('UPDATES-14, UPDATES-15, UPDATES-18: each button reaches its own action, the yes with its release', async () => {
        const { call, updater } = await serve(true);
        if (!updater) throw new Error('no updater');
        const spies = {
            check: vi.spyOn(updater, 'checkNow').mockResolvedValue(),
            install: vi.spyOn(updater, 'installNow').mockResolvedValue(),
            accept: vi.spyOn(updater, 'accept').mockResolvedValue(),
        };
        const sha = 'a'.repeat(64);
        for (const [route, body] of [
            ['check', '{}'],
            ['install', '{}'],
            ['accept', JSON.stringify({ manifestSha256: sha })],
        ] as const) {
            expect((await call('POST', `/api/updates/${route}`, body)).status).toBe(200);
            for (const [name, spy] of Object.entries(spies))
                expect(spy).toHaveBeenCalledTimes(name === route ? 1 : 0);
            clearSpies(spies);
        }
        await call('POST', '/api/updates/accept', JSON.stringify({ manifestSha256: sha }));
        expect(spies.accept).toHaveBeenCalledWith(sha);
    });

    it('UPDATES-20: a switch whose record can’t be written answers 500, said', async () => {
        const { call, updater } = await serve(true);
        if (!updater) throw new Error('no updater');
        vi.spyOn(updater, 'setOn').mockImplementation(() => {
            throw new Error('EACCES');
        });
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(await call('POST', '/api/updates/switch', '{"on":true}')).toEqual({
            status: 500,
            body: { error: "the switch couldn't be saved" },
        });
        error.mockRestore();
    });

    it('UPDATES-36: the one switch saves both answers, on as well as off; Check now asks Mabel and the plugins once each, switch or not', async () => {
        const { plugins, calls } = fakePlugins({ on: false });
        const { call, updater } = await serve(true, { plugins });
        if (!updater) throw new Error('no updater');
        const updaterCheck = vi.spyOn(updater, 'checkNow').mockResolvedValue();
        expect((await call('POST', '/api/updates/switch', '{"on":false}')).status).toBe(200);
        expect(updater.view().on).toBe(false);
        expect((await call('POST', '/api/updates/switch', '{"on":true}')).status).toBe(200);
        expect(updater.view().on).toBe(true);
        expect(calls).toEqual(['setOn false', 'setOn true']);
        expect((await call('POST', '/api/updates/check', '{}')).status).toBe(200);
        expect(calls.filter(c => c === 'check')).toHaveLength(1);
        expect(updaterCheck).toHaveBeenCalledTimes(1);
    });

    it('UPDATES-36: with no updater, or no update key, the switch and Check now reach the plugins alone; install is refused', async () => {
        for (const [withUpdater, noKey] of [
            [false, false],
            [true, true],
        ] as const) {
            const { plugins, calls } = fakePlugins();
            const { call, net } = await serve(withUpdater, { noKey, plugins });
            expect((await call('POST', '/api/updates/switch', '{"on":false}')).status).toBe(200);
            expect((await call('POST', '/api/updates/check', '{}')).status).toBe(200);
            expect(calls).toEqual(['setOn false', 'check']);
            expect((await call('POST', '/api/updates/install', '{}')).status).toBe(
                withUpdater ? 409 : 404,
            );
            expect(net.requests).toEqual([]);
        }
    });

    it('UPDATES-36: the GET carries the plugins’ part, with and without an updater', async () => {
        for (const withUpdater of [false, true]) {
            const { plugins } = fakePlugins({ on: false });
            const { call } = await serve(withUpdater, { plugins });
            expect(await call('GET', '/api/updates')).toMatchObject({
                status: 200,
                body: {
                    updater: withUpdater,
                    plugins: {
                        on: false,
                        lastCheckAt: 5,
                        lastSuccessAt: 4,
                        failure: 'unreachable',
                    },
                },
            });
        }
    });

    it('UPDATES-36: a switch that cannot be saved on one side leaves both answers as they were', async () => {
        const { plugins } = fakePlugins();
        const { call, updater } = await serve(true, { plugins });
        if (!updater) throw new Error('no updater');
        const before = updater.view().on;
        plugins.setOn = () => {
            throw new Error('EACCES');
        };
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect((await call('POST', '/api/updates/switch', `{"on":${!before}}`)).status).toBe(500);
        expect(updater.view().on).toBe(before);
        expect(plugins.on()).toBe(true);
        error.mockRestore();
    });

    it('UPDATES-36: a settings file that cannot be read makes the plugins’ switch unknown, and the page still gets Mabel’s part', async () => {
        const { plugins } = fakePlugins();
        plugins.on = () => {
            throw new Error('bad config.json');
        };
        const { call } = await serve(true, { plugins });
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(await call('GET', '/api/updates')).toMatchObject({
            status: 200,
            body: { updater: true, installed: '2.3.0', plugins: { on: null } },
        });
        error.mockRestore();
    });
});

function clearSpies(spies: Record<string, { mockClear: () => void }>): void {
    for (const spy of Object.values(spies)) spy.mockClear();
}
