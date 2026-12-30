import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { z } from 'zod';
import { guard } from '@gameslate/sdk';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GameSlateDaemon } from '../server.js';
import { ONLY_PAIRED, refusalFor } from '../pairing/pairing.js';
import { routesFor } from './http-routes.js';

/*
 * Only a paired device gets in (PAIRING-69, 70, 73, 74, docs/specs/only-paired.md), against a
 * running daemon with other devices let in: the three ways in (https, plain http from the
 * network, plain http on loopback that is not the PC), over HTTP and the WebSocket. A connection to
 * this machine's own network address comes from that address, not loopback: the test's phone.
 */

/* Not a budget: two RSA 2048 keys are made at the start, which takes seconds on a loaded machine. */
const START_TIMEOUT_MS = 60_000;
const HTTPS_NAME = 'gamingpc.local';
const IPAD =
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 Version/16.6 Safari/604.1';
const ANDROID =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36';
const GUIDE_SITE = 'https://www.ign.com';
const NO_COOKIE = '__Host-gameslate-device=not-a-device-secret';

function networkAddress(): string {
    for (const addrs of Object.values(os.networkInterfaces()))
        for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
    throw new Error('these tests need a network address on this machine (none is up)');
}
const LAN = networkAddress();

type Answer = { status: number; headers: http.IncomingHttpHeaders; body: string };
interface Ask {
    path: string;
    method?: string;
    headers?: Record<string, string>;
    body?: object;
}
const json = (a: Answer): unknown => JSON.parse(a.body);
const cookieOf = (a: Answer) => a.headers['set-cookie']?.[0]?.split(';')[0] ?? '';

function collect(resolve: (a: Answer) => void) {
    return (res: http.IncomingMessage) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
            resolve({
                status: res.statusCode ?? 0,
                headers: res.headers,
                body: Buffer.concat(chunks).toString(),
            }),
        );
    };
}

async function startDaemon() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-only-paired-'));
    fs.writeFileSync(
        path.join(dir, 'index.html'),
        '<!doctype html><html><head></head><p>the app</p></html>',
    );
    const daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: dir,
        configDir: dir,
        ipcSocketPath: null,
        network: { saved: true, fixed: false },
        startMdns: () => () => undefined,
        pcNames: () => Promise.resolve({ httpsName: HTTPS_NAME, ip: LAN }),
        guideFetch: () => Promise.resolve(new Response('ok')),
    });
    await daemon.start();
    const port = daemon.port;
    const ca = fs.readFileSync(path.join(dir, 'tls', 'authority.pem'), 'utf8');
    const methodOf = (ask: Ask) => ask.method ?? (ask.body === undefined ? 'GET' : 'POST');
    const bodyOf = (ask: Ask) => (ask.body === undefined ? undefined : JSON.stringify(ask.body));
    const headersOf = (ask: Ask, host: string, extra: Record<string, string> = {}) => ({
        host,
        'content-type': 'application/json',
        ...extra,
        ...ask.headers,
    });
    return {
        dir,
        daemon,
        port,
        /** the PC's own page: plain http on loopback, `localhost` by default; a proxy header or
         * another Host makes it a request that is not the PC (PAIRING-10) */
        onLoopback: (ask: Ask, host = `localhost:${port}`) =>
            new Promise<Answer>((resolve, reject) => {
                const options = {
                    host: '127.0.0.1',
                    port,
                    method: methodOf(ask),
                    path: ask.path,
                    agent: false,
                    headers: headersOf(ask, host),
                };
                http.request(options, collect(resolve)).on('error', reject).end(bodyOf(ask));
            }),
        /** a device on the network over https by the one name */
        overHttps: (
            ask: Ask,
            cookie?: string,
            userAgent = IPAD,
            agent: https.Agent | false = false,
        ) =>
            new Promise<Answer>((resolve, reject) => {
                const options = {
                    host: LAN,
                    servername: HTTPS_NAME,
                    port,
                    ca,
                    agent,
                    method: methodOf(ask),
                    path: ask.path,
                    headers: headersOf(ask, `${HTTPS_NAME}:${port}`, {
                        'user-agent': userAgent,
                        ...(cookie === undefined ? {} : { cookie }),
                    }),
                };
                https.request(options, collect(resolve)).on('error', reject).end(bodyOf(ask));
            }),
        /** a device on the network over plain http */
        overHttp: (ask: Ask) =>
            new Promise<Answer>((resolve, reject) => {
                const options = {
                    host: LAN,
                    port,
                    method: methodOf(ask),
                    path: ask.path,
                    agent: false,
                    headers: headersOf(ask, `${HTTPS_NAME}:${port}`),
                };
                http.request(options, collect(resolve)).on('error', reject).end(bodyOf(ask));
            }),
        /** the live socket over https, with a cookie or none: the socket, or the refusal's status */
        socketOverHttps: (cookie?: string): Promise<WebSocket | number> => {
            /* ws hands `servername` and `ca` to TLS, though its types don't list them */
            const options: object = {
                ca,
                servername: HTTPS_NAME,
                headers: {
                    host: `${HTTPS_NAME}:${port}`,
                    ...(cookie === undefined ? {} : { cookie }),
                },
            };
            return settle(new WebSocket(`wss://${LAN}:${port}/ws`, options));
        },
        socketOnLoopback: (headers: Record<string, string> = {}): Promise<WebSocket | number> =>
            settle(
                new WebSocket(`ws://127.0.0.1:${port}/ws`, {
                    headers: { host: `localhost:${port}`, ...headers },
                }),
            ),
        socketOverHttp: (): Promise<WebSocket | number> =>
            settle(
                new WebSocket(`ws://${LAN}:${port}/ws`, {
                    headers: { host: `${HTTPS_NAME}:${port}` },
                }),
            ),
        stop: async () => {
            await daemon.stop();
            fs.rmSync(dir, { recursive: true, force: true });
        },
    };
}
type Running = Awaited<ReturnType<typeof startDaemon>>;

