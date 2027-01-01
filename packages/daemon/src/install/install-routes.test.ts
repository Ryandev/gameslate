import fs from 'node:fs';
import { FileGrants } from '../plugins/file-grants.js';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PluginPreviewSchema } from '@mabelguide/sdk';
import { readPluginManifest } from '@mabelguide/sdk/host';
import { fakeFetch, makeRelease, serve, type FakeRoute } from '../testing/plugin-release.js';
import { routeServer } from '../testing/route-server.js';
import { CROSS_ORIGIN } from '../network/access.js';
import { InstallRoutes } from './install-routes.js';
import { PluginInstaller } from './installer.js';
import type { CheckFailureKind } from './update-check.js';
import { dailyPluginCheck } from './update-timers.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const BASE = 'https://example.com/releases/v1.0.0';

let root = '';
let server: http.Server | null = null;
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-routes-'));
});
afterEach(() => {
    server?.close();
    fs.rmSync(root, { recursive: true, force: true });
});

async function start() {
    const routes = new Map<string, FakeRoute>();
    serve(routes, BASE, makeRelease());
    const net = fakeFetch(routes);
    const installer = new PluginInstaller({
        root,
        fetch: net.fetch,
        now: () => 0,
        inspect: () => null,
        /* what the loader would find: the installed folders */
        loaded: () =>
            fs.existsSync(path.join(root, 'plugins'))
                ? fs.readdirSync(path.join(root, 'plugins')).flatMap(name => {
                      const read = readPluginManifest(path.join(root, 'plugins', name));
                      return 'manifest' in read
                          ? [{ manifest: read.manifest, dir: path.join(root, 'plugins', name) }]
                          : [];
                  })
                : [],
        isRunning: () => false,
        reload: async () => {},
        selfUpdates: true,
        fileGrants: new FileGrants(path.join(root, 'config'), () => {}),
    });
    const clock = { now: 0 };
    const handler = new InstallRoutes(installer);
    /* the daily check as the daemon wires it: the switch, the last check, a clock */
    const record = {
        state: {
            lastCheckAt: null as number | null,
            lastSuccessAt: null as number | null,
            lastFailure: null as CheckFailureKind | null,
        },
    };
    const switchOn = { on: true };
    handler.checkIfDue = dailyPluginCheck({
        installer,
        testerBuild: false,
        checksOn: () => switchOn.on,
        record: { read: () => record.state, write: state => void (record.state = state) },
        now: () => clock.now,
    });
    /* the page a request comes from: Mabel's own (no Origin, as a tool sends) or another site */
    const from = { origin: '' };
    server = routeServer(handler.routes());
    await new Promise<void>(r => server?.listen(0, '127.0.0.1', r));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const post = async (p: string, body: unknown) => {
        const resp = await fetch(`http://127.0.0.1:${port}${p}`, {
            method: 'POST',
            headers: from.origin ? { origin: from.origin } : {},
            body: typeof body === 'string' ? body : JSON.stringify(body),
        });
        return { status: resp.status, body: (await resp.json()) as Record<string, unknown> };
    };
    const get = async (p: string) => (await fetch(`http://127.0.0.1:${port}${p}`)).status;
    return { post, get, from, net, clock, switchOn };
}

