import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { StorageResponseSchema } from '@gameslate/sdk';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findRoute } from './routes.js';
import { storageRoutes } from './storage-routes.js';

/* Settings → Storage's route (SETTINGS-413): sizes and plain game ids, for the paired. */

let home = '';
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-storage-'));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const put = (file: string, bytes: number) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.alloc(bytes));
};

function ask(routes: ReturnType<typeof storageRoutes>) {
    const found = findRoute(routes, 'GET', '/api/storage');
    expect(found).toBeDefined();
    const out: { status: number; body: string } = { status: 0, body: '' };
    const res = {
        writeHead: (status: number) => {
            out.status = status;
        },
        end: (body: string) => {
            out.body = body;
        },
    };
    // a stand-in response holding only what the route calls
    found?.route.handle({} as http.IncomingMessage, res as unknown as http.ServerResponse, '');
    return { who: found?.route.who, ...out };
}

describe('storageRoutes', () => {
    it('SETTINGS-413: only a paired device or the PC may ask, and nothing else is routed', () => {
        const routes = storageRoutes({ home, localAssetsDir: undefined });
        expect(routes.map(r => [r.method, r.path, r.who])).toEqual([
            ['GET', '/api/storage', 'paired'],
        ]);
    });

    it('SETTINGS-411, 412: the total counts GameSlate’s folders, the maps list is largest first with ids and bytes only', () => {
        const assets = path.join(home, '.local', 'share', 'gameslate', 'local-assets');
        put(path.join(assets, 'small', 'a.png'), 100);
        put(path.join(assets, 'big', 'maps', 'b.svg'), 5000);
        put(path.join(assets, 'empty', 'x'), 0);
        put(path.join(home, '.config', 'gameslate', 'notes.json'), 40);
        /* never counted: the player's own games */
        put(path.join(home, 'Games', 'rom.bin'), 99_999);
        const answer = ask(storageRoutes({ home, localAssetsDir: assets }));
        expect(answer.status).toBe(200);
        const body = StorageResponseSchema.parse(JSON.parse(answer.body));
        expect(body).toEqual({
            totalBytes: 5140,
            maps: [
                { gameId: 'big', bytes: 5000 },
                { gameId: 'small', bytes: 100 },
            ],
        });
    });

    it('SETTINGS-413: a folder that is no plain game id is counted but never named, and a link leads nowhere', () => {
        const assets = path.join(home, '.local', 'share', 'gameslate', 'local-assets');
        put(path.join(assets, 'ok', 'a'), 10);
        put(path.join(assets, 'has space', 'a'), 20);
        put(path.join(assets, '.hidden', 'a'), 30);
        const outside = path.join(home, 'outside');
        put(path.join(outside, 'big'), 7000);
        fs.symlinkSync(outside, path.join(assets, 'link'));
        const body = StorageResponseSchema.parse(
            JSON.parse(ask(storageRoutes({ home, localAssetsDir: assets })).body),
        );
        expect(body.maps).toEqual([{ gameId: 'ok', bytes: 10 }]);
        expect(body.totalBytes).toBe(60);
        expect(JSON.stringify(body)).not.toContain('space');
        expect(JSON.stringify(body)).not.toContain(home);
    });

    it('SETTINGS-411: a maps folder an environment setting moved outside the data folders is counted too', () => {
        const assets = path.join(home, 'elsewhere', 'maps');
        put(path.join(assets, 'game', 'a'), 300);
        put(path.join(home, '.config', 'gameslate', 'n'), 5);
        const body = StorageResponseSchema.parse(
            JSON.parse(ask(storageRoutes({ home, localAssetsDir: assets })).body),
        );
        expect(body).toEqual({ totalBytes: 305, maps: [{ gameId: 'game', bytes: 300 }] });
    });

    it('SETTINGS-412: with no map builds folder the list is empty', () => {
        const body = StorageResponseSchema.parse(
            JSON.parse(ask(storageRoutes({ home, localAssetsDir: undefined })).body),
        );
        expect(body).toEqual({ totalBytes: 0, maps: [] });
    });
});
