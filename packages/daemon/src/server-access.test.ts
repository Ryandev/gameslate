import fs from 'node:fs';
import { FileGrants } from './plugins/file-grants.js';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { CROSS_ORIGIN } from './network/access.js';
import { PluginControl } from './plugins/control.js';
import { ReadingBlocks } from './attach/reading-blocks.js';
import { MabelDaemon } from './server.js';
import { PackCatalog } from './pack/pack-views.js';
import { MAX_CLIENT_FRAME_BYTES } from './http/ws-limits.js';
import { posixHost } from './game-folders/folder-host.js';

/* Who may do what (docs/architecture.md, "Honest Trust Model"): a page from another site may
 * change nothing, and the daemon answers only to its own names. Only the PC or a device it
 * paired gets anything of the player's (PAIRING-69: the refusals themselves are
 * route-levels.test.ts' and only-paired.test.ts'). */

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

function wsOpens(port: number, host: string, origin?: string): Promise<boolean> {
    return new Promise(resolve => {
        const headers = origin ? { host, origin } : { host };
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
        ws.on('open', () => {
            ws.close();
            resolve(true);
        });
        ws.on('error', () => resolve(false));
    });
}

/** Whether a screen that sends nothing is greeted (`hello`) before it closes. */
function greeted(port: number): Promise<boolean> {
    return new Promise(resolve => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        ws.on('message', (raw: Buffer) => {
            if (JSON.parse(raw.toString('utf8')).type === 'hello') {
                ws.close();
                resolve(true);
            }
        });
        ws.on('close', () => resolve(false));
        ws.on('error', () => resolve(false));
    });
}

