import { osFor } from '@mabelguide/sources';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import WebSocket, { WebSocketServer } from 'ws';
import { ClientWsMessageSchema } from '@mabelguide/sdk';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FileGrants } from './plugins/file-grants.js';
import {
    handleHttp,
    networkHttpRoutes,
    routesFor,
    serveOn,
    type HttpContext,
} from './http/http-routes.js';
import { InstallRoutes } from './install/install-routes.js';
import { PluginInstaller } from './install/installer.js';
import { newLiveSession } from './live-session.js';
import { NO_MISSION_LABELS } from './pack/mission-labels.js';
import { NetworkAccess } from './network/network-access.js';
import { PackCatalog } from './pack/pack-views.js';
import { ConnectPhone } from './pairing/connect-phone.js';
import { BuildQuestion } from './plugins/build-question.js';
import { ONLY_PAIRED, ONLY_PC, refusalFor } from './pairing/pairing.js';
import { ProblemLog } from './problems/problem-log.js';
import { ProblemRoutes } from './problems/problem-routes.js';
import type { Route, Who } from './http/routes.js';
import { NO_RESTART } from './http/restart-routes.js';
import { noPairing } from './testing/pairing.js';
import { emptyPluginControl } from './testing/plugin-control.js';
import { UninstallRoutes } from './cli/uninstall.js';
import { UpdateRoutes } from './updates/update-routes.js';
import { WS_MESSAGE_WHO, type WsHost } from './http/ws-session.js';
import { MESSAGE_BURST, SocketCounts } from './http/ws-limits.js';
import { PlayerStore } from './player/player-store.js';
import { GuideRoutes } from './guides/guide-routes.js';

/*
 * Who may use each route and send each WebSocket message (PAIRING-16, 27). The tables below are
 * the daemon's whole surface, every module present: a route or message added without its level
 * written here fails, so none is open by default (the 2026-12-19 audit's Low 1).
 */

let tmp = '';

/* every route the daemon serves, with every module that adds routes present */
function fullContext(): HttpContext {
    const installer = new PluginInstaller({
        root: path.join(tmp, 'installed'),
        fetch: () => Promise.reject(new Error('no network in this test')),
        now: () => 0,
        inspect: () => null,
        loaded: () => [],
        isRunning: () => false,
        reload: async () => {},
        selfUpdates: true,
        fileGrants: new FileGrants(tmp, () => {}),
    });
    const webDistDir = path.join(tmp, 'web');
    const log = new ProblemLog({
        file: path.join(tmp, 'problems.json'),
        coreVersion: '2.0.0',
        log: () => {},
    });
    return {
        policy: { hostname: 'testhost', mdnsFqdn: 'mabel-testhost.local', extraHosts: [] },
        webDistDir,
        localAssetsDir: path.join(tmp, 'local'),
        packs: new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        registry: new Map(),
        pluginControl: emptyPluginControl(tmp, {
            installer,
            routes: new InstallRoutes(installer, () => 0, path.join(tmp, 'plugins-wanted.json')),
        }),
        problems: new ProblemRoutes({ log, coreVersion: '2.0.0', webDistDir, os: 'linux x64' }),
        updates: new UpdateRoutes(null),
        uninstall: new UninstallRoutes({
            desktop: osFor('linux').desktop,
            home: tmp,
            configDir: tmp,
            findInstall: () => Promise.reject(new Error('not asked in this test')),
            start: () => Promise.reject(new Error('not run in this test')),
            log: () => {},
        }),
        restart: NO_RESTART,
        activeGameId: null,
        seq: 0,
        disc: () => null,
        network: networkAccess(),
        https: { httpsName: null, authority: null, hostname: 'testhost' },
        pairing: noPairing(tmp),
        buildQuestion: new BuildQuestion(tmp, () => {}),
        connect: new ConnectPhone({
            main: () => 'pc',
            isOn: () => false,
            turnOn: () => Promise.resolve(null),
            now: () => 0,
            log: () => {},
        }),
        guides: new GuideRoutes(new PlayerStore(tmp)),
    };
}

