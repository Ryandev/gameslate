import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { StorageResponseSchema } from '@gameslate/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findRoute } from './routes.js';
import { STORAGE_KEEP_MS, storageRoutes, type StorageDeps } from './storage-routes.js';

/* Settings → Storage's route (SETTINGS-413): sizes and plain game ids, for the paired. */

let home = '';
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-storage-'));
});
afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(home, { recursive: true, force: true });
});

const put = (file: string, bytes: number) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.alloc(bytes));
};

function ask(deps: StorageDeps, headers: http.IncomingHttpHeaders = {}) {
    const found = findRoute(storageRoutes(deps), 'GET', '/api/storage');
    expect(found).toBeDefined();
    return new Promise<{ who: string | undefined; status: number; body: string }>(resolve => {
        const out = { who: found?.route.who, status: 0, body: '' };
        const res = {
            writeHead: (status: number) => {
                out.status = status;
            },
            end: (body: string) => {
                out.body = body;
                resolve(out);
            },
        };
        // stand-ins holding only what the route reads
        const req = { headers, socket: {} } as unknown as http.IncomingMessage;
        found?.route.handle(req, res as unknown as http.ServerResponse, '');
    });
}

const answerOf = async (deps: StorageDeps) =>
    StorageResponseSchema.parse(JSON.parse((await ask(deps)).body));

