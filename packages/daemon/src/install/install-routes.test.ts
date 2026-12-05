import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PluginPreviewSchema } from '@gameslate/sdk';
import { readPluginManifest } from '@gameslate/sdk/host';
import { fakeFetch, makeRelease, serve } from '../testing/plugin-release.js';
import { InstallRoutes } from './install-routes.js';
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

async function start() {
    const routes = new Map<string, Buffer | string>();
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
    });
    const clock = { now: 0 };
    const handler = new InstallRoutes(installer, () => clock.now);
    const auth = { ok: true };
    server = http.createServer((req, res) => {
        if (!handler.handle(req, res, req.url ?? '/', () => auth.ok)) res.writeHead(404).end();
    });
    await new Promise<void>(r => server?.listen(0, '127.0.0.1', r));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const post = async (p: string, body: unknown) => {
        const resp = await fetch(`http://127.0.0.1:${port}${p}`, {
            method: 'POST',
            body: typeof body === 'string' ? body : JSON.stringify(body),
        });
        return { status: resp.status, body: (await resp.json()) as Record<string, unknown> };
    };
    return { post, auth, net, clock };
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

    it('needs authorisation, a JSON body of the right shape, and reports refusals', async () => {
        const { post, auth } = await start();
        expect((await post('/api/plugins/preview', 'not json')).status).toBe(400);
        expect((await post('/api/plugins/preview', { address: 'x' })).status).toBe(400);
        const refused = await post('/api/plugins/preview', { url: 'http://example.com/m.json' });
        expect(refused).toEqual({
            status: 409,
            body: { error: expect.stringMatching(/only https/) },
        });
        expect((await post('/api/plugins/rollback', { pluginId: 'demo' })).status).toBe(409);
        auth.ok = false;
        expect((await post('/api/plugins/preview', { url: `${BASE}/manifest.json` })).status).toBe(
            403,
        );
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
});
