import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GameSlateDaemon } from '../server.js';
import { appBuildOf } from './app-build.js';

/* What a built index.html looks like, and what the page's `buildOfDocument` (web, appUpdate.test)
 * makes of the same markup: the two tests hold the same text, so the two sides spell it alike. */
const BUILT_INDEX =
    '<!doctype html><html><head>' +
    '<link rel="manifest" href="/manifest.webmanifest">' +
    '<script type="module" crossorigin src="/assets/index-Bq2.js"></script>' +
    '<link rel="modulepreload" crossorigin href="/assets/vendor-9xZ.js">' +
    '<link rel="stylesheet" crossorigin href="/assets/index-Aa1.css">' +
    '</head><body><div id="app"></div></body></html>';
const BUILT_NAME = '/assets/index-Aa1.css,/assets/index-Bq2.js,/assets/vendor-9xZ.js';

describe('appBuildOf', () => {
    it('SHELL-67: names the built /assets/ files, sorted, and nothing else', () => {
        expect(appBuildOf(BUILT_INDEX)).toBe(BUILT_NAME);
    });

    it('SHELL-67: a page naming no built files has no build', () => {
        expect(appBuildOf('<script type="module" src="/src/main.tsx"></script>')).toBe('');
    });
});

describe('GET /api/app-build on a running daemon', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-appbuild-'));
    let base = '';
    const daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
    });
    beforeAll(async () => {
        await daemon.start();
        base = `http://127.0.0.1:${daemon.port}`;
    });
    afterAll(async () => {
        await daemon.stop();
        fs.rmSync(tmp, { recursive: true, force: true });
    });

    it('SHELL-67: answers 404 where the web app is not built, so a page can tell nothing', async () => {
        expect((await fetch(`${base}/api/app-build`)).status).toBe(404);
    });

    it('SHELL-67: follows the built app as it is deployed, not the version number, and carries nothing else', async () => {
        fs.writeFileSync(path.join(tmp, 'index.html'), BUILT_INDEX);
        const first = await fetch(`${base}/api/app-build`);
        expect(first.headers.get('cache-control')).toBe('no-store');
        expect(await first.json()).toEqual({ build: BUILT_NAME });

        fs.writeFileSync(path.join(tmp, 'index.html'), BUILT_INDEX.replaceAll('Bq2', 'Zz7'));
        expect(await (await fetch(`${base}/api/app-build`)).json()).toEqual({
            build: '/assets/index-Aa1.css,/assets/index-Zz7.js,/assets/vendor-9xZ.js',
        });
    });
});
