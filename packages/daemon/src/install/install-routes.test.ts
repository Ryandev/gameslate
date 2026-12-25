import fs from 'node:fs';
import { FileGrants } from '../plugins/file-grants.js';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginPreviewSchema } from '@gameslate/sdk';
import { readPluginManifest } from '@gameslate/sdk/host';
import { fakeFetch, makeRelease, serve, type FakeRoute } from '../testing/plugin-release.js';
import { routeServer } from '../testing/route-server.js';
import { CROSS_ORIGIN } from '../network/access.js';
import { InstallRoutes } from './install-routes.js';
import { InstallOffers } from './offers.js';
import { knownView, type KnownEntry } from './known-plugins.js';
import { PluginInstaller } from './installer.js';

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

async function start(opts: { clock?: 'default'; offers?: InstallOffers } = {}) {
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
    const handler =
        opts.clock === 'default'
            ? new InstallRoutes(installer)
            : new InstallRoutes(installer, () => clock.now, opts.offers);
    /* the page a request comes from: GameSlate's own (no Origin, as a tool sends) or another site */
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
    const getJson = async (p: string) =>
        (await (await fetch(`http://127.0.0.1:${port}${p}`)).json()) as { offer: unknown };
    return { post, get, getJson, from, net, clock };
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
        expect((await post('/api/plugins/rollback', { pluginId: 'demo' })).status).toBe(409);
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
            for (const route of ['rollback', 'remove', 'hide', 'auto-update', 'update']) {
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

    it('checks for updates when the cog opens, at most once a minute', async () => {
        const { post, net, clock } = await start();
        const url = `${BASE}/manifest.json`;
        const preview = PluginPreviewSchema.parse(
            (await post('/api/plugins/preview', { url })).body.preview,
        );
        await post('/api/plugins/install', { url, sha256: preview.sha256 });
        net.requests.length = 0;
        await post('/api/plugins/check', {});
        await post('/api/plugins/check', {});
        expect(net.requests).toEqual([url]);
        clock.now = 60_000;
        await post('/api/plugins/check', {});
        expect(net.requests).toEqual([url, url]);
    });

    /* WSL steps the wall clock about 3.6 s every 36 s (2026-12-17): kept by Date.now, the
     * minute could pass between two checks a moment apart. Here the wall clock moves a minute
     * a reading while the checks run, and the monotonic clock is left alone. */
    it('keeps its minute on a clock the wall clock stepping does not move', async () => {
        const { post, net } = await start({ clock: 'default' });
        const url = `${BASE}/manifest.json`;
        const preview = PluginPreviewSchema.parse(
            (await post('/api/plugins/preview', { url })).body.preview,
        );
        await post('/api/plugins/install', { url, sha256: preview.sha256 });
        net.requests.length = 0;
        let wall = Date.now();
        const steps = vi.spyOn(Date, 'now').mockImplementation(() => (wall += 60_000));
        try {
            await post('/api/plugins/check', {});
            await post('/api/plugins/check', {});
        } finally {
            steps.mockRestore();
        }
        expect(net.requests).toEqual([url]);
    });
});

describe('InstallRoutes: the offer (SETTINGS-101, 122)', () => {
    const release = makeRelease({ id: 'demo' });
    const entry: KnownEntry = {
        id: 'demo',
        repo: 'o/gameslate-demo',
        version: release.manifest.version,
        url: `https://github.com/o/gameslate-demo/releases/download/v${release.manifest.version}/demo-${release.manifest.version}.zip`,
        sha256: 'a'.repeat(64),
        manifest: release.manifest,
    };
    const offers = () =>
        new InstallOffers({
            index: [entry],
            uninstalled: () => [knownView(entry)],
            runningBuildIds: () => new Set(release.manifest.games[0]?.builds?.map(b => b.id)),
            now: () => 0,
        });

    it('SETTINGS-101: GET offers the plugin, Not now silences it, and opening Settings → Plugins asks again', async () => {
        const { post, getJson } = await start({ offers: offers() });
        expect(await getJson('/api/plugins/offer')).toMatchObject({
            offer: { plugin: { id: 'demo' }, game: { id: release.manifest.games[0]?.id } },
        });
        const gameId = release.manifest.games[0]?.id;
        expect(
            (await post('/api/plugins/offer/not-now', { pluginId: 'demo', gameId })).status,
        ).toBe(200);
        expect(await getJson('/api/plugins/offer')).toEqual({ offer: null });
        /* the check runs whenever a paired page loads: that is not Settings → Plugins opening */
        await post('/api/plugins/check', {});
        expect(await getJson('/api/plugins/offer')).toEqual({ offer: null });
        expect((await post('/api/plugins/offer/plugins-opened', {})).status).toBe(200);
        expect((await getJson('/api/plugins/offer')).offer).not.toBeNull();
    });

    it('SETTINGS-101: Not now names a plugin and a game, and takes nothing from another site', async () => {
        const { post, from } = await start({ offers: offers() });
        expect((await post('/api/plugins/offer/not-now', { pluginId: 'demo' })).status).toBe(400);
        from.origin = 'http://evil.example';
        expect(
            (await post('/api/plugins/offer/not-now', { pluginId: 'demo', gameId: 'g' })).status,
        ).toBe(403);
    });

    it('SETTINGS-122: an update and a known install must send the keys the card showed', async () => {
        const { post } = await start();
        const sha256 = '0'.repeat(64);
        for (const route of ['update', 'install-known']) {
            expect((await post(`/api/plugins/${route}`, { pluginId: 'demo', sha256 })).status).toBe(
                400,
            );
        }
    });
});
