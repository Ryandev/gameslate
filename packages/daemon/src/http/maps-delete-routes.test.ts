import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { StorageResponseSchema } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastRunOf } from '../assets/build-record.js';
import { ASSET_CODE, emptyPluginControl, loaded } from '../testing/plugin-control.js';
import {
    mapsDeleteDepsOf,
    mapsDeleteRoutes,
    type MapsDeleteRouteDeps,
} from './maps-delete-routes.js';
import { findRoute } from './routes.js';
import { forgetStorage, storageRoutes } from './storage-routes.js';

/* POST /api/maps/delete (SETTINGS-690 to 695), and what Storage says after it (SETTINGS-694). */

let home = '';
let mapsDir = '';
let deleted: string[] = [];
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-delroute-'));
    mapsDir = path.join(home, 'maps');
    fs.mkdirSync(mapsDir);
    deleted = [];
    forgetStorage();
});
afterEach(() => {
    forgetStorage();
    fs.rmSync(home, { recursive: true, force: true });
});

const deps = (over: Partial<MapsDeleteRouteDeps> = {}): MapsDeleteRouteDeps => ({
    mapsDir,
    begin: () => () => {},
    installedCode: () => null,
    onDeleted: id => {
        deleted.push(id);
        forgetStorage();
    },
    log: () => {},
    ...over,
});

const put = (file: string, bytes: number) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.alloc(bytes, 1));
};

interface Reply {
    who: string | undefined;
    status: number;
    body: unknown;
}

function post(d: MapsDeleteRouteDeps, text: string, headers: http.IncomingHttpHeaders = {}) {
    const found = findRoute(mapsDeleteRoutes(d), 'POST', '/api/maps/delete');
    expect(found).toBeDefined();
    return new Promise<Reply>(resolve => {
        const out: Reply = { who: found?.route.who, status: 0, body: null };
        const res = {
            headersSent: false,
            writeHead: (status: number) => {
                out.status = status;
            },
            end: (body: string) => {
                out.body = JSON.parse(body);
                resolve(out);
            },
        };
        // stand-ins holding only what the route reads
        const req = Object.assign(Readable.from([Buffer.from(text)]), {
            headers,
            socket: {},
        }) as unknown as http.IncomingMessage;
        found?.route.handle(req, res as unknown as http.ServerResponse, '');
    });
}

const asked = (id: string) => JSON.stringify({ gameId: id });

async function storage(localAssetsDir = mapsDir) {
    const found = findRoute(storageRoutes({ home, localAssetsDir }), 'GET', '/api/storage');
    return new Promise<ReturnType<typeof StorageResponseSchema.parse>>(resolve => {
        const res = {
            writeHead: () => {},
            end: (body: string) => resolve(StorageResponseSchema.parse(JSON.parse(body))),
        };
        const req = { headers: {}, socket: {} } as unknown as http.IncomingMessage;
        found?.route.handle(req, res as unknown as http.ServerResponse, '');
    });
}

