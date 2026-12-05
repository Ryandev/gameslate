import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { NOT_PAIRED } from './install/install-routes.js';
import { PluginControl } from './plugin-control.js';
import { PluginSettings } from './plugin-settings.js';
import { GameSlateDaemon, type TokenScope } from './server.js';

/* Who may do what: the pairing token guards every change (installing a plugin runs its code)
 * whatever GAMESLATE_REQUIRE_TOKEN says, and the daemon answers only to its own names. */

const TOKEN = 'abc123abc123';

/** A request with a Host header of our choosing (fetch won't let a test set one). */
function request(
    port: number,
    opts: { method?: string; path: string; host?: string; headers?: Record<string, string> },
): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: '127.0.0.1',
                port,
                method: opts.method ?? 'GET',
                path: opts.path,
                headers: { host: opts.host ?? `127.0.0.1:${port}`, ...opts.headers },
            },
            res => {
                let body = '';
                res.on('data', (c: Buffer) => (body += c.toString('utf8')));
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
            },
        );
        req.on('error', reject);
        req.end(opts.method === 'POST' ? '{}' : undefined);
    });
}

function wsOpens(port: number, host: string): Promise<boolean> {
    return new Promise(resolve => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { host } });
        ws.on('open', () => {
            ws.close();
            resolve(true);
        });
        ws.on('error', () => resolve(false));
    });
}

/** Whether a screen that sends no token is greeted (`hello`) rather than asked for one. */
function greetedWithoutToken(port: number): Promise<boolean> {
    return new Promise(resolve => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        ws.on('message', (raw: Buffer) => {
            const type: unknown = JSON.parse(raw.toString('utf8')).type;
            if (type === 'hello' || type === 'error') {
                ws.close();
                resolve(type === 'hello');
            }
        });
        ws.on('error', () => resolve(false));
    });
}

function startDaemon(token: string | null, scope: TokenScope) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-access-'));
    const port = 17310 + Math.floor(Math.random() * 1500);
    const daemon = new GameSlateDaemon(
        {
            port,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: path.join(tmp, 's.sock'),
            extraHosts: ['pc.lan'],
        },
        token,
        scope,
    );
    daemon.setPluginControl(
        new PluginControl({
            loaded: {
                plugins: [],
                packs: [],
                sources: [],
                assets: new Map(),
                registry: new Map(),
                hidden: [],
            },
            settings: new PluginSettings(tmp),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(tmp, 'local-assets'),
            downloads: { fileFor: () => Promise.reject(new Error('no downloads here')) },
            onLiveSources: () => {},
            onAssetsUpdated: () => {},
            log: () => {},
            startAssetJob: () => ({ done: new Promise(() => {}), cancel: () => {} }),
        }),
    );
    return {
        port,
        start: () => daemon.start(),
        stop: async () => {
            await daemon.stop();
            fs.rmSync(tmp, { recursive: true, force: true });
        },
    };
}

describe('the pairing token, when it guards only changes', () => {
    const d = startDaemon(TOKEN, 'changes');
    beforeAll(() => d.start());
    afterAll(() => d.stop());

    /* Review fix: the token was on only with GAMESLATE_REQUIRE_TOKEN=1, which nothing set, so any
     * device on the LAN could install a plugin (and run its extract module) */
    it('refuses a change without the token', async () => {
        const res = await request(d.port, { method: 'POST', path: '/api/jobs/cancel' });
        expect(res.status).toBe(403);
        expect(JSON.parse(res.body)).toEqual({ error: NOT_PAIRED });
        const wrong = await request(d.port, {
            method: 'POST',
            path: '/api/jobs/cancel',
            headers: { 'x-gameslate-token': 'abc123abc124' },
        });
        expect(wrong.status).toBe(403);
    });

    it('allows a change with it', async () => {
        const res = await request(d.port, {
            method: 'POST',
            path: '/api/jobs/cancel',
            headers: { 'x-gameslate-token': TOKEN },
        });
        expect(res.status).toBe(200);
    });

    it("guards the server's LLM, but not reading", async () => {
        const llm = await request(d.port, { method: 'POST', path: '/api/llm/stream' });
        expect(llm.status).toBe(403);
        expect((await request(d.port, { path: '/api/plugins' })).status).toBe(200);
        expect((await request(d.port, { path: '/api/llm/quota' })).status).toBe(200);
        expect(await greetedWithoutToken(d.port)).toBe(true);
    });
});

describe('the pairing token, when it guards everything', () => {
    const d = startDaemon(TOKEN, 'everything');
    beforeAll(() => d.start());
    afterAll(() => d.stop());

    it('guards reading as well as changes', async () => {
        expect((await request(d.port, { path: '/api/llm/quota' })).status).toBe(403);
        const quota = await request(d.port, {
            path: '/api/llm/quota',
            headers: { 'x-gameslate-token': TOKEN },
        });
        expect(quota.status).toBe(200);
        const change = await request(d.port, { method: 'POST', path: '/api/jobs/cancel' });
        expect(change.status).toBe(403);
    });

    it('asks a screen for the token before greeting it', async () => {
        expect(await greetedWithoutToken(d.port)).toBe(false);
    }, 10_000);
});

describe('a daemon with no token', () => {
    const d = startDaemon(null, 'changes');
    beforeAll(() => d.start());
    afterAll(() => d.stop());

    it('refuses every change outright', async () => {
        const res = await request(d.port, {
            method: 'POST',
            path: '/api/jobs/cancel',
            headers: { 'x-gameslate-token': '' },
        });
        expect(res.status).toBe(403);
    });
});

describe('the Host allowlist', () => {
    const d = startDaemon(TOKEN, 'changes');
    beforeAll(() => d.start());
    afterAll(() => d.stop());
    const machine = os
        .hostname()
        .replace(/[^a-zA-Z0-9-]/g, '-')
        .toLowerCase();

    /* Review fix: only Origin was compared with Host, which a DNS-rebinding page satisfies */
    it('refuses a name that is not this machine, over HTTP and WebSocket', async () => {
        const res = await request(d.port, { path: '/api/plugins', host: `evil.example:${d.port}` });
        expect(res.status).toBe(403);
        expect(res.body).toMatch(/GAMESLATE_ALLOWED_HOSTS/);
        expect(await wsOpens(d.port, `evil.example:${d.port}`)).toBe(false);
    });

    it.each([
        ['localhost'],
        ['127.0.0.1'],
        [machine],
        [`${machine}.local`],
        [`gameslate-${machine}.local`],
        ['pc.lan'],
    ])('answers to %s', async host => {
        const res = await request(d.port, { path: '/api/plugins', host: `${host}:${d.port}` });
        expect(res.status).toBe(200);
        expect(await wsOpens(d.port, `${host}:${d.port}`)).toBe(true);
    });

    it("answers to this machine's LAN addresses", async () => {
        const lan = Object.values(os.networkInterfaces())
            .flatMap(a => a ?? [])
            .find(a => a.family === 'IPv4' && !a.internal)?.address;
        if (!lan) return;
        const res = await request(d.port, { path: '/api/plugins', host: `${lan}:${d.port}` });
        expect(res.status).toBe(200);
    });
});