describe('InstallRoutes', () => {
    it('previews, then installs only the zip that was previewed', async () => {
        const { post } = await start();
        const url = `${BASE}/manifest.json`;
        const preview = await post('/api/plugins/preview', { url });
        expect(preview.status).toBe(200);
        const parsed = PluginPreviewSchema.parse(preview.body.preview);
        expect(parsed.id).toBe('demo');
        expect((await post('/api/plugins/install', { url, sha256: '0'.repeat(64) })).status).toBe(
            409,
        );
        expect((await post('/api/plugins/install', { url, sha256: parsed.sha256 })).status).toBe(
            200,
        );
        expect(fs.existsSync(path.join(root, 'plugins/demo/manifest.json'))).toBe(true);
    });

    it('PLUGINS-104: the preview answer says what it will fetch and which host sees the PC', async () => {
        const { post } = await start();
        const url = `${BASE}/manifest.json`;
        const { body } = await post('/api/plugins/preview', { url });
        expect(body.fetches).toEqual({ url, host: 'example.com', replacesUrl: null });
        const refused = await post('/api/plugins/preview', {
            url: 'https://github.com/x/y?token=1',
        });
        expect(refused).toEqual({
            status: 409,
            body: { error: expect.stringMatching(/only https:\/\/github\.com\/<owner>\/<repo>/) },
        });
    });

    it.each([['/api/plugins/preview'], ['/api/plugins/install'], ['/api/plugins/check']])(
        'takes only POST at %s',
        async p => {
            const { get } = await start();
            expect(await get(p)).toBe(404);
        },
    );

    it('needs authorisation, a JSON body of the right shape, and reports refusals', async () => {
        const { post, from } = await start();
        expect((await post('/api/plugins/preview', 'not json')).status).toBe(400);
        expect((await post('/api/plugins/preview', { address: 'x' })).status).toBe(400);
        const refused = await post('/api/plugins/preview', { url: 'http://example.com/m.json' });
        expect(refused).toEqual({
            status: 409,
            body: { error: expect.stringMatching(/only https/) },
        });
        from.origin = 'http://evil.example';
        expect(await post('/api/plugins/preview', { url: `${BASE}/manifest.json` })).toEqual({
            status: 403,
            body: { error: CROSS_ORIGIN },
        });
    });

    /* Review fix: `constructor` found Object.prototype's in installed.json's record, and
     * `__proto__` could replace the record's prototype */
    it.each([['__proto__'], ['Demo'], ['../demo'], ['']])(
        'refuses the plugin id %j before the installer sees it',
        async pluginId => {
            const { post } = await start();
            for (const route of ['remove', 'hide', 'auto-update', 'update']) {
                const body = { pluginId, hidden: true, on: true, sha256: '0'.repeat(64) };
                expect((await post(`/api/plugins/${route}`, body)).status).toBe(400);
            }
        },
    );

    it('refuses a sha256 that is not 64 lower-case hex digits', async () => {
        const { post } = await start();
        const url = `${BASE}/manifest.json`;
        for (const sha256 of ['', 'F'.repeat(64), '0'.repeat(63)]) {
            expect((await post('/api/plugins/install', { url, sha256 })).status).toBe(400);
            expect((await post('/api/plugins/update', { pluginId: 'demo', sha256 })).status).toBe(
                400,
            );
        }
    });

    it('refuses an oversized body with a 413', async () => {
        const { post } = await start();
        const url = `${BASE}/${'a'.repeat(5000)}`;
        expect(await post('/api/plugins/preview', { url })).toEqual({
            status: 413,
            body: { error: 'too large' },
        });
    });

    it('the daily check: opening Settings asks when a check is due and the switch is on, and once a day', async () => {
        const { post, net, clock, switchOn } = await start();
        const url = `${BASE}/manifest.json`;
        const preview = PluginPreviewSchema.parse(
            (await post('/api/plugins/preview', { url })).body.preview,
        );
        await post('/api/plugins/install', { url, sha256: preview.sha256 });
        net.requests.length = 0;
        switchOn.on = false;
        await post('/api/plugins/check', {});
        expect(net.requests).toEqual([]);
        switchOn.on = true;
        clock.now = DAY_MS;
        await post('/api/plugins/check', {});
        await post('/api/plugins/check', {});
        expect(net.requests).toEqual([url]);
        clock.now = DAY_MS + DAY_MS - 1;
        await post('/api/plugins/check', {});
        expect(net.requests).toEqual([url]);
        clock.now = 2 * DAY_MS;
        await post('/api/plugins/check', {});
        expect(net.requests).toEqual([url, url]);
    });
});