/** What a socket met: itself once open, or the status of the refusal; a connection closed with no
 * answer at all (plain http from the network) is 0. */
function settle(ws: WebSocket): Promise<WebSocket | number> {
    heard.set(ws, []);
    ws.on('message', (data: Buffer) =>
        heard.get(ws)?.push(HeardSchema.parse(JSON.parse(data.toString('utf8'))).type),
    );
    return new Promise(resolve => {
        ws.once('open', () => resolve(ws));
        ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
        ws.once('error', () => resolve(0));
    });
}

/* the message types each socket was sent, from the moment it was made */
const heard = new WeakMap<WebSocket, string[]>();
const HeardSchema = z.object({ type: z.string() });

const CLAIM: Ask = { path: '/api/pairing/claim', body: {} };

const quiet = () => {
    for (const level of ['log', 'warn', 'error', 'info', 'debug'] as const)
        vi.spyOn(console, level).mockImplementation(() => undefined);
};

/** Every route a device with no cookie must be refused, by the table the daemon answers from. */
function closedRoutes(s: Running) {
    return routesFor(s.daemon['httpContext']()).filter(r => r.who !== 'anyone');
}

describe('an unpaired device gets nothing, by every way in (PAIRING-69, 70)', () => {
    let s: Running;
    let cookie = '';
    beforeAll(async () => {
        quiet();
        s = await startDaemon();
        const claimed = await s.overHttps(CLAIM);
        cookie = cookieOf(claimed);
        guard(claimed.status === 200, 'the first load did not claim GameSlate');
    }, START_TIMEOUT_MS);
    afterAll(async () => {
        await s.stop();
        vi.restoreAllMocks();
    });

    const refusedBy = (r: ReturnType<typeof closedRoutes>[number], a: Answer) => {
        const error = refusalFor(r.who, { kind: 'unpaired' });
        return (
            a.status === 403 &&
            a.body === JSON.stringify(r.refusal ? r.refusal(error ?? '') : { error })
        );
    };
    const target = (r: ReturnType<typeof closedRoutes>[number]) =>
        `${r.path}${r.prefix ? 'x' : ''}`;

    it('PAIRING-69: over https with no cookie, a wrong cookie or none, every route is refused by its level', async () => {
        const routes = closedRoutes(s);
        expect(routes.length).toBeGreaterThan(20);
        const wrong: string[] = [];
        for (const r of routes)
            for (const sent of [undefined, NO_COOKIE]) {
                const ask = {
                    path: target(r),
                    method: r.method ?? 'GET',
                    body: r.method === 'POST' ? {} : undefined,
                };
                if (!refusedBy(r, await s.overHttps(ask, sent)))
                    wrong.push(`${r.method} ${r.path}`);
            }
        expect(wrong).toEqual([]);
    });

    it('PAIRING-69: over plain http from the network, every route is the landing page, never its own answer', async () => {
        const wrong: string[] = [];
        for (const r of closedRoutes(s)) {
            const a = await s.overHttp({ path: target(r), method: r.method ?? 'GET' });
            const landing = a.status === 302 ? a.headers.location === '/' : a.status === 404;
            if (!landing || a.body.includes('"ok"'))
                wrong.push(`${r.method} ${r.path}: ${a.status}`);
        }
        expect(wrong).toEqual([]);
    });

    it.each([
        ['a proxy header', { 'x-forwarded-for': '192.168.1.40' }],
        ['a Tailscale header', { 'tailscale-user-login': 'x' }],
    ])(
        'PAIRING-69, 10: over loopback http with %s (a proxy on the PC), every route is refused by its level',
        async (_what, headers) => {
            const wrong: string[] = [];
            for (const r of closedRoutes(s)) {
                const ask = { path: target(r), method: r.method ?? 'GET', headers };
                if (!refusedBy(r, await s.onLoopback(ask))) wrong.push(`${r.method} ${r.path}`);
            }
            expect(wrong).toEqual([]);
        },
    );

    it('PAIRING-69: the PC itself, at its own address, still reaches a route; a paired device does too', async () => {
        expect((await s.onLoopback({ path: '/api/disc' })).status).toBe(200);
        expect((await s.overHttps({ path: '/api/disc' }, cookie)).status).toBe(200);
        expect((await s.onLoopback({ path: '/healthz' })).status).toBe(200);
    });

    it('PAIRING-73: a request from this computer to its own network name is an unpaired device’s, to localhost the PC', async () => {
        const named = await s.onLoopback({ path: '/api/disc' }, `${HTTPS_NAME}:${s.port}`);
        expect(named.status).toBe(403);
        expect(json(named)).toEqual({ error: ONLY_PAIRED });
        expect((await s.onLoopback({ path: '/api/disc' })).status).toBe(200);
    });

    it('PAIRING-69: /healthz is the PC’s alone: a device on the network, paired too, is refused', async () => {
        expect((await s.overHttps({ path: '/healthz' })).status).toBe(403);
        expect((await s.overHttps({ path: '/healthz' }, cookie)).status).toBe(403);
    });

    it('PAIRING-69: /ws is refused at the upgrade over https and loopback http, before any hello, and let in for a paired device and the PC', async () => {
        expect(await s.socketOverHttps()).toBe(403);
        expect(await s.socketOverHttps(NO_COOKIE)).toBe(403);
        expect(await s.socketOnLoopback({ 'x-forwarded-for': '192.168.1.40' })).toBe(403);
        expect(await s.socketOverHttp()).toBe(403);
        for (const ws of [await s.socketOverHttps(cookie), await s.socketOnLoopback()]) {
            expect(typeof ws).not.toBe('number');
            if (typeof ws === 'number') continue;
            await vi.waitFor(() => expect(heard.get(ws)).toContain('hello'));
            ws.terminate();
        }
    });

    it('PAIRING-70: the app’s own files carry no guide site to an unpaired device, and carry it to a paired one', async () => {
        const saved = await s.overHttps(
            {
                path: '/api/guides',
                body: { gameId: 'oot', url: `${GUIDE_SITE}/wikis/oot`, name: 'IGN' },
            },
            cookie,
        );
        expect(saved.status).toBe(200);
        expect((await s.overHttps({ path: '/api/guides' })).status).toBe(403);
        for (const unknown of ['/', '/missing.js', '/api/missing']) {
            const a = await s.overHttps({ path: unknown });
            expect(JSON.stringify([a.headers, a.body])).not.toContain(GUIDE_SITE);
        }
        const api = await s.overHttps({ path: '/api/missing' });
        expect(api.status).toBe(404);
        expect(json(api)).toEqual({ error: 'Not Found' });
        const paired = await s.overHttps({ path: '/' }, cookie);
        expect(paired.headers['content-security-policy']).toContain(GUIDE_SITE);
        expect(paired.body).toContain('<meta name="gameslate-policy" content="guides" />');
    });

    it('PAIRING-70: a document asked for without the cookie says it is strict, and the same device’s next request, with the cookie, is a paired one', async () => {
        const page = await s.overHttps({ path: '/' });
        expect(page.headers['content-security-policy']).not.toContain(GUIDE_SITE);
        expect(page.body).toContain('<meta name="gameslate-policy" content="strict" />');
        expect((await s.overHttps({ path: '/api/guides' }, cookie)).status).toBe(200);
    });
});

