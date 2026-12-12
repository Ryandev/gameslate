import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { NOT_PAIRED } from './install/install-routes.js';
import { PluginControl } from './plugin-control.js';
import { PluginSettings } from './plugin-settings.js';
import {
    changesSharedState,
    GameSlateDaemon,
    MAX_CLIENT_FRAME_BYTES,
    type TokenScope,
} from './server.js';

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

type Reply = {
    type: string;
    code?: string;
    message?: string;
    completedPins?: unknown;
    customPins?: unknown;
    target?: unknown;
    trail?: unknown;
};

const PIN_DONE = { type: 'pin:done', gameId: 'g', pinKey: 'k', done: true } as const;
const CUSTOM_PIN = {
    id: 'p1',
    locationId: 'here',
    layerId: 'f1',
    u: 0,
    v: 0,
    world: [0, 0, 0] as [number, number, number],
    label: 'Mine',
    createdAt: 0,
};

/** Opens a screen, sends `auth` with each of `tokens` in turn, then `change`, and returns the
 * daemon's errors and ui:* answers up to the one of type `until`. */
function sendChange(
    port: number,
    tokens: readonly string[],
    change: object,
    until: string,
): Promise<Reply[]> {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        const replies: Reply[] = [];
        ws.on('open', () => {
            for (const token of tokens) ws.send(JSON.stringify({ type: 'auth', token }));
            ws.send(JSON.stringify(change));
        });
        ws.on('message', (raw: Buffer) => {
            const reply = JSON.parse(raw.toString('utf8')) as Reply;
            if (reply.type !== 'error' && !reply.type.startsWith('ui:')) return;
            replies.push(reply);
            if (reply.type === until) {
                ws.close();
                resolve([...replies]);
            }
        });
        ws.on('error', reject);
    });
}

/** Marks a pin done (after `auth` with `token`, unless undefined): the daemon's answers. */
const markPinDone = (port: number, token: string | undefined): Promise<Reply[]> =>
    sendChange(port, token === undefined ? [] : [token], PIN_DONE, 'ui:completedPins');

function startDaemon(token: string | null, scope: TokenScope) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-access-'));
    const daemon = new GameSlateDaemon(
        {
            port: 0,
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
                registryManifests: new Map(),
                hidden: [],
                refused: [],
                sandboxes: new Map(),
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
        /* the port the system gave (port 0): read once started */
        get port() {
            return daemon.port;
        },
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

    it('does not guard reading', async () => {
        expect((await request(d.port, { path: '/api/plugins' })).status).toBe(200);
        expect(await greetedWithoutToken(d.port)).toBe(true);
    });
});