function networkAccess(): NetworkAccess {
    const never = () => Promise.reject(new Error('not used in this test'));
    return new NetworkAccess({
        saved: false,
        fixed: false,
        listeners: {
            listenOn: never,
            closeOutsideLoopback: () => undefined,
            close: () => Promise.resolve(),
            listeningPort: 0,
        },
        https: {
            start: never,
            stop: () => undefined,
            httpsName: null,
            facts: hostname => ({ httpsName: null, authority: null, hostname }),
            checkFailed: false,
            resetCertificate: () => {
                throw new Error('not used in this test');
            },
            findAuthorityCheck: () => null,
        },
        save: () => undefined,
        startMdns: () => () => undefined,
        link: () => 'http://192.168.1.20:4310/',
        addressLink: () => null,
        secureLink: () => 'https://gamingpc.local:4310/',
        pcOs: () => 'other',
        log: () => undefined,
    });
}

const levelsOf = (routes: readonly Route[]): Record<string, Who> =>
    Object.fromEntries(
        routes.map(r => [`${r.method ?? 'ANY'} ${r.path}${r.prefix ? '…' : ''}`, r.who]),
    );

beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-route-levels-'));
    fs.mkdirSync(path.join(tmp, 'web'));
    fs.writeFileSync(path.join(tmp, 'web', 'index.html'), '<!doctype html><head></head><p>app</p>');
});

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('every route names who may use it (PAIRING-16, 27)', () => {
    it('PAIRING-43: the whole table: a new route fails here until its level is written down', () => {
        expect(levelsOf(routesFor(fullContext()))).toEqual({
            'GET /api/packs/…': 'paired',
            'GET /api/plugins': 'paired',
            'GET /api/maps-built/…': 'paired',
            'GET /api/plugin-notices/…': 'paired',
            'POST /api/plugins/preview': 'paired',
            'POST /api/plugins/install': 'paired',
            'POST /api/plugins/install-known': 'paired',
            'POST /api/plugins/update': 'paired',
            'POST /api/plugins/remove': 'paired',
            'POST /api/plugins/auto-update': 'paired',
            'POST /api/plugins/hide': 'paired',
            'POST /api/plugins/check': 'paired',
            /* PLUGINS-66: the installer's choice is the PC's */
            'POST /api/plugins/try-again': 'pc',
            'POST /api/plugins/feature': 'paired',
            /* SETTINGS-77: only a paired screen or the PC blocks reading */
            'POST /api/plugins/block-game': 'paired',
            /* SETTINGS-107: a read-only screen's answer to the first-time prompt is refused by the route */
            'POST /api/plugins/consent': 'paired',
            /* SETTINGS-119: what was answered is shown to, and forgotten by, a screen that may change settings */
            'GET /api/plugins/answers': 'paired',
            /* SETTINGS-119: forgetting an answer is changing settings */
            'POST /api/plugins/consent-forget': 'paired',
            'POST /api/plugins/block-folder': 'paired',
            /* SETTINGS-278: the Permissions page's status and switches change what a plugin reads */
            'GET /api/permissions': 'paired',
            'POST /api/permissions/read': 'paired',
            'POST /api/permissions/live': 'paired',
            'POST /api/permissions/folder': 'paired',
            'POST /api/permissions/remove': 'paired',
            'POST /api/jobs/start': 'paired',
            'POST /api/jobs/cancel': 'paired',
            'POST /api/plugins/files': 'paired',
            /* GAMEDIR-13: agreeing to the folder a game runs from changes what a plugin reads */
            'POST /api/plugins/game-folder': 'paired',
            'GET /api/problems': 'paired',
            'GET /api/problems/messages': 'pc',
            'POST /api/problems/page': 'paired',
            'POST /api/problems/reported': 'paired',
            'GET /api/updates': 'paired',
            'POST /api/updates/switch': 'paired',
            'POST /api/updates/check': 'paired',
            'POST /api/updates/install': 'paired',
            'POST /api/updates/accept': 'paired',
            'GET /api/uninstall': 'paired',
            'POST /api/uninstall': 'pc',
            /* STEAMENTRY-10: which row a device draws; the primary device or the PC restarts */
            'GET /api/restart': 'paired',
            'POST /api/restart': 'primary',
            'GET /api/storage': 'paired',
            /* SETTINGS-690: removes a game's built maps, as starting a build is for the paired */
            'POST /api/maps/delete': 'paired',
            'GET /api/network': 'paired',
            'POST /api/network': 'paired',
            'POST /api/certificate/reset': 'pc',
            'GET /api/pairing': 'anyone',
            /* PAIRING-60: the primary device or the PC */
            'POST /api/pairing/add': 'primary',
            'POST /api/pairing/cancel': 'primary',
            'POST /api/pairing/remove': 'primary',
            'POST /api/pairing/reset': 'primary',
            /* PAIRING-79: the PC moves the primary device */
            'POST /api/pairing/main': 'pc',
            'POST /api/pairing/rename': 'paired',
            'POST /api/pairing/pair': 'anyone',
            /* PAIRING-59: the first load's claim */
            'POST /api/pairing/claim': 'anyone',
            /* PAIRING-19: the Steam shortcut's Reset page */
            'GET /reset-pairing': 'pc',
            /* PAIRING-65: the PC's page asks once whether Mabel was just reset */
            'POST /api/first-boot': 'pc',
            /* FIRSTRUN-04, 05: the PC's page asks whether the PC just asked for the Connect card; `mabel connect` asks */
            'POST /api/connect-card': 'pc',
            'POST /api/connect': 'pc',
            /* FIRSTRUN-12: whom the player said not now to the build question: any screen reads it, a device that may change plugins answers */
            'POST /api/build-question': 'paired',
            'OPTIONS /api/ping': 'anyone',
            'GET /api/guides': 'paired',
            'POST /api/guides': 'paired',
            'POST /api/guides/remove': 'paired',
            'GET /api/guides/icon/…': 'paired',
            'GET /api/hostnames': 'anyone',
            'GET /api/app-build': 'anyone',
            'GET /api/ping': 'anyone',
            'ANY /healthz': 'pc',
            'GET /api/disc': 'paired',
            'GET /mabel.crt': 'anyone',
            'GET /tls-probe.png': 'anyone',
            'ANY /local-assets/…': 'paired',
            'ANY /registry/…': 'paired',
        });
    });

    it("network http's few routes too (PAIRING-03)", () => {
        const ctx = fullContext();
        expect(levelsOf(networkHttpRoutes(ctx))).toEqual({
            'GET /': 'anyone',
            'GET /mabel.crt': 'anyone',
        });
    });
});