describe('with no primary device, an unpaired device may only claim (PAIRING-73)', () => {
    let s: Running;
    beforeAll(async () => {
        quiet();
        s = await startDaemon();
    }, START_TIMEOUT_MS);
    afterAll(async () => {
        await s.stop();
        vi.restoreAllMocks();
    });

    it('PAIRING-73: its GET of /api/disc and /ws are refused before and after another device’s claim, while a claim pairs the claimer', async () => {
        expect((await s.overHttps({ path: '/api/disc' })).status).toBe(403);
        expect(await s.socketOverHttps()).toBe(403);
        expect(json(await s.overHttps({ path: '/api/pairing' }))).toEqual({
            asker: 'unpaired',
            hasMain: false,
        });
        const claimed = await s.overHttps(CLAIM, undefined, ANDROID);
        expect(claimed.status).toBe(200);
        expect((await s.overHttps({ path: '/api/disc' })).status).toBe(403);
        expect(await s.socketOverHttps()).toBe(403);
        expect((await s.overHttps(CLAIM, undefined, IPAD)).status).toBe(409);
        const cookie = cookieOf(claimed);
        expect((await s.overHttps({ path: '/api/disc' }, cookie)).status).toBe(200);
        const ws = await s.socketOverHttps(cookie);
        expect(typeof ws).not.toBe('number');
        if (typeof ws !== 'number') ws.terminate();
    });
});