describe('POST /api/maps/delete', () => {
    it('SETTINGS-690: is for a paired device or the PC, and is the only route here', () => {
        expect(mapsDeleteRoutes(deps()).map(r => [r.method, r.path, r.who])).toEqual([
            ['POST', '/api/maps/delete', 'paired'],
        ]);
    });

    it('SETTINGS-690: a request from another site’s page is refused before anything is read or removed', async () => {
        put(path.join(mapsDir, 'zelda', 'a.bin'), 100);
        const r = await post(deps(), asked('zelda'), { origin: 'https://evil.example', host: 'x' });
        expect(r.status).toBe(403);
        expect(fs.existsSync(path.join(mapsDir, 'zelda', 'a.bin'))).toBe(true);
        expect(deleted).toEqual([]);
    });

    it('SETTINGS-690: a body that is not a game id is 400, and too long a body is 413', async () => {
        for (const text of ['', 'nope', '{}', '{"gameId":3}', '{"gameId":"a","path":"/"}']) {
            expect((await post(deps(), text)).status).toBe(400);
        }
        expect((await post(deps(), 'x'.repeat(5000))).status).toBe(413);
    });

    it('SETTINGS-691: a path-like id is 400 and an id with no folder is 404, in words with no path', async () => {
        put(path.join(home, 'secret.txt'), 10);
        const path400 = await post(deps(), asked('../secret.txt'));
        expect(path400.status).toBe(400);
        const none = await post(deps(), asked('nothing'));
        expect(none).toMatchObject({
            status: 404,
            body: { error: expect.not.stringContaining(home) },
        });
        expect(fs.existsSync(path.join(home, 'secret.txt'))).toBe(true);
    });

    it('SETTINGS-693: a game being built is 409 and keeps its maps', async () => {
        put(path.join(mapsDir, 'zelda', 'a.bin'), 100);
        const r = await post(deps({ begin: () => 'building' }), asked('zelda'));
        expect(r.status).toBe(409);
        expect(fs.existsSync(path.join(mapsDir, 'zelda', 'a.bin'))).toBe(true);
        expect(deleted).toEqual([]);
    });

    it('SETTINGS-694: Storage’s total drops by exactly freedBytes, and the game leaves its list', async () => {
        put(path.join(mapsDir, 'zelda', 'maps', 'a.bin'), 8000);
        put(path.join(mapsDir, 'mario', 'b.bin'), 300);
        const before = await storage();
        const r = await post(deps(), asked('zelda'));
        expect(r.status).toBe(200);
        expect(deleted).toEqual(['zelda']);
        const freed = (r.body as { freedBytes: number }).freedBytes;
        expect(freed).toBe(8000);
        const after = await storage();
        expect(before.totalBytes - after.totalBytes).toBe(freed);
        expect(after.maps).toEqual([{ gameId: 'mario', bytes: 300 }]);
    });

    it('SETTINGS-694: an answer Storage kept before the delete is forgotten by it', async () => {
        put(path.join(mapsDir, 'zelda', 'a.bin'), 5000);
        expect((await storage()).maps).toHaveLength(1);
        await post(deps(), asked('zelda'));
        expect((await storage()).maps).toEqual([]);
    });

    it('SETTINGS-694, 695: through the real plugin control, it keeps the installed code’s no and Storage reads again', async () => {
        const control = emptyPluginControl(home);
        control.setLoaded(loaded());
        const dir = path.join(control.opts.localAssetsDir, 'g');
        put(path.join(dir, 'a.bin'), 4000);
        const before = await storage(control.opts.localAssetsDir);
        const r = await post(mapsDeleteDepsOf(control), asked('g'));
        expect(r.status).toBe(200);
        expect(lastRunOf(dir)).toMatchObject({ outcome: 'cancelled', sha256: ASSET_CODE.sha256 });
        const after = await storage(control.opts.localAssetsDir);
        const freed = (r.body as { freedBytes: number }).freedBytes;
        expect(before.totalBytes - after.totalBytes).toBe(freed);
    });

    it('SETTINGS-722: maps that went but left a folder not fully removed are 200 with leftover, never 500', async () => {
        put(path.join(mapsDir, 'zelda', 'held.bin'), 5);
        put(path.join(mapsDir, 'zelda', 'a.bin'), 5);
        const real = fs.promises.unlink;
        const spy = vi.spyOn(fs.promises, 'unlink').mockImplementation(async file => {
            if (String(file).endsWith('held.bin'))
                throw Object.assign(new Error(`busy ${home}`), { code: 'EBUSY' });
            return real(file);
        });
        const lines: string[] = [];
        try {
            const r = await post(deps({ log: l => lines.push(l) }), asked('zelda'));
            expect(r.status).toBe(200);
            expect(r.body).toMatchObject({ leftover: true });
            expect(deleted).toEqual(['zelda']);
            expect(lines.join('\n')).not.toContain(home);
        } finally {
            spy.mockRestore();
        }
    });

    it('SETTINGS-690: a failure of the disk is 500 in fixed words and is logged', async () => {
        const lines: string[] = [];
        fs.writeFileSync(path.join(mapsDir, 'readme.txt'), 'x');
        const broken = deps({
            log: l => lines.push(l),
            installedCode: () => {
                throw new Error(`disk trouble at ${home}`);
            },
        });
        put(path.join(mapsDir, 'zelda', 'a.bin'), 5);
        const r = await post(broken, asked('zelda'));
        expect(r.status).toBe(500);
        expect(JSON.stringify(r.body)).not.toContain(home);
        expect(lines.join('\n')).toContain('disk trouble');
    });
});