/* The Origin check is what keeps another site's page in the player's own browser, the PC's
 * included, from changing anything: every POST route the daemon serves, with every module
 * present, refuses a foreign Origin, so a route added without it fails here (FIRSTRUN-12). */
describe('every change route refuses a page from another site', () => {
    it('a POST with a foreign Origin, from the PC itself, is refused by each route', async () => {
        const ctx = fullContext();
        const posts = routesFor(ctx).filter(r => r.method === 'POST');
        expect(posts.map(r => r.path)).toContain('/api/build-question');
        const server = http.createServer((req, res) => handleHttp(ctx, req, res));
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        try {
            const answered: Record<string, number> = {};
            for (const route of posts) {
                const resp = await fetch(
                    `http://127.0.0.1:${port}${route.path}${route.prefix ? 'x' : ''}`,
                    { method: 'POST', headers: { origin: 'http://evil.example' }, body: '{}' },
                );
                answered[route.path] = resp.status;
            }
            expect(
                Object.fromEntries(Object.entries(answered).filter(([, s]) => s !== 403)),
            ).toEqual({});
        } finally {
            server.close();
        }
    });
});

describe('the gate is the matched route, not its path', () => {
    let server: http.Server;
    let port = 0;
    const made: Route[] = [];
    const ok = (path: string, who: Who): Route => ({
        method: 'POST',
        path,
        who,
        handle: (_req, res) => {
            res.writeHead(200).end('ran');
        },
    });

    beforeAll(async () => {
        made.push(
            ok('/api/new/paired', 'paired'),
            ok('/api/new/pc', 'pc'),
            ok('/api/new/open', 'anyone'),
            { ...ok('/api/new/shaped', 'pc'), refusal: error => ({ kind: 'refused', error }) },
        );
        const ctx: HttpContext = { ...fullContext(), network: { routes: () => made } };
        server = http.createServer((req, res) => handleHttp(ctx, req, res));
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const address = server.address();
        port = typeof address === 'object' && address ? address.port : 0;
    });

    afterAll(() => server.close());

    /* a loopback socket naming the machine's host name isn't the PC (PAIRING-10), and over
     * plain http no cookie counts: an unpaired device */
    const post = (target: string, host: string, extra: Record<string, string> = {}) =>
        new Promise<{ status: number; body: string }>((resolve, reject) => {
            const req = http.request(
                {
                    host: '127.0.0.1',
                    port,
                    method: 'POST',
                    path: target,
                    agent: false,
                    headers: { host, ...extra },
                },
                res => {
                    let body = '';
                    res.on('data', (c: Buffer) => (body += c.toString('utf8')));
                    res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
                },
            );
            req.on('error', reject);
            req.end('{}');
        });

    it.each([
        ['/api/new/paired', { status: 403, body: JSON.stringify({ error: ONLY_PAIRED }) }],
        ['/api/new/pc', { status: 403, body: JSON.stringify({ error: ONLY_PC }) }],
        ['/api/new/open', { status: 200, body: 'ran' }],
    ])('a new route %s is gated by its own level for an unpaired device', async (target, want) => {
        expect(await post(target, `testhost:${port}`)).toEqual(want);
    });

    it('the level comes before the route: a page from another site is refused by it too', async () => {
        const evil = { origin: 'http://evil.example' };
        expect(await post('/api/new/paired', `testhost:${port}`, evil)).toEqual({
            status: 403,
            body: JSON.stringify({ error: ONLY_PAIRED }),
        });
    });

    it('a route whose page reads another shape gets its refusal in that shape', async () => {
        expect(await post('/api/new/shaped', `testhost:${port}`)).toEqual({
            status: 403,
            body: JSON.stringify({ kind: 'refused', error: ONLY_PC }),
        });
    });

    /* the old gate answered 403 to any POST under /api/plugins/: now no route, no answer but a
     * 404 as JSON (PAIRING-70), whoever asks */
    it('a path no route takes under /api/ is a 404 as JSON, whoever asks', async () => {
        expect(await post('/api/plugins/no-such-thing', `testhost:${port}`)).toEqual({
            status: 404,
            body: JSON.stringify({ error: 'Not Found' }),
        });
    });

    it.each([['/api/new/paired'], ['/api/new/pc'], ['/api/new/open']])(
        'the PC may use %s',
        async target => {
            expect(await post(target, `localhost:${port}`)).toEqual({ status: 200, body: 'ran' });
        },
    );
});