describe('Remove and a factory reset close the device’s connections first (PAIRING-74)', () => {
    let s: Running;
    beforeAll(async () => {
        quiet();
        s = await startDaemon();
        /* the first device to load GameSlate is the primary device, which can't be removed */
        guard((await s.overHttps(CLAIM)).status === 200, 'the first load did not claim GameSlate');
    }, START_TIMEOUT_MS);
    afterAll(async () => {
        await s.stop();
        vi.restoreAllMocks();
    });

    /** a second device paired with a code the PC made, with a live socket and a kept connection */
    async function pairedPhone() {
        const made = json(await s.onLoopback({ path: '/api/pairing/add', body: {} })) as {
            link: string;
        };
        const code = made.link.split('#pair=')[1] ?? '';
        const spent = await s.overHttps(
            { path: '/api/pairing/pair', body: { code } },
            undefined,
            ANDROID,
        );
        expect(spent.status).toBe(200);
        const cookie = cookieOf(spent);
        const agent = new https.Agent({ keepAlive: true });
        expect((await s.overHttps({ path: '/api/disc' }, cookie, ANDROID, agent)).status).toBe(200);
        const ws = await s.socketOverHttps(cookie);
        if (typeof ws === 'number')
            throw new Error(`the paired phone's socket was refused (${ws})`);
        const view = json(await s.onLoopback({ path: '/api/pairing' })) as {
            devices: { id: string; main: boolean }[];
        };
        const device = view.devices.find(d => !d.main);
        if (device === undefined) throw new Error('the phone is not in the PC’s list');
        return { id: device.id, cookie, ws, agent };
    }

    /** Runs the PC's request and records, from the server's side, what happened to the device's
     * sockets and when the answer was written. */
    async function recordedOrder(deviceId: string, ask: Ask): Promise<string[]> {
        const events: string[] = [];
        const open = s.daemon.pairing['sockets'].get(deviceId);
        expect(open?.size).toBeGreaterThanOrEqual(2);
        for (const socket of open ?? []) {
            const destroy = socket.destroy.bind(socket);
            let first = true;
            /* the first call is the daemon's; a destroyed stream calls it again as it closes */
            vi.spyOn(socket, 'destroy').mockImplementation(error => {
                if (first) events.push('destroyed');
                first = false;
                return destroy(error);
            });
        }
        /* eslint-disable-next-line @typescript-eslint/unbound-method -- applied to the response it was taken from, below */
        const end = http.ServerResponse.prototype.end;
        const spy = vi.spyOn(http.ServerResponse.prototype, 'end');
        spy.mockImplementation(function (this: http.ServerResponse, ...args: unknown[]) {
            if (this.req.url === ask.path) events.push('answer written');
            return Reflect.apply(end, this, args) as http.ServerResponse;
        });
        try {
            expect((await s.onLoopback(ask)).status).toBe(200);
        } finally {
            spy.mockRestore();
        }
        return events;
    }

    it('PAIRING-74: Remove destroys the device’s socket and kept connection before the answer is written; its next socket and request are refused', async () => {
        const phone = await pairedPhone();
        const events = await recordedOrder(phone.id, {
            path: '/api/pairing/remove',
            body: { id: phone.id },
        });
        expect(events).toEqual(['destroyed', 'destroyed', 'answer written']);
        expect(await s.socketOverHttps(phone.cookie)).toBe(403);
        expect((await s.overHttps({ path: '/api/disc' }, phone.cookie)).status).toBe(403);
        phone.agent.destroy();
    });

    it('PAIRING-74: a factory reset destroys them before its answer too, and the old cookie opens nothing', async () => {
        const phone = await pairedPhone();
        const events = await recordedOrder(phone.id, { path: '/api/pairing/reset', body: {} });
        expect(events.at(-1)).toBe('answer written');
        expect(events.filter(e => e === 'destroyed').length).toBeGreaterThanOrEqual(2);
        expect(await s.socketOverHttps(phone.cookie)).toBe(403);
        expect((await s.overHttps({ path: '/api/disc' }, phone.cookie)).status).toBe(403);
        phone.agent.destroy();
    });
});
