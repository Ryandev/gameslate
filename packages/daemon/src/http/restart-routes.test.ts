import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESTART_REFUSALS, type RestartRefusal } from '../cli/stop.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import type { Asker } from '../pairing/pairing.js';
import { noPairing } from '../testing/pairing.js';
import { UpdateRoutes } from '../updates/update-routes.js';
import { handleHttp, type HttpContext } from './http-routes.js';

/* /api/restart through the daemon's own request handler, its Host check first (STEAMENTRY-10). */

let port = 0;
let tmp = '';
let server: http.Server;
let asker: Asker = { kind: 'pc' };
const control = {
    offered: true,
    restart: vi.fn((): Promise<RestartRefusal | null> => Promise.resolve(null)),
};

beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-restart-'));
    const ctx: HttpContext = {
        policy: { hostname: 'testhost', mdnsFqdn: 'mabel-testhost.local', extraHosts: [] },
        webDistDir: tmp,
        localAssetsDir: undefined,
        packs: new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        registry: new Map(),
        pluginControl: null,
        problems: null,
        updates: new UpdateRoutes(null),
        uninstall: { routes: () => [] },
        restart: control,
        activeGameId: null,
        seq: 0,
        disc: () => null,
        network: { routes: () => [] },
        https: { httpsName: null, authority: null, hostname: 'pc' },
        pairing: Object.assign(noPairing(tmp), { askerOf: () => asker }),
        guides: { routes: () => [], frameOrigins: () => [] },
    };
    server = http.createServer((req, res) => handleHttp(ctx, req, res));
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const at = server.address();
    port = typeof at === 'object' && at ? at.port : 0;
});
afterAll(() => {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
});
beforeEach(() => {
    asker = { kind: 'pc' };
    control.offered = true;
    control.restart.mockClear().mockResolvedValue(null);
});

function ask(
    method: string,
    headers: Record<string, string> = {},
    body?: string,
): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
        const req = http.request(
            { host: '127.0.0.1', port, path: '/api/restart', method, headers },
            res => {
                let text = '';
                res.on('data', chunk => (text += String(chunk)));
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }));
            },
        );
        req.on('error', reject);
        req.end(body);
    });
}
const JSON_BODY = { 'content-type': 'application/json' };
const own = () => ({ ...JSON_BODY, origin: `http://127.0.0.1:${port}` });

describe('/api/restart', () => {
    it('STEAMENTRY-10: the page’s press restarts once, and is answered', async () => {
        const res = await ask('POST', own(), '{}');
        expect(res).toEqual({ status: 200, body: '{"restarting":true}' });
        expect(control.restart).toHaveBeenCalledOnce();
    });

    it('STEAMENTRY-10: a paired device that isn’t the primary one, and an unpaired one, restart nothing', async () => {
        const device = { id: 'a', name: 'iPad' } as Extract<Asker, { kind: 'paired' }>['device'];
        asker = { kind: 'paired', device, secret: 's' };
        expect((await ask('POST', own(), '{}')).status).toBe(403);
        expect((await ask('GET')).status).toBe(200);
        asker = { kind: 'unpaired' };
        expect((await ask('POST', own(), '{}')).status).toBe(403);
        expect((await ask('GET')).status).toBe(403);
        expect(control.restart).not.toHaveBeenCalled();
    });

    it.each<[string, () => Record<string, string>, string | undefined, number]>([
        ['another site', () => ({ ...JSON_BODY, origin: 'https://evil.example' }), '{}', 403],
        ['an Origin of null', () => ({ ...JSON_BODY, origin: 'null' }), '{}', 403],
        ['another Host', () => ({ ...own(), host: 'evil.example' }), '{}', 403],
        ['a form', () => ({ ...own(), 'content-type': 'text/plain' }), '{}', 415],
        ['no body', own, undefined, 400],
        ['a body that says more', own, '{"force":true}', 400],
        ['a body that isn’t JSON', own, 'yes', 400],
        ['a long body', own, `{"a":"${'x'.repeat(200)}"}`, 400],
    ])('STEAMENTRY-10: %s restarts nothing', async (_what, headers, body, status) => {
        expect((await ask('POST', headers(), body)).status).toBe(status);
        expect(control.restart).not.toHaveBeenCalled();
    });

    it.each(Object.entries(RESTART_REFUSALS))(
        'STEAMENTRY-31: refused as %s, it says so in one fixed sentence',
        async (why, sentence) => {
            control.restart.mockResolvedValue(why as RestartRefusal);
            const res = await ask('POST', own(), '{}');
            expect(res).toEqual({ status: 409, body: JSON.stringify({ error: sentence }) });
        },
    );

    it('STEAMENTRY-29: the page learns one thing, whether it is offered', async () => {
        expect(await ask('GET')).toEqual({ status: 200, body: '{"offered":true}' });
        control.offered = false;
        expect(await ask('GET')).toEqual({ status: 200, body: '{"offered":false}' });
        expect((await ask('GET', { origin: 'https://evil.example' })).status).toBe(403);
    });
});