type Reply = {
    type: string;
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

/** Opens a screen, sends each of `first` (an old app's `auth`), then `change`, and returns the
 * daemon's errors and ui:* answers up to the one of type `until`. */
function sendChange(
    port: number,
    first: readonly object[],
    change: object,
    until: string,
): Promise<Reply[]> {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        const replies: Reply[] = [];
        ws.on('open', () => {
            for (const msg of first) ws.send(JSON.stringify(msg));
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

function startDaemon() {
    /* pins may name only a game a pack provides (NETWORK-24): these tests mark pins in 'g' */
    vi.spyOn(PackCatalog.prototype, 'provides').mockImplementation(id => id === 'g');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-access-'));
    const daemon = new MabelDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
        extraHosts: ['pc.lan'],
    });
    daemon.setPluginControl(
        new PluginControl({
            gameFolders: () => ({
                home: tmp,
                folders: [],
                steamLibraries: [],
                never: [],
                dropped: [],
                homePath: tmp,
                host: posixHost,
                buildFoldersProblem: null,
            }),
            refreshFolders: () => Promise.resolve(),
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
                byGame: new Map(),
            },
            consent: daemon.consent,
            blocks: new ReadingBlocks(tmp, () => {}),
            reading: () => ({ records: [], activeGame: null }),
            fileGrants: new FileGrants(tmp, () => {}),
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

describe('this computer, and any screen for pins', () => {
    const d = startDaemon();
    beforeAll(() => d.start());
    afterAll(() => d.stop());

    it('PAIRING-10: this computer reads the plugin list and gets the live state with no key', async () => {
        expect((await request(d.port, { path: '/api/plugins' })).status).toBe(200);
        expect(await greeted(d.port)).toBe(true);
    });

    it('PAIRING-10: this computer makes a change only a paired device may, with no key', async () => {
        const res = await request(d.port, { method: 'POST', path: '/api/jobs/cancel' });
        expect(res.status).toBe(200);
    });

    it('PAIRING-16: marks a pin done over the WebSocket with no key, and every screen is told', async () => {
        expect(await sendChange(d.port, [], PIN_DONE, 'ui:completedPins')).toEqual([
            expect.objectContaining({ type: 'ui:completedPins', completedPins: { g: ['k'] } }),
        ]);
    });

    it('PAIRING-16: sets the spotlight and adds a custom pin with no key', async () => {
        const spotlight = { type: 'spotlight', landmarkId: 'l1' };
        expect(await sendChange(d.port, [], spotlight, 'ui:spotlight')).toEqual([
            expect.objectContaining({ type: 'ui:spotlight', target: { landmarkId: 'l1' } }),
        ]);
        const upsert = { type: 'pin:custom:upsert', gameId: 'g', pin: CUSTOM_PIN };
        const replies = await sendChange(d.port, [], upsert, 'ui:customPins');
        expect(replies).toEqual([
            expect.objectContaining({ customPins: { g: [expect.objectContaining({ id: 'p1' })] } }),
        ]);
    });

    /* a tab left open across the update still sends its token first (phones keep the old app) */
    it("PAIRING-23: takes an old app's auth message without a word, and its change after it", async () => {
        const oldAuth = { type: 'auth', token: 'abc123abc123', lastSessionId: 's', lastSeq: 3 };
        const done = { ...PIN_DONE, pinKey: 'old-app' };
        expect(await sendChange(d.port, [oldAuth], done, 'ui:completedPins')).toEqual([
            expect.objectContaining({ completedPins: { g: expect.arrayContaining(['old-app']) } }),
        ]);
    });
});

/* The Origin check stays without the token: it is what stops a website in the player's own
 * browser posting to the PC (access.ts `fromOwnPage`). */
describe('a page from another site', () => {
    const d = startDaemon();
    beforeAll(() => d.start());
    afterAll(() => d.stop());

    it('may not make a change over HTTP', async () => {
        const res = await request(d.port, {
            method: 'POST',
            path: '/api/jobs/cancel',
            headers: { origin: 'http://evil.example' },
        });
        expect(res.status).toBe(403);
        expect(JSON.parse(res.body)).toEqual({ error: CROSS_ORIGIN });
    });

    it('may not open the live socket', async () => {
        const host = `127.0.0.1:${d.port}`;
        expect(await wsOpens(d.port, host, 'http://evil.example')).toBe(false);
        expect(await wsOpens(d.port, host, 'not a url')).toBe(false);
    });

    it("while Mabel's own page may", async () => {
        const own = `http://127.0.0.1:${d.port}`;
        const res = await request(d.port, {
            method: 'POST',
            path: '/api/jobs/cancel',
            headers: { origin: own },
        });
        expect(res.status).toBe(200);
        expect(await wsOpens(d.port, `127.0.0.1:${d.port}`, own)).toBe(true);
    });
});

/** After its welcome, a screen sends a pin change padded to `bytes`: the close code, or 'open'
 * when the daemon read it (and answered with the new pins) and kept the screen. */
function sendFrame(port: number, bytes: number): Promise<number | 'open'> {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        ws.on('message', (raw: Buffer) => {
            const type: unknown = JSON.parse(raw.toString('utf8')).type;
            if (type === 'hello') {
                const change = JSON.stringify(PIN_DONE);
                ws.send(change + ' '.repeat(Math.max(0, bytes - change.length)));
            } else if (type === 'ui:completedPins') {
                ws.close();
                resolve('open');
            }
        });
        ws.on('close', code => resolve(code));
        ws.on('error', reject);
    });
}

/* Frames are parsed from any LAN device: ws's default 100 MiB let one grow the
 * daemon by its size (security audit 2026-12-12, L3). */
describe('the largest frame a screen may send', () => {
    const d = startDaemon();
    beforeAll(() => d.start());
    afterAll(() => d.stop());

    it('NETWORK-19: closes a screen that sends more, as too big (1009)', async () => {
        expect(await sendFrame(d.port, MAX_CLIENT_FRAME_BYTES + 1)).toBe(1009);
    });

    it('NETWORK-19: takes a frame at the limit', async () => {
        expect(await sendFrame(d.port, MAX_CLIENT_FRAME_BYTES)).toBe('open');
    });
});

describe('the Host allowlist', () => {
    const d = startDaemon();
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
        expect(res.body).toMatch(/MABEL_ALLOWED_HOSTS/);
        expect(await wsOpens(d.port, `evil.example:${d.port}`)).toBe(false);
    });

    it.each([
        ['localhost'],
        ['127.0.0.1'],
        [machine],
        [`${machine}.local`],
        [`mabel-${machine}.local`],
        ['pc.lan'],
    ])('answers to %s', async host => {
        /* /api/ping is open to any device; the live socket only to the PC, whose Host is a
         * loopback name: another name on loopback http is an unpaired device (PAIRING-10, 69) */
        const res = await request(d.port, { path: '/api/ping', host: `${host}:${d.port}` });
        expect(res.status).toBe(200);
        const thePc = host === 'localhost' || host === '127.0.0.1';
        expect(await wsOpens(d.port, `${host}:${d.port}`)).toBe(thePc);
    });

    it("answers to this machine's LAN addresses", async () => {
        const lan = Object.values(os.networkInterfaces())
            .flatMap(a => a ?? [])
            .find(a => a.family === 'IPv4' && !a.internal)?.address;
        if (!lan) return;
        const res = await request(d.port, { path: '/api/ping', host: `${lan}:${d.port}` });
        expect(res.status).toBe(200);
    });
});