/* Review fix: pins and custom pins changed over the WebSocket without the token, unlike HTTP */
describe('changes over the WebSocket, when the token guards only changes', () => {
    const d = startDaemon(TOKEN, 'changes');
    beforeAll(() => d.start());
    afterAll(() => d.stop());

    it('refuses a screen without the token, saying how to pair, and puts its pins back', async () => {
        expect(await markPinDone(d.port, undefined)).toEqual([
            { type: 'error', code: 'not_paired', message: NOT_PAIRED },
            expect.objectContaining({ type: 'ui:completedPins', completedPins: {} }),
        ]);
    });

    it('refuses a wrong token the same way, without closing the screen', async () => {
        const replies = await markPinDone(d.port, 'abc123abc124');
        expect(replies[0]).toMatchObject({ code: 'not_paired' });
        expect(replies[1]).toMatchObject({ completedPins: {} });
    });

    it('accepts the change from a paired screen', async () => {
        expect(await markPinDone(d.port, TOKEN)).toEqual([
            expect.objectContaining({ type: 'ui:completedPins', completedPins: { g: ['k'] } }),
        ]);
    });

    it('refuses an unpaired spotlight, putting back the shared one', async () => {
        const spotlight = { type: 'spotlight', landmarkId: 'l1' };
        expect(await sendChange(d.port, [], spotlight, 'ui:spotlight')).toEqual([
            { type: 'error', code: 'not_paired', message: NOT_PAIRED },
            expect.objectContaining({ type: 'ui:spotlight', target: null }),
        ]);
        const trail = { type: 'trail', trail: null };
        expect(await sendChange(d.port, [], trail, 'ui:trail')).toEqual([
            expect.objectContaining({ code: 'not_paired' }),
            expect.objectContaining({ type: 'ui:trail', trail: null }),
        ]);
    });

    it('refuses an unpaired custom pin, putting back the saved ones', async () => {
        const upsert = { type: 'pin:custom:upsert', gameId: 'g', pin: CUSTOM_PIN };
        const replies = await sendChange(d.port, [], upsert, 'ui:customPins');
        expect(replies[0]).toMatchObject({ code: 'not_paired' });
        expect(replies.at(-1)).toMatchObject({ type: 'ui:customPins', customPins: {} });
    });

    it('unpairs a screen that sends a wrong token after the right one', async () => {
        const replies = await sendChange(
            d.port,
            [TOKEN, 'abc123abc124'],
            PIN_DONE,
            'ui:completedPins',
        );
        expect(replies[0]).toMatchObject({ code: 'not_paired' });
    });

    it.each([
        [PIN_DONE],
        [{ type: 'pin:custom:upsert', gameId: 'g', pin: CUSTOM_PIN }],
        [{ type: 'pin:resetGame', gameId: 'g' }],
        [{ type: 'pin:custom:delete', gameId: 'g', pinId: 'p' }],
        [{ type: 'spotlight', clear: true }],
        [{ type: 'trail', trail: null }],
    ] as const)('counts %o as a change', msg => {
        expect(changesSharedState(msg)).toBe(true);
    });

    it('lets an unpaired screen ask for a resync', () => {
        expect(changesSharedState({ type: 'resync' })).toBe(false);
    });
});

/** After its welcome, an unpaired screen sends a pin change padded to `bytes`: the close code,
 * or 'open' when the daemon read it (and refused it, unpaired) and kept the screen. */
function sendFrame(port: number, bytes: number): Promise<number | 'open'> {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        ws.on('message', (raw: Buffer) => {
            const type: unknown = JSON.parse(raw.toString('utf8')).type;
            if (type === 'hello') {
                const change = JSON.stringify(PIN_DONE);
                ws.send(change + ' '.repeat(Math.max(0, bytes - change.length)));
            } else if (type === 'error') {
                ws.close();
                resolve('open');
            }
        });
        ws.on('close', code => resolve(code));
        ws.on('error', reject);
    });
}

/* Frames are parsed before auth, from any LAN device: ws's default 100 MiB let one grow the
 * daemon by its size (security audit 2026-12-12, L3). */
describe('the largest frame a screen may send', () => {
    const d = startDaemon(TOKEN, 'changes');
    beforeAll(() => d.start());
    afterAll(() => d.stop());

    it('closes a screen that sends more, as too big (1009)', async () => {
        expect(await sendFrame(d.port, MAX_CLIENT_FRAME_BYTES + 1)).toBe(1009);
    });

    it('takes a frame at the limit', async () => {
        expect(await sendFrame(d.port, MAX_CLIENT_FRAME_BYTES)).toBe('open');
    });
});

describe('the pairing token, when it guards everything', () => {
    const d = startDaemon(TOKEN, 'everything');
    beforeAll(() => d.start());
    afterAll(() => d.stop());

    it('guards changes', async () => {
        const change = await request(d.port, { method: 'POST', path: '/api/jobs/cancel' });
        expect(change.status).toBe(403);
    });

    it('asks a screen for the token before greeting it', async () => {
        expect(await greetedWithoutToken(d.port)).toBe(false);
    }, 10_000);

    /* as access.ts's TokenScope says: the reads hold nothing private */
    it('leaves the HTTP reads open', async () => {
        expect((await request(d.port, { path: '/api/plugins' })).status).toBe(200);
    });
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

    it('refuses every change over the WebSocket', async () => {
        const replies = await markPinDone(d.port, '');
        expect(replies[0]).toMatchObject({ code: 'not_paired' });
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