describe('storageRoutes', () => {
    it('SETTINGS-413: only a paired device or the PC may ask, and nothing else is routed', () => {
        const routes = storageRoutes({ home, localAssetsDir: undefined });
        expect(routes.map(r => [r.method, r.path, r.who])).toEqual([
            ['GET', '/api/storage', 'paired'],
        ]);
    });

    it('SETTINGS-413: a request from another site’s page is refused before any folder is read', async () => {
        const spy = vi.spyOn(fs.promises, 'readdir');
        const answer = await ask(
            { home, localAssetsDir: undefined },
            { origin: 'https://evil.example', host: '192.168.1.250:4000' },
        );
        expect(answer.status).toBe(403);
        expect(spy).not.toHaveBeenCalled();
    });

    it('SETTINGS-411, 412: the total counts GameSlate’s folders, the maps list is largest first with ids and bytes only', async () => {
        const assets = path.join(home, '.local', 'share', 'gameslate', 'local-assets');
        put(path.join(assets, 'small', 'a.png'), 100);
        put(path.join(assets, 'big', 'maps', 'b.svg'), 5000);
        put(path.join(assets, 'empty', 'x'), 0);
        put(path.join(home, '.config', 'gameslate', 'notes.json'), 40);
        /* never counted: the player's own games */
        put(path.join(home, 'Games', 'rom.bin'), 99_999);
        const answer = await ask({ home, localAssetsDir: assets });
        expect(answer.status).toBe(200);
        expect(StorageResponseSchema.parse(JSON.parse(answer.body))).toEqual({
            totalBytes: 5140,
            maps: [
                { gameId: 'big', bytes: 5000 },
                { gameId: 'small', bytes: 100 },
            ],
        });
    });

    it('SETTINGS-413: a folder that is no plain game id is counted but never named, and a link leads nowhere', async () => {
        const assets = path.join(home, '.local', 'share', 'gameslate', 'local-assets');
        put(path.join(assets, 'ok', 'a'), 10);
        put(path.join(assets, 'has space', 'a'), 20);
        put(path.join(assets, '.hidden', 'a'), 30);
        const outside = path.join(home, 'outside');
        put(path.join(outside, 'big'), 7000);
        fs.symlinkSync(outside, path.join(assets, 'link'));
        const body = await answerOf({ home, localAssetsDir: assets });
        expect(body.maps).toEqual([{ gameId: 'ok', bytes: 10 }]);
        expect(body.totalBytes).toBe(60);
        expect(JSON.stringify(body)).not.toContain('space');
        expect(JSON.stringify(body)).not.toContain(home);
    });

    it('SETTINGS-411: a maps folder an environment setting moved outside the data folders is counted too', async () => {
        const assets = path.join(home, 'elsewhere', 'maps');
        put(path.join(assets, 'game', 'a'), 300);
        put(path.join(home, '.config', 'gameslate', 'n'), 5);
        expect(await answerOf({ home, localAssetsDir: assets })).toEqual({
            totalBytes: 305,
            maps: [{ gameId: 'game', bytes: 300 }],
        });
    });

    it('SETTINGS-412: with no map builds folder the list is empty', async () => {
        expect(await answerOf({ home, localAssetsDir: undefined })).toEqual({
            totalBytes: 0,
            maps: [],
        });
    });

    it('SETTINGS-411: a 3D map’s pictures hard-linked to their atlas count once, in the game and in the total', async () => {
        const assets = path.join(home, '.local', 'share', 'gameslate', 'local-assets');
        const atlas = path.join(assets, 'g', 'atlas.png');
        put(atlas, 1000);
        for (let i = 0; i < 20; i++) fs.linkSync(atlas, path.join(assets, 'g', `m${i}.png`));
        expect(await answerOf({ home, localAssetsDir: assets })).toEqual({
            totalBytes: 1000,
            maps: [{ gameId: 'g', bytes: 1000 }],
        });
    });

    it('SETTINGS-413: a build renaming files under the walk doesn’t fail the page', async () => {
        const assets = path.join(home, '.local', 'share', 'gameslate', 'local-assets');
        put(path.join(assets, 'g', 'keep'), 10);
        put(path.join(assets, 'g', 'x.tmp'), 90);
        const real = fs.promises.lstat.bind(fs.promises);
        vi.spyOn(fs.promises, 'lstat').mockImplementation((file, opts) => {
            if (String(file).endsWith('x.tmp')) fs.rmSync(String(file));
            return real(file, opts);
        });
        const answer = await ask({ home, localAssetsDir: assets });
        expect(answer.status).toBe(200);
        expect(JSON.parse(answer.body)).toEqual({
            totalBytes: 10,
            maps: [{ gameId: 'g', bytes: 10 }],
        });
    });

    it('SETTINGS-413: a read that fails answers 500 in fixed words, naming no path, and the next ask walks again', async () => {
        const assets = path.join(home, 'secret-folder', 'maps');
        put(path.join(assets, 'g', 'a'), 10);
        vi.spyOn(fs.promises, 'readdir').mockImplementationOnce(() =>
            Promise.reject(Object.assign(new Error(`EACCES: ${assets}`), { code: 'EACCES' })),
        );
        const failed = await ask({ home, localAssetsDir: assets });
        expect(failed.status).toBe(500);
        expect(failed.body).toBe(JSON.stringify({ error: "the PC couldn't read its own folders" }));
        expect((await ask({ home, localAssetsDir: assets })).status).toBe(200);
    });

    it('SETTINGS-413: asks within a short while share one walk, and a later ask walks again (injected clock)', async () => {
        const assets = path.join(home, 'elsewhere', 'maps');
        put(path.join(assets, 'g', 'a'), 10);
        let clock = 1000;
        const deps = { home, localAssetsDir: assets, now: () => clock };
        const spy = vi.spyOn(fs.promises, 'readdir');
        const [first, second] = await Promise.all([ask(deps), ask(deps)]);
        const walked = spy.mock.calls.length;
        expect(first.body).toBe(second.body);
        put(path.join(assets, 'g', 'b'), 5);
        expect((await answerOf(deps)).totalBytes).toBe(10);
        expect(spy.mock.calls.length).toBe(walked);
        clock += STORAGE_KEEP_MS;
        expect((await answerOf(deps)).totalBytes).toBe(15);
        expect(spy.mock.calls.length).toBeGreaterThan(walked);
    });

    it('SETTINGS-413: with the real clock too, a second ask at once is the kept answer', async () => {
        const assets = path.join(home, 'elsewhere', 'maps');
        put(path.join(assets, 'g', 'a'), 10);
        const deps = { home, localAssetsDir: assets };
        expect((await answerOf(deps)).totalBytes).toBe(10);
        put(path.join(assets, 'g', 'b'), 5);
        expect((await answerOf(deps)).totalBytes).toBe(10);
    });

    it('SETTINGS-413: the walk is asynchronous: other work runs while it is under way', async () => {
        const assets = path.join(home, 'elsewhere', 'maps');
        for (let i = 0; i < 50; i++) put(path.join(assets, 'g', `f${i}`), 1);
        let ticks = 0;
        let running = true;
        const spin = () => {
            if (!running) return;
            ticks++;
            setImmediate(spin);
        };
        setImmediate(spin);
        try {
            await ask({ home, localAssetsDir: assets });
        } finally {
            running = false;
        }
        expect(ticks).toBeGreaterThan(5);
    });
});