describe("network http's routes are gated the same way (PAIRING-03)", () => {
    /* a connection to this machine's own network address comes from that address: the test's
     * stand-in for a phone on plain http */
    const lan = Object.values(os.networkInterfaces())
        .flat()
        .find(a => a?.family === 'IPv4' && !a.internal)?.address;

    it('PAIRING-82: a plain-http POST of the switch from the network reaches no route: the landing page answers', async () => {
        if (lan === undefined)
            throw new Error('this test needs a network address on this machine (none is up)');
        const address = lan;
        const ran: string[] = [];
        const marked: Route = {
            method: 'POST',
            path: '/api/network',
            who: 'paired',
            handle: (_req, res) => {
                ran.push('switch');
                res.writeHead(200).end();
            },
        };
        const ctx: HttpContext = { ...fullContext(), network: { routes: () => [marked] } };
        const server = http.createServer((req, res) => handleHttp(ctx, req, res));
        await new Promise<void>(r => server.listen(0, address, r));
        const bound = server.address();
        const port = typeof bound === 'object' && bound ? bound.port : 0;
        try {
            const answer = await new Promise<{ status: number; body: string }>(
                (resolve, reject) => {
                    http.request(
                        {
                            host: address,
                            port,
                            method: 'POST',
                            path: '/api/network',
                            agent: false,
                            headers: { host: `${address}:${port}` },
                        },
                        res => {
                            let body = '';
                            res.on('data', (c: Buffer) => (body += c.toString('utf8')));
                            res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
                        },
                    )
                        .on('error', reject)
                        .end('{"lan":false}');
                },
            );
            expect(answer).toEqual({
                status: 404,
                body: 'Open this page in a browser to set up this device.',
            });
            expect(ran).toEqual([]);
        } finally {
            server.close();
        }
    });
});

describe('every WebSocket message names who may send it (PAIRING-16)', () => {
    const types = ClientWsMessageSchema.options.map(o => o.shape.type.value);

    it('PAIRING-43: the whole table: a new message fails here until its level is written down', () => {
        /* an old app's `auth` is ignored before any level (PAIRING-23) */
        expect(Object.keys(WS_MESSAGE_WHO).sort()).toEqual(types.filter(t => t !== 'auth').sort());
        /* the live socket is for a paired device or the PC (PAIRING-69): no message is open */
        expect(WS_MESSAGE_WHO).toEqual({
            resync: 'paired',
            spotlight: 'paired',
            trail: 'paired',
            'pin:done': 'paired',
            'pin:resetGame': 'paired',
            'pin:custom:upsert': 'paired',
            'pin:custom:delete': 'paired',
        });
    });

    /* The daemon's own wiring (serveOn): the socket's asker is the upgrade's, and each
     * message is checked against the host's table. Over loopback http, a Host naming the
     * machine is an unpaired device, `localhost` the PC (PAIRING-10). */
    async function liveSession(
        who: WsHost['messageWho'],
        extra: { sockets?: SocketCounts; now?: () => number; paired?: boolean } = {},
    ) {
        const live = newLiveSession();
        const sent: string[] = [];
        const host: WsHost = {
            live,
            clients: new Set(),
            policy: { hostname: 'testhost', mdnsFqdn: 'mabel-testhost.local', extraHosts: [] },
            store: new PlayerStore(tmp),
            packs: () => new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
            broadcast: msg => void sent.push(msg.type),
            messageWho: who,
            sockets: extra.sockets ?? new SocketCounts(),
            ...(extra.now ? { now: extra.now } : {}),
        };
        const server = http.createServer();
        const ctx = fullContext();
        if (extra.paired === true) {
            /* a device the PC has paired, as the upgrade finds it: the one that says so */
            const unpairedAskerOf = ctx.pairing.askerOf.bind(ctx.pairing);
            vi.spyOn(ctx.pairing, 'askerOf').mockImplementation(req =>
                req.headers['x-test-paired'] === '1'
                    ? {
                          kind: 'paired',
                          device: { id: 'd1', name: 'Phone', lastSeen: 0, main: false },
                          secret: 's',
                      }
                    : unpairedAskerOf(req),
            );
        }
        serveOn(server, {
            network: () => ({ admits: () => true }),
            context: () => ctx,
            wss: new WebSocketServer({ noServer: true }),
            ws: host,
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const bound = server.address();
        const port = typeof bound === 'object' && bound ? bound.port : 0;
        const spotlightFrom = async (hostHeader: string, headers: Record<string, string> = {}) => {
            const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
                headers: { host: hostHeader, ...headers },
            });
            await new Promise<void>((resolve, reject) => {
                ws.once('open', () => resolve());
                ws.once('error', reject);
            });
            ws.send(JSON.stringify({ type: 'spotlight', landmarkId: 'chest-1', label: 'Chest' }));
            /* messages are handled in order: once the trail that follows is shared, the
             * spotlight before it was taken or dropped */
            const trails = sent.filter(t => t === 'ui:trail').length;
            ws.send(JSON.stringify({ type: 'trail', trail: null }));
            await vi.waitFor(
                () => expect(sent.filter(t => t === 'ui:trail').length).toBe(trails + 1),
                { timeout: 20_000 },
            );
            ws.close();
        };
        return { live, sent, spotlightFrom, port, close: () => server.close() };
    }

    /** What a screen opened with `Host: localhost` met: its socket, or the refusal's status. */
    function openScreen(
        port: number,
        hostName = 'localhost',
        headers: Record<string, string> = {},
    ): Promise<WebSocket | number> {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
            headers: { host: `${hostName}:${port}`, ...headers },
        });
        return new Promise((resolve, reject) => {
            ws.once('open', () => resolve(ws));
            ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
            ws.once('error', reject);
        });
    }

    it('NETWORK-21: an address past its sockets, or the daemon past all of them, is refused (503) until one closes', async () => {
        const s = await liveSession(WS_MESSAGE_WHO, {
            sockets: new SocketCounts({ perAddress: 2, unpaired: 1e9, total: 3 }),
        });
        const open: WebSocket[] = [];
        try {
            for (let i = 0; i < 2; i++) {
                const ws = await openScreen(s.port);
                expect(typeof ws).not.toBe('number');
                if (typeof ws !== 'number') open.push(ws);
            }
            expect(await openScreen(s.port)).toBe(503);
            const first = open[0];
            expect(first).toBeDefined();
            const closed = new Promise<void>(r => first?.once('close', () => r()));
            first?.close();
            await closed;
            await vi.waitFor(async () => {
                const again = await openScreen(s.port);
                expect(typeof again).not.toBe('number');
                if (typeof again !== 'number') open.push(again);
            });
        } finally {
            for (const ws of open) ws.terminate();
            s.close();
        }
    });

    const NO_LIMIT = { perAddress: 1e9, unpaired: 1e9, total: 1e9 };

    /** Opens a screen that must be let in; the refusal's status fails the test. */
    async function admitted(
        port: number,
        hostName: string,
        keep: WebSocket[],
        headers: Record<string, string> = {},
    ): Promise<void> {
        const ws = await openScreen(port, hostName, headers);
        if (typeof ws === 'number') throw new Error(`${hostName} was refused (${ws})`);
        keep.push(ws);
    }

    it('PAIRING-69: an unpaired device is refused (403) before it takes a place: the PC and a paired device still open', async () => {
        /* over loopback http, Host `testhost` is an unpaired device, `localhost` the PC; `x-test-paired` makes one paired */
        const s = await liveSession(WS_MESSAGE_WHO, {
            sockets: new SocketCounts({ ...NO_LIMIT, total: 2 }),
            paired: true,
        });
        const open: WebSocket[] = [];
        try {
            for (let i = 0; i < 3; i++) expect(await openScreen(s.port, 'testhost')).toBe(403);
            await admitted(s.port, 'localhost', open);
            await admitted(s.port, 'testhost', open, { 'x-test-paired': '1' });
            /* the whole is still the whole: two are open */
            expect(await openScreen(s.port, 'localhost')).toBe(503);
        } finally {
            for (const ws of open) ws.terminate();
            s.close();
        }
    });

    it('NETWORK-21: the daemon past all its sockets refuses anyone, the PC too, until one closes', async () => {
        const s = await liveSession(WS_MESSAGE_WHO, {
            sockets: new SocketCounts({ ...NO_LIMIT, total: 3 }),
            paired: true,
        });
        const open: WebSocket[] = [];
        const paired = { 'x-test-paired': '1' };
        try {
            for (const who of ['localhost', 'testhost', 'localhost'])
                await admitted(s.port, who, open, who === 'testhost' ? paired : {});
            expect(await openScreen(s.port, 'localhost')).toBe(503);
            expect(await openScreen(s.port, 'testhost', paired)).toBe(503);
            const first = open[0];
            const closed = new Promise<void>(r => first?.once('close', () => r()));
            first?.close();
            await closed;
            await vi.waitFor(async () => {
                const again = await openScreen(s.port, 'localhost');
                expect(typeof again).not.toBe('number');
                if (typeof again !== 'number') open.push(again);
            });
        } finally {
            for (const ws of open) ws.terminate();
            s.close();
        }
    });

    it('NETWORK-20: a screen over its message budget is closed (1008) and what it sent after is not handled', async () => {
        /* a clock that never moves: the budget never refills, whatever the machine's load */
        const s = await liveSession(WS_MESSAGE_WHO, { now: () => 0 });
        try {
            const ws = await openScreen(s.port);
            if (typeof ws === 'number') throw new Error(`refused (${ws})`);
            const closed = new Promise<number>(r => ws.once('close', code => r(code)));
            for (let i = 0; i < MESSAGE_BURST + 5; i++)
                ws.send(JSON.stringify({ type: 'trail', trail: null }));
            expect(await closed).toBe(1008);
            expect(s.sent.filter(t => t === 'ui:trail')).toHaveLength(MESSAGE_BURST);
        } finally {
            s.close();
        }
    });

    it('PAIRING-43: a message marked for the PC is dropped from a paired device, and taken from the PC', async () => {
        const s = await liveSession({ ...WS_MESSAGE_WHO, spotlight: 'pc' }, { paired: true });
        try {
            await s.spotlightFrom(`testhost:${s.port}`, { 'x-test-paired': '1' });
            expect(s.live.activeSpotlight).toBeNull();
            await s.spotlightFrom(`localhost:${s.port}`);
            expect(s.live.activeSpotlight).toMatchObject({ landmarkId: 'chest-1' });
        } finally {
            s.close();
        }
    });

    it('PAIRING-69: the table takes the spotlight from a paired device; an unpaired device’s socket is refused at the upgrade and shares nothing', async () => {
        const s = await liveSession(WS_MESSAGE_WHO, { paired: true });
        try {
            expect(await openScreen(s.port, 'testhost')).toBe(403);
            expect(s.live.activeSpotlight).toBeNull();
            await s.spotlightFrom(`testhost:${s.port}`, { 'x-test-paired': '1' });
            expect(s.live.activeSpotlight).toMatchObject({ landmarkId: 'chest-1' });
        } finally {
            s.close();
        }
    });
});

/*
 * Only a paired device gets in (PAIRING-69 to 71, docs/specs/only-paired.md): what an unpaired
 * device may reach is this list and nothing else. A route added as `anyone` fails here until it
 * is written down, and a listed route that was removed fails too.
 */

/** PAIRING-70's items 2 to 7 by method and path: item 1, the app's own files, is the fall-through. */
const OPEN_TO_UNPAIRED = [
    'GET /api/pairing',
    'POST /api/pairing/pair',
    'POST /api/pairing/claim',
    'GET /mabel.crt',
    'GET /tls-probe.png',
    'GET /api/app-build',
    'GET /api/hostnames',
    'GET /api/ping',
    'OPTIONS /api/ping',
];

const GUIDE_SITE = 'https://guide-site.example';

describe('an unpaired device reaches only what PAIRING-70 lists (PAIRING-69, 70, 71)', () => {
    it('PAIRING-71: every `anyone` route is on the list, and every listed route is `anyone`', () => {
        const open = Object.entries(levelsOf(routesFor(fullContext())))
            .filter(([, who]) => who === 'anyone')
            .map(([route]) => route);
        expect(open.sort()).toEqual([...OPEN_TO_UNPAIRED].sort());
    });

    it('PAIRING-71: no WebSocket message is open to an unpaired device', () => {
        expect(Object.entries(WS_MESSAGE_WHO).filter(([, who]) => who === 'anyone')).toEqual([]);
    });

    it('PAIRING-82: plain http from the network answers the landing page and the certificate, no switch', () => {
        expect(levelsOf(networkHttpRoutes(fullContext()))).toEqual({
            'GET /': 'anyone',
            'GET /mabel.crt': 'anyone',
        });
    });

    /* a loopback socket naming the machine's host name isn't the PC (PAIRING-10), and over plain
     * http no cookie counts: an unpaired device, the third way in of PAIRING-69 */
    type Answer = { status: number; headers: http.IncomingHttpHeaders; body: string };
    let server: http.Server;
    let port = 0;
    const ran: string[] = [];
    const spied = (c: HttpContext): Route[] =>
        routesFor(c).map(r => ({
            ...r,
            handle: (_req, res) => {
                ran.push(`${r.method ?? 'ANY'} ${r.path}`);
                res.writeHead(200).end('ran');
            },
        }));

    beforeAll(async () => {
        const base = fullContext();
        /* the request that says so is a device the PC paired, as the upgrade tests above do */
        const unpairedAskerOf = base.pairing.askerOf.bind(base.pairing);
        vi.spyOn(base.pairing, 'askerOf').mockImplementation(req =>
            req.headers['x-test-paired'] === '1'
                ? {
                      kind: 'paired',
                      device: { id: 'd1', name: 'Phone', lastSeen: 0, main: false },
                      secret: 's',
                  }
                : unpairedAskerOf(req),
        );
        const context: HttpContext = {
            ...base,
            guides: { routes: () => base.guides.routes(), frameOrigins: () => [GUIDE_SITE] },
        };
        server = http.createServer((req, res) => handleHttp(context, req, res, spied));
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const address = server.address();
        port = typeof address === 'object' && address ? address.port : 0;
    });
    afterAll(() => server.close());

    const ask = (
        method: string,
        target: string,
        headers: Record<string, string> = {},
    ): Promise<Answer> =>
        new Promise((resolve, reject) => {
            http.request(
                {
                    host: '127.0.0.1',
                    port,
                    method,
                    path: target,
                    agent: false,
                    headers: { host: `testhost:${port}`, ...headers },
                },
                res => {
                    let body = '';
                    res.on('data', (c: Buffer) => (body += c.toString('utf8')));
                    res.on('end', () =>
                        resolve({ status: res.statusCode ?? 0, headers: res.headers, body }),
                    );
                },
            )
                .on('error', reject)
                .end();
        });

    it('PAIRING-71: each route not on the list is refused by its level, and its handle never runs', async () => {
        const closed = routesFor(fullContext()).filter(
            r => !OPEN_TO_UNPAIRED.includes(`${r.method ?? 'ANY'} ${r.path}`),
        );
        expect(closed.length).toBeGreaterThan(40);
        const wrong: string[] = [];
        for (const route of closed) {
            const resp = await ask(
                route.method ?? 'GET',
                `${route.path}${route.prefix ? 'x' : ''}`,
            );
            const error = refusalFor(route.who, { kind: 'unpaired' });
            const want = JSON.stringify(route.refusal ? route.refusal(error ?? '') : { error });
            if (resp.status !== 403 || resp.body !== want)
                wrong.push(`${route.method ?? 'ANY'} ${route.path}: ${resp.status}`);
        }
        expect(wrong).toEqual([]);
        expect(ran).toEqual([]);
    });

    it('PAIRING-70: an unknown path is the web app’s file or 404, an /api/ one is 404 as JSON, and no guide site is in their headers', async () => {
        const page = await ask('GET', '/');
        expect(page.status).toBe(200);
        const missing = await ask('GET', '/no-such-file.js');
        expect(missing.status).toBe(404);
        const api = await ask('GET', '/api/no-such-route');
        expect(api.status).toBe(404);
        expect(api.headers['content-type']).toContain('application/json');
        expect(api.body).toBe(JSON.stringify({ error: 'Not Found' }));
        for (const answer of [page, missing, api])
            expect(JSON.stringify([answer.headers, answer.body])).not.toContain(GUIDE_SITE);
        /* a paired device's page carries the saved guides' sites, as before */
        const paired = await ask('GET', '/', { 'x-test-paired': '1' });
        expect(paired.headers['content-security-policy']).toContain(GUIDE_SITE);
        expect(ran).toEqual([]);
    });
});
