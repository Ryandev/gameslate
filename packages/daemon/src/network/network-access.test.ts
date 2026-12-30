import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import tls from 'node:tls';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Sources from '@gameslate/sources';
import WebSocket, { WebSocketServer } from 'ws';
import { CROSS_ORIGIN, isThisComputer } from './access.js';
import { WINDOWS_PROGRAMS } from '../attach/windows-programs.js';
import { ONLY_PAIRED } from '../pairing/pairing.js';
import { serveOn } from '../http/http-routes.js';
import { SocketCounts } from '../http/ws-limits.js';
import type * as Mdns from './mdns.js';
import { hostIdentity } from './host-names.js';
import { getPrimaryLanIp } from './mdns.js';
import { isLoopbackAddress, isNoIpv6, listenAddresses, PortTakenError } from './listeners.js';
import { newLiveSession } from '../live-session.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import {
    addressLink,
    fixedOnByEnv,
    NETWORK_ACCESS_ENV,
    NetworkAccess,
    NO_PRIMARY_CODE,
    NO_MAIN_TO_LET_IN,
} from './network-access.js';
import type { CertificateReset } from '../tls/certificate-reset.js';
import { PackCatalog } from '../pack/pack-views.js';
import { PlayerStore } from '../player/player-store.js';
import { GameSlateDaemon } from '../server.js';

/* Settings → Share with another device's "Let other devices on this network connect"
 * (docs/specs/network-access.md). A connection to this machine's own network address comes from
 * that address, not loopback: the test's stand-in for a phone. */

/** This machine's first outside IPv4 address: the one a phone would connect to. */
function networkAddress(): string {
    for (const addrs of Object.values(os.networkInterfaces())) {
        for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
    }
    throw new Error('these tests need a network address on this machine (none is up)');
}
const LAN = networkAddress();

/** A request from GameSlate on the PC, as `isThisComputer` and `view` read one. */
const fromPc = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'localhost:4310' } };

/* What a proxy adds to a request it forwards (#46): `tailscale serve` sends the first and the
 * Tailscale-* ones; the rest are other proxies' spellings. */
const PROXY_HEADERS: Array<Record<string, string>> = [
    { 'x-forwarded-for': '192.168.1.20' },
    { forwarded: 'for=192.168.1.20' },
    { 'x-real-ip': '192.168.1.20' },
    { 'x-forwarded-proto': 'https' },
    { 'tailscale-user-login': 'someone@example.com' },
    { via: '1.1 caddy' },
    { 'cf-connecting-ip': '192.168.1.20' },
];

/** `cookie`: the device cookie the answer set, as a request sends it back, or '' */
type Answer = { status: number; body: string; cookie: string };

/* The name a test's PC publishes (a stand-in for avahi's), and the certificate a phone trusts:
 * the network's app is https (PAIRING-01), its plain http only the landing page (PAIRING-03). */
const HTTPS_NAME = 'gamingpc.local';
/** The settings folder of the daemon the phone trusts: the latest started. */
let phoneTrusts = '';
/** GameSlate's certificate, read when asked: it is made when the switch first turns on. */
function phoneTls(): { ca?: string; servername: string } {
    const file = path.join(phoneTrusts, 'tls', 'authority.pem');
    return fs.existsSync(file)
        ? { ca: fs.readFileSync(file, 'utf8'), servername: HTTPS_NAME }
        : { servername: HTTPS_NAME };
}

function request(
    address: string,
    port: number,
    opts: {
        method?: string;
        path: string;
        body?: string;
        headers?: Record<string, string>;
        /** over TLS, trusting the daemon's own certificate */
        secure?: boolean;
    },
): Promise<Answer> {
    return new Promise((resolve, reject) => {
        const host = address.includes(':') ? `[${address}]` : address;
        const send = opts.secure ? https.request : http.request;
        const req = send(
            {
                host: address,
                port,
                method: opts.method ?? 'GET',
                path: opts.path,
                agent: false,
                ...(opts.secure ? phoneTls() : {}),
                headers: { host: `${host}:${port}`, ...opts.headers },
            },
            res => {
                let body = '';
                res.on('data', (c: Buffer) => (body += c.toString('utf8')));
                res.on('end', () =>
                    resolve({
                        status: res.statusCode ?? 0,
                        body,
                        cookie: res.headers['set-cookie']?.[0]?.split(';')[0] ?? '',
                    }),
                );
            },
        );
        req.on('error', reject);
        req.end(opts.body);
    });
}

/** A phone the PC paired, as the PC's page does it: a code made on the PC, spent over https. Only
 * a paired device gets anything of the player's (PAIRING-69). Its cookie. */
async function pairPhone(port: number): Promise<string> {
    const json = { 'content-type': 'application/json' };
    const made = await request('127.0.0.1', port, {
        method: 'POST',
        path: '/api/pairing/add',
        body: '{}',
        headers: json,
    });
    const code = String(JSON.parse(made.body).link).split('#pair=')[1];
    const spent = await request(LAN, port, {
        method: 'POST',
        path: '/api/pairing/pair',
        body: JSON.stringify({ code }),
        headers: json,
        secure: true,
    });
    expect(spent.status).toBe(200);
    return spent.cookie;
}

const turn = (address: string, port: number, lan: boolean, headers?: Record<string, string>) =>
    request(address, port, {
        method: 'POST',
        path: '/api/network',
        body: JSON.stringify({ lan }),
        headers: { 'content-type': 'application/json', ...headers },
    });

/** Whether `address` answers the app: a refused connection is false. The network's is over
 * TLS. */
async function answers(address: string, port: number): Promise<boolean> {
    try {
        const secure = address === LAN;
        return (await request(address, port, { path: '/api/ping', secure })).status === 200;
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ECONNREFUSED') return false;
        throw e;
    }
}

/** A live socket: the PC's by loopback, or a paired phone's (its `cookie`) over https. */
function openSocket(address: string, port: number, cookie = ''): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
        const ws =
            address === LAN
                ? new WebSocket(`wss://${address}:${port}/ws`, {
                      ...phoneTls(),
                      headers: { cookie },
                  })
                : new WebSocket(`ws://${address}:${port}/ws`);
        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
    });
}

const closed = (ws: WebSocket) =>
    new Promise<void>(resolve => {
        if (ws.readyState === WebSocket.CLOSED) resolve();
        else ws.on('close', () => resolve());
    });

/** Whether the daemon still answers on this socket: a ping and its pong, a round trip a
 * wrongful close would have ended. */
function stillAnswers(ws: WebSocket): Promise<boolean> {
    return new Promise(resolve => {
        if (ws.readyState !== WebSocket.OPEN) return resolve(false);
        ws.once('pong', () => resolve(true));
        ws.once('close', () => resolve(false));
        ws.ping();
    });
}

/** A TLS handshake to this computer's loopback, trusting anything: whether it completes. */
function loopbackHandshake(port: number): Promise<'handshake' | 'closed'> {
    return new Promise(resolve => {
        const socket = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false });
        socket.once('secureConnect', () => {
            socket.destroy();
            resolve('handshake');
        });
        socket.once('error', () => resolve('closed'));
        socket.once('close', () => resolve('closed'));
    });
}

const running: Array<{ daemon: GameSlateDaemon; tmp: string }> = [];

async function startDaemon(
    opts: {
        saved?: boolean;
        fixed?: boolean;
        tmp?: string;
        ownMdns?: boolean;
        /** the PC's page has claimed the primary device (PAIRING-59): the network is let in only then */
        claimed?: boolean;
    } = {},
) {
    const tmp = opts.tmp ?? fs.mkdtempSync(path.join(os.tmpdir(), 'gs-network-'));
    const mdns = { starts: 0, stops: 0 };
    const daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: null,
        network: { saved: opts.saved ?? false, fixed: opts.fixed ?? false },
        /* `ownMdns`: the daemon's own responder (the mocked one below), not the test's */
        startMdns: opts.ownMdns
            ? undefined
            : () => {
                  mdns.starts++;
                  return () => mdns.stops++;
              },
        pcNames: () => Promise.resolve({ httpsName: HTTPS_NAME, ip: LAN }),
    });
    await daemon.start();
    if (opts.claimed !== false)
        await request('127.0.0.1', daemon.port, {
            method: 'POST',
            path: '/api/pairing/claim',
            body: '{}',
        });
    phoneTrusts = tmp;
    running.push({ daemon, tmp });
    return { daemon, port: daemon.port, mdns, tmp };
}

afterEach(async () => {
    for (const { daemon, tmp } of running.splice(0)) {
        await daemon.stop();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

/* the daemon's own mDNS responder binds UDP 5353 for real: stood in for, to read what it's given */
const responder = vi.hoisted(() => ({ calls: [] as Array<[string, () => string | null]> }));
vi.mock('./mdns.js', async importOriginal => {
    const actual = await importOriginal<typeof Mdns>();
    return {
        ...actual,
        startMdnsResponder: (fqdn: string, getIp: () => string | null) => {
            responder.calls.push([fqdn, getIp]);
            return () => undefined;
        },
    };
});
afterEach(() => {
    responder.calls.length = 0;
});

/* the daemon asks the current OS what the PC is: pinned to the OS the tests run on, or Linux
 * where there is none (a Mac, which GameSlate doesn't support) */
const pinned = vi.hoisted(() => ({ platform: null as 'win32' | 'linux' | null }));
vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return {
        ...actual,
        currentOs: () =>
            actual.osFor(pinned.platform ?? (process.platform === 'win32' ? 'win32' : 'linux')),
    };
});
afterEach(() => {
    pinned.platform = null;
});

describe('the network switch, off (the default)', () => {
    it('PAIRING-01: makes no certificate, and closes a TLS handshake even on loopback', async () => {
        const { port, tmp } = await startDaemon();
        expect(await loopbackHandshake(port)).toBe('closed');
        expect(fs.existsSync(path.join(tmp, 'tls'))).toBe(false);
        expect(await answers('127.0.0.1', port)).toBe(true);
        /* and no certificate to download (PAIRING-30) */
        const crt = await request('127.0.0.1', port, { path: '/gameslate.crt' });
        expect(crt.status).toBe(404);
        expect(crt.body).not.toMatch(/BEGIN|PRIVATE/);
    });

    it('NETWORK-01: answers this computer on IPv4 and IPv6 loopback, and refuses the network', async () => {
        const { port } = await startDaemon();
        expect(await answers('127.0.0.1', port)).toBe(true);
        expect(await answers('::1', port)).toBe(true);
        expect(await answers(LAN, port)).toBe(false);
    });

    it('NETWORK-02: listens on loopback only, and on the network once on', () => {
        expect(listenAddresses(false)).toEqual(['127.0.0.1', '::1']);
        expect(listenAddresses(true)).toEqual(['0.0.0.0', '::1']);
    });

    it('NETWORK-07: answers no mDNS while off', async () => {
        const { mdns } = await startDaemon();
        expect(mdns.starts).toBe(0);
    });

    it('NETWORK-09: says so at GET /api/network, with no link to give a phone', async () => {
        const { port } = await startDaemon();
        const view = JSON.parse((await request('127.0.0.1', port, { path: '/api/network' })).body);
        expect(view).toEqual({
            lan: false,
            fixed: false,
            link: null,
            pcOs: process.platform === 'win32' ? 'windows' : 'other',
            /* a real daemon, so as the list it ships says */
            windowsGames: WINDOWS_PROGRAMS.length > 0,
            here: true,
            problem: null,
        });
    });
});

describe('what the PC is', () => {
    it.each([
        ['win32', 'windows'],
        ['linux', 'other'],
    ] as const)(
        'OSNET-02: the running daemon reports the current OS (%s) as %s, on any host',
        async (platform, pcOs) => {
            pinned.platform = platform;
            const { port } = await startDaemon();
            const view = JSON.parse(
                (await request('127.0.0.1', port, { path: '/api/network' })).body,
            );
            expect(view.pcOs).toBe(pcOs);
        },
    );

    it.each(['windows', 'other'] as const)(
        'OSNET-02: the switch reports the PC as the OS says: %s',
        async pcOs => {
            const { port, server } = await switchWith({ pcOs });
            const view = JSON.parse(
                (await request('127.0.0.1', port, { path: '/api/network' })).body,
            );
            expect(view.pcOs).toBe(pcOs);
            server.close();
        },
    );
});

describe('whether the core lists Windows games', () => {
    it.each([true, false])(
        'SHELL-58: GET /api/network says windowsGames: %s as the list says',
        async windowsGames => {
            const { port, server } = await switchWith({ pcOs: 'windows', windowsGames });
            const view = JSON.parse(
                (await request('127.0.0.1', port, { path: '/api/network' })).body,
            );
            expect(view.windowsGames).toBe(windowsGames);
            server.close();
        },
    );
});

describe('turning it on', () => {
    it('NETWORK-03: from this computer lets the network in, at once, and is saved', async () => {
        const { port, tmp } = await startDaemon();
        const res = await turn('127.0.0.1', port, true);
        expect(res.status).toBe(200);
        expect(JSON.parse(res.body)).toMatchObject({
            lan: true,
            link: expect.any(String),
            here: true,
        });
        expect(await answers(LAN, port)).toBe(true);
        expect(await answers('::1', port)).toBe(true);
        /* a paired phone is told it isn't the PC (NETWORK-10); an unpaired one is told nothing */
        const cookie = await pairPhone(port);
        const seen = JSON.parse(
            (
                await request(LAN, port, {
                    path: '/api/network',
                    secure: true,
                    headers: { cookie },
                })
            ).body,
        );
        expect(seen).toMatchObject({ lan: true, here: false });
        expect((await request(LAN, port, { path: '/api/network', secure: true })).status).toBe(403);
        const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'config.json'), 'utf8'));
        expect(saved.lanAccess).toBe(true);
    });

    it('NETWORK-05: a GameSlate started with it saved on listens on the network', async () => {
        const { port } = await startDaemon({ saved: true });
        expect(await answers(LAN, port)).toBe(true);
    });

    it('NETWORK-03: from IPv6 loopback works too', async () => {
        const { port } = await startDaemon();
        expect((await turn('::1', port, true)).status).toBe(200);
        expect(await answers(LAN, port)).toBe(true);
    });

    it('NETWORK-03: from another device is refused, whatever its headers say', async () => {
        /* on, so "a phone" (the network address) can ask at all */
        const { port } = await startDaemon({ saved: true });
        const forged = {
            'x-forwarded-for': '127.0.0.1',
            'x-real-ip': '127.0.0.1',
            forwarded: 'for=127.0.0.1',
            host: `localhost:${port}`,
        };
        /* over plain http from the network the switch isn't a route at all (PAIRING-82): the landing
         * page answers */
        expect((await turn(LAN, port, true, forged)).status).toBe(404);
        /* over https, a device with no cookie is refused by its level, a paired one by the body */
        const secure = { ...forged, host: `${HTTPS_NAME}:${port}` };
        const unpaired = await request(LAN, port, {
            method: 'POST',
            path: '/api/network',
            body: JSON.stringify({ lan: true }),
            headers: { 'content-type': 'application/json', ...secure },
            secure: true,
        });
        expect([unpaired.status, JSON.parse(unpaired.body).error]).toEqual([403, ONLY_PAIRED]);
        const cookie = await pairPhone(port);
        const paired = await request(LAN, port, {
            method: 'POST',
            path: '/api/network',
            body: JSON.stringify({ lan: true }),
            headers: { 'content-type': 'application/json', cookie, ...secure },
            secure: true,
        });
        expect(paired.status).toBe(403);
        expect(JSON.parse(paired.body).error).toMatch(/only from GameSlate on the PC itself/);
    });

    it.each([
        ['127.0.0.1', 'localhost'],
        ['127.0.0.1', '127.0.0.1'],
        ['::1', '[::1]'],
    ])('NETWORK-03: from this computer (%s) with a Host of %s works', async (from, name) => {
        const { port } = await startDaemon();
        const res = await turn(from, port, true, { host: `${name}:${port}` });
        expect(res.status).toBe(200);
        expect(JSON.parse(res.body)).toMatchObject({ lan: true, here: true });
    });

    it("NETWORK-03 (#46): a loopback socket naming the PC's network address is refused", async () => {
        /* a proxy on the PC forwards a phone's request from loopback, under the phone's Host */
        const { port } = await startDaemon();
        const asked = await turn('127.0.0.1', port, true, { host: `${LAN}:${port}` });
        /* not the PC (PAIRING-10): an unpaired device, refused by its level (PAIRING-69) */
        expect(asked.status).toBe(403);
        expect(JSON.parse(asked.body).error).toBe(ONLY_PAIRED);
        expect(await answers(LAN, port)).toBe(false);
        const seen = await request('127.0.0.1', port, {
            path: '/api/network',
            headers: { host: `${LAN}:${port}` },
        });
        expect([seen.status, JSON.parse(seen.body).error]).toEqual([403, ONLY_PAIRED]);
    });

    it.each(PROXY_HEADERS)(
        'NETWORK-03, NETWORK-10 (#46): a loopback socket carrying %j is refused, as an unpaired device',
        async header => {
            const { port } = await startDaemon();
            const asked = await turn('127.0.0.1', port, true, header);
            expect(asked.status).toBe(403);
            expect(await answers(LAN, port)).toBe(false);
            const seen = await request('127.0.0.1', port, {
                path: '/api/network',
                headers: header,
            });
            expect([seen.status, JSON.parse(seen.body).error]).toEqual([403, ONLY_PAIRED]);
        },
    );

    it("NETWORK-03: from another site's page is refused", async () => {
        const { port } = await startDaemon();
        const res = await turn('127.0.0.1', port, true, { origin: 'https://evil.example' });
        expect(res.status).toBe(403);
        expect(JSON.parse(res.body).error).toBe(CROSS_ORIGIN);
        expect(await answers(LAN, port)).toBe(false);
    });

    it('NETWORK-07: answers mDNS once on, and stops when off', async () => {
        const { port, mdns } = await startDaemon();
        await turn('127.0.0.1', port, true);
        expect(mdns).toEqual({ starts: 1, stops: 0 });
        await turn('127.0.0.1', port, false);
        expect(mdns).toEqual({ starts: 1, stops: 1 });
    });

    it("NETWORK-07: the daemon's own responder answers for its own gameslate-<pc>.local, with the LAN address a phone is given", async () => {
        const { port } = await startDaemon({ ownMdns: true });
        await turn('127.0.0.1', port, true);
        expect(responder.calls).toEqual([[hostIdentity(os.hostname()).mdnsFqdn, getPrimaryLanIp]]);
    });

    it('NETWORK-06: keeps the connections this computer already has', async () => {
        const { port } = await startDaemon();
        const local = await openSocket('127.0.0.1', port);
        await turn('127.0.0.1', port, true);
        await turn('127.0.0.1', port, false);
        expect(await stillAnswers(local)).toBe(true);
        local.close();
    });

    it('NETWORK-03: a body that is not { lan } is refused', async () => {
        const { port } = await startDaemon();
        const res = await request('127.0.0.1', port, {
            method: 'POST',
            path: '/api/network',
            body: JSON.stringify({ lan: 'yes' }),
        });
        expect(res.status).toBe(400);
        expect(await answers(LAN, port)).toBe(false);
    });
});

describe("turning it on as the PC's own act, with no page (FIRSTRUN-04)", () => {
    it('FIRSTRUN-04: lets the network in, saved, as the button does, and a second call changes nothing', async () => {
        const { daemon, port, tmp } = await startDaemon({ claimed: false });
        expect(await daemon.connect.fromPc()).toEqual({
            network: 'left-off',
            problem: null,
        });
        expect(await answers(LAN, port)).toBe(false);
        /* a primary device first: the PC's own page claims */
        expect(
            (
                await request('127.0.0.1', port, {
                    method: 'POST',
                    path: '/api/pairing/claim',
                    body: '{}',
                })
            ).status,
        ).toBe(200);
        expect(await daemon.connect.fromPc()).toEqual({ network: 'on', problem: null });
        expect(await answers(LAN, port)).toBe(true);
        expect(daemon.lanAccess).toBe(true);
        expect(JSON.parse(fs.readFileSync(path.join(tmp, 'config.json'), 'utf8')).lanAccess).toBe(
            true,
        );
        expect(await daemon.connect.fromPc()).toEqual({ network: 'on', problem: null });
    });

    it('FIRSTRUN-07: where the service keeps the network on, it only says it is on', async () => {
        const { daemon } = await startDaemon({ fixed: true });
        await request('127.0.0.1', daemon.port, {
            method: 'POST',
            path: '/api/pairing/claim',
            body: '{}',
        });
        expect(await daemon.connect.fromPc()).toEqual({ network: 'on', problem: null });
        expect(daemon.lanAccess).toBe(true);
    });
});

describe('turning it off', () => {
    it('NETWORK-04, PAIRING-82: from the PC or a paired device, answers, then closes every network connection and refuses new ones; plain http from the network cannot', async () => {
        const { port, tmp } = await startDaemon({ saved: true });
        const cookie = await pairPhone(port);
        const phone = await openSocket(LAN, port, cookie);
        const local = await openSocket('127.0.0.1', port);
        expect(await loopbackHandshake(port)).toBe('handshake');
        /* plain http from the network reaches no switch: the landing page answers, nothing changes */
        expect((await turn(LAN, port, false)).status).toBe(404);
        expect(await answers(LAN, port)).toBe(true);
        /* the switch turned off from the paired phone itself, over https with its cookie */
        const res = await request(LAN, port, {
            method: 'POST',
            path: '/api/network',
            body: JSON.stringify({ lan: false }),
            headers: {
                'content-type': 'application/json',
                cookie,
                host: `${HTTPS_NAME}:${port}`,
            },
            secure: true,
        });
        expect(res.status).toBe(200);
        expect(JSON.parse(res.body)).toMatchObject({ lan: false, link: null });
        await closed(phone);
        expect(await answers(LAN, port)).toBe(false);
        expect(await answers('127.0.0.1', port)).toBe(true);
        /* TLS is answered only while on (PAIRING-01), though the https server is kept */
        expect(await loopbackHandshake(port)).toBe('closed');
        expect(await stillAnswers(local)).toBe(true);
        const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'config.json'), 'utf8'));
        expect(saved.lanAccess).toBe(false);
        local.close();
    });
});

describe('kept on by the service (GAMESLATE_NETWORK_ACCESS=always)', () => {
    it('NETWORK-08: listens on the network, says it is fixed, and refuses to turn off', async () => {
        const { port, mdns } = await startDaemon({ fixed: true });
        expect(await answers(LAN, port)).toBe(true);
        expect(mdns.starts).toBe(1);
        const view = JSON.parse((await request('127.0.0.1', port, { path: '/api/network' })).body);
        expect(view).toMatchObject({ lan: true, fixed: true });
        const res = await turn('127.0.0.1', port, false);
        expect(res.status).toBe(409);
        /* NETWORK-14: the PC's own browser is the primary (pairing.md, decided 2026-12-18) */
        expect(JSON.parse(res.body)).toEqual({
            error: 'this PC keeps the network on: its service setting says so',
        });
        expect(await answers(LAN, port)).toBe(true);
    });

    it('NETWORK-08: is read from the environment, and a value it does not take stops the start', () => {
        expect(fixedOnByEnv({})).toBe(false);
        expect(fixedOnByEnv({ [NETWORK_ACCESS_ENV]: '' })).toBe(false);
        expect(fixedOnByEnv({ [NETWORK_ACCESS_ENV]: 'always' })).toBe(true);
        for (const typo of ['1', 'on', 'Always', 'lan'])
            expect(() => fixedOnByEnv({ [NETWORK_ACCESS_ENV]: typo })).toThrow(/takes "always"/);
    });
});

describe('while the PC turns it off', () => {
    it('NETWORK-04: a slow request from the network holds nothing up', async () => {
        const { port } = await startDaemon({ saved: true });
        /* a POST from "a phone" that never finishes sending its body */
        const drip = http.request({
            host: LAN,
            port,
            method: 'POST',
            path: '/api/network',
            agent: false,
            headers: { host: `${LAN}:${port}`, 'content-length': '50' },
        });
        drip.on('error', () => undefined);
        drip.write('{"lan":');
        await new Promise(resolve => setTimeout(resolve, 100));
        const res = await turn('127.0.0.1', port, false);
        expect(res.status).toBe(200);
        expect(await answers(LAN, port)).toBe(false);
        drip.destroy();
    });
});

describe('isLoopbackAddress', () => {
    it.each([
        ['127.0.0.1', true],
        ['127.4.5.6', true],
        ['::1', true],
        ['::ffff:127.0.0.1', true],
        ['::FFFF:127.0.0.1', true],
        ['192.168.1.20', false],
        ['10.0.0.1', false],
        ['::ffff:192.168.1.20', false],
        ['fe80::1', false],
        ['0.0.0.0', false],
        ['127.0.0.1.evil', false],
        ['', false],
        [undefined, false],
    ])('NETWORK-03: %s is loopback: %s', (address, loopback) => {
        expect(isLoopbackAddress(address)).toBe(loopback);
    });
});

describe('isThisComputer: a loopback socket, a loopback Host, no proxy header (PAIRING-10)', () => {
    const asking = (remoteAddress: string | undefined, headers: Record<string, string>) => ({
        socket: { remoteAddress },
        headers,
    });
    it.each([
        ['127.0.0.1', 'localhost:4310', true],
        ['127.0.0.1', 'LOCALHOST', true],
        ['127.0.0.1', '127.0.0.1:4310', true],
        ['127.0.0.1', '127.4.5.6', true],
        ['::ffff:127.0.0.1', '127.0.0.1:4310', true],
        ['::1', '[::1]:4310', true],
        ['127.0.0.1', '[::ffff:127.0.0.1]:4310', true],
        ['127.0.0.1', 'chimeraos.local:4310', false],
        ['127.0.0.1', '192.168.1.250:4310', false],
        ['127.0.0.1', 'localhost.evil.example', false],
        ['127.0.0.1', '127.0.0.1.evil.example', false],
        ['192.168.1.20', 'localhost:4310', false],
        [undefined, 'localhost:4310', false],
    ])('NETWORK-03: a socket from %s with Host %s is this computer: %s', (from, host, here) => {
        expect(isThisComputer(asking(from, { host }))).toBe(here);
    });

    it('NETWORK-03: an ordinary header beside a loopback Host is still this computer', () => {
        expect(
            isThisComputer(
                asking('127.0.0.1', { host: 'localhost:4310', 'x-requested-with': 'fetch' }),
            ),
        ).toBe(true);
    });

    it('NETWORK-03: a request with no Host is not this computer', () => {
        expect(isThisComputer(asking('127.0.0.1', {}))).toBe(false);
    });

    it.each(PROXY_HEADERS)('NETWORK-03 (#46): a loopback request carrying %j is not', header => {
        expect(isThisComputer(fromPc)).toBe(true);
        expect(isThisComputer({ ...fromPc, headers: { ...fromPc.headers, ...header } })).toBe(
            false,
        );
    });
});

describe('isNoIpv6', () => {
    const err = (code: string) => Object.assign(new Error(code), { code });
    it.each([
        ['::1', 'EADDRNOTAVAIL', true],
        ['::1', 'EAFNOSUPPORT', true],
        ['::1', 'EADDRINUSE', false],
        ['127.0.0.1', 'EADDRNOTAVAIL', false],
        ['0.0.0.0', 'EAFNOSUPPORT', false],
    ])(
        'NETWORK-02: a failed listen on %s with %s is only "no IPv6 here": %s',
        (address, code, skip) => {
            expect(isNoIpv6(address, err(code))).toBe(skip);
        },
    );
});

/* Not a budget: RSA 2048 keys take from 50 ms to seconds on a loaded machine. */
const KEYGEN_TIMEOUT_MS = 60_000;

/** A stand-in for GameSlate's certificate's check (PAIRING-20). */
const FINGERPRINT =
    'AAAA BBBB CCCC DDDD EEEE FFFF 0000 1111 2222 3333 4444 5555 6666 7777 8888 9999';
const AUTHORITY = { fingerprint: FINGERPRINT, validUntil: '2046-12-13', endsEarly: false };

/* The switch with listeners that fail on cue, behind a bare server that routes only it. */
async function switchWith(o: {
    listenOn?: (addresses: readonly string[]) => Promise<void>;
    save?: (lan: boolean) => void;
    lan?: boolean;
    fixed?: boolean;
    /** https's start: resolves unless a test makes it fail */
    httpsStart?: () => Promise<void>;
    addressLink?: string | null;
    /** what the OS says the PC is (`Os.network.pcOs`) */
    pcOs?: 'windows' | 'other';
    /** whether the core's list of Windows games has any (SHELL-58) */
    windowsGames?: boolean;
    /** whether https's last minute check failed (PAIRING-39) */
    checkFailed?: () => boolean;
    /** the developer build: this computer only */
    loopbackOnly?: boolean;
    /** whether GameSlate has a primary device (FIRSTRUN-04); unset: the switch is not asked */
    hasMain?: () => boolean;
    /** `gameslate certificate reset`'s (PAIRING-35) */
    resetCertificate?: () => Omit<CertificateReset, 'landing'>;
}) {
    const listened: Array<readonly string[]> = [];
    const saved: boolean[] = [];
    const https = { starts: 0, stops: 0 };
    const access = new NetworkAccess({
        saved: o.lan ?? false,
        fixed: o.fixed ?? false,
        loopbackOnly: o.loopbackOnly,
        ...(o.hasMain ? { hasMain: o.hasMain } : {}),
        listeners: {
            listenOn: async addresses => {
                listened.push(addresses);
                await o.listenOn?.(addresses);
            },
            closeOutsideLoopback: () => undefined,
            close: () => Promise.resolve(),
            listeningPort: 0,
        },
        https: {
            start: async () => {
                https.starts++;
                await o.httpsStart?.();
            },
            stop: () => void https.stops++,
            httpsName: 'gamingpc.local',
            facts: hostname => ({ httpsName: 'gamingpc.local', authority: null, hostname }),
            get checkFailed() {
                return o.checkFailed?.() ?? false;
            },
            findAuthorityCheck: () => AUTHORITY,
            resetCertificate: () => {
                if (o.resetCertificate === undefined) throw new Error('not used in this test');
                return o.resetCertificate();
            },
        },
        save: lan => {
            saved.push(lan);
            o.save?.(lan);
        },
        startMdns: () => () => undefined,
        link: () => 'http://192.168.1.20:4310/',
        addressLink: () => o.addressLink ?? null,
        secureLink: () => 'https://gamingpc.local:4310/',
        pcOs: () => o.pcOs ?? 'other',
        windowsGames: () => o.windowsGames ?? false,
        log: () => undefined,
    });
    const server = http.createServer((req, res) => {
        const route = access.routes().find(r => r.method === req.method);
        route?.handle(req, res, '');
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    return { access, listened, saved, port, server, https };
}

describe('no primary device, nothing is let in (FIRSTRUN-04)', () => {
    it('FIRSTRUN-04: with no primary device the page’s own press is refused, before https starts, and saves nothing', async () => {
        const s = await switchWith({ hasMain: () => false });
        await s.access.start();
        const res = await turn('127.0.0.1', s.port, true);
        s.server.close();
        expect(res.status).toBe(500);
        expect(JSON.parse(res.body).error).toBe(NO_MAIN_TO_LET_IN);
        /* a code of its own, for the page to act on, not its words */
        expect(JSON.parse(res.body).code).toBe(NO_PRIMARY_CODE);
        expect(s.https.starts).toBe(0);
        expect(s.saved).toEqual([]);
        expect(s.access.isOn).toBe(false);
        expect(s.listened).toEqual([listenAddresses(false)]);
    });

    it('FIRSTRUN-04: the PC’s own act (the tray, the command) is refused the same way', async () => {
        const s = await switchWith({ hasMain: () => false });
        await s.access.start();
        s.server.close();
        expect(await s.access.turnOnForPc()).toBe(NO_MAIN_TO_LET_IN);
        expect(s.access.isOn).toBe(false);
    });

    it('FIRSTRUN-04: a Factory reset that lands while https starts stops it just before it listens', async () => {
        let main = true;
        const s = await switchWith({
            hasMain: () => main,
            httpsStart: () => {
                /* the reset comes in the time https takes */
                main = false;
                return Promise.resolve();
            },
        });
        await s.access.start();
        s.server.close();
        expect(await s.access.turnOnForPc()).toBe(NO_MAIN_TO_LET_IN);
        expect(s.access.isOn).toBe(false);
        expect(s.saved).toEqual([]);
        expect(s.listened).toEqual([listenAddresses(false)]);
        expect(s.https.stops).toBe(1);
    });

    it('FIRSTRUN-04: the PC’s own act is refused by a developer build, and where the service keeps it on it only says so', async () => {
        const dev = await switchWith({ loopbackOnly: true, hasMain: () => true });
        await dev.access.start();
        dev.server.close();
        expect(await dev.access.turnOnForPc()).toBe(
            'this developer build listens on this computer only',
        );
        expect(dev.https.starts).toBe(0);
        expect(dev.access.isOn).toBe(false);
        const fixed = await switchWith({ fixed: true, hasMain: () => true });
        await fixed.access.start();
        fixed.server.close();
        const starts = fixed.https.starts;
        expect(await fixed.access.turnOnForPc()).toBeNull();
        expect(fixed.https.starts).toBe(starts);
        expect(fixed.saved).toEqual([]);
    });

    it('FIRSTRUN-04: with a primary device it is let in', async () => {
        const s = await switchWith({ hasMain: () => true });
        await s.access.start();
        s.server.close();
        expect(await s.access.turnOnForPc()).toBeNull();
        expect(s.access.isOn).toBe(true);
    });

    it('FIRSTRUN-04: on a running daemon, a Factory reset after the claim shuts the page’s press out too', async () => {
        const { daemon, port } = await startDaemon();
        const post = (route: string, body: object) =>
            request('127.0.0.1', port, { method: 'POST', path: route, body: JSON.stringify(body) });
        expect((await post('/api/pairing/reset', {})).status).toBe(200);
        const turned = await post('/api/network', { lan: true });
        expect(turned.status).toBe(500);
        expect(JSON.parse(turned.body).error).toBe(NO_MAIN_TO_LET_IN);
        expect(JSON.parse(turned.body).code).toBe(NO_PRIMARY_CODE);
        expect(daemon.lanAccess).toBe(false);
        expect(await answers(LAN, port)).toBe(false);
    });
});

describe('the developer build listens on this computer only (WINGAME-20)', () => {
    it('WINGAME-20: it starts off even where the setting was saved on, and turning it on is refused and saves nothing', async () => {
        const s = await switchWith({ lan: true, loopbackOnly: true });
        await s.access.start();
        expect(s.listened).toEqual([listenAddresses(false)]);
        expect(s.access.isOn).toBe(false);
        const res = await turn('127.0.0.1', s.port, true);
        s.server.close();
        expect(res.status).toBe(409);
        expect(JSON.parse(res.body).error).toMatch(/developer build/);
        expect(JSON.parse(res.body).code).toBeUndefined();
        expect(s.saved).toEqual([]);
        expect(s.access.isOn).toBe(false);
    });
});

describe('when a listener or the save fails', () => {
    it("NETWORK-09: turning on where the network can't be listened on goes back to this computer, unsaved, and says why", async () => {
        const s = await switchWith({
            listenOn: a =>
                a.includes('0.0.0.0')
                    ? Promise.reject(new Error('listen EADDRINUSE 0.0.0.0:4310'))
                    : Promise.resolve(),
        });
        const res = await turn('127.0.0.1', s.port, true);
        s.server.close();
        expect(res.status).toBe(500);
        expect(JSON.parse(res.body).error).toBe(
            "GameSlate couldn't listen on the network: listen EADDRINUSE 0.0.0.0:4310",
        );
        expect(s.listened.at(-1)).toEqual(listenAddresses(false));
        expect(s.saved).toEqual([true, false]);
        expect(s.access.isOn).toBe(false);
        /* https's minute checks stop with it */
        expect(s.https).toEqual({ starts: 1, stops: 1 });
    });

    it('LINUXINSTALL-38: a taken port reads as one sentence in Settings, with a single full stop', async () => {
        const s = await switchWith({
            listenOn: () => Promise.reject(new PortTakenError(4310)),
        });
        await turn('127.0.0.1', s.port, true);
        s.server.close();
        expect(s.access.view(fromPc).problem).toBe(
            "GameSlate couldn't listen on this computer: Another program is using port 4310. Restart GameSlate.",
        );
    });

    it("PAIRING-01: turning on where https can't start refuses, listens on the network not at all, and saves nothing", async () => {
        const s = await switchWith({
            httpsStart: () => Promise.reject(new Error("GameSlate's certificate is half there")),
        });
        const res = await turn('127.0.0.1', s.port, true);
        s.server.close();
        expect(res.status).toBe(500);
        expect(JSON.parse(res.body).error).toBe(
            "GameSlate couldn't make its https certificate: GameSlate's certificate is half there",
        );
        expect(s.listened).toEqual([]);
        expect(s.saved).toEqual([]);
        expect(s.access.isOn).toBe(false);
    });

    it("PAIRING-01: started saved on where https can't start, listens on this computer only and says why", async () => {
        const s = await switchWith({
            lan: true,
            httpsStart: () => Promise.reject(new Error('unreadable')),
        });
        await s.access.start();
        s.server.close();
        expect(s.listened).toEqual([listenAddresses(false)]);
        expect(s.access.isOn).toBe(false);
        expect(s.access.view(fromPc).problem).toBe(
            "GameSlate couldn't start https, so other devices can't connect: unreadable",
        );
    });

    it("PAIRING-35: a certificate reset clears the https start's problem, and gives the landing link only while on", async () => {
        const made: Omit<CertificateReset, 'landing'> = {
            made: { name: 'GameSlate on gamingpc 2026-12-19', ...AUTHORITY },
            replaced: { kind: 'unreadable', why: 'unreadable' },
        };
        const s = await switchWith({
            lan: true,
            httpsStart: () => Promise.reject(new Error('unreadable')),
            resetCertificate: () => made,
        });
        await s.access.start();
        s.server.close();
        expect(s.access.view(fromPc).problem).toMatch(/couldn't start https/);
        expect(s.access.resetCertificate()).toEqual({ ...made, landing: null });
        expect(s.access.view(fromPc).problem).toBeNull();
        /* while on, the landing link a device opens to install the new one */
        const on = await switchWith({ lan: true, resetCertificate: () => made });
        await on.access.start();
        on.server.close();
        expect(on.access.resetCertificate().landing).toBe('http://192.168.1.20:4310/');
    });

    it("PAIRING-01: kept on by the service where https can't start, the start fails", async () => {
        const s = await switchWith({
            fixed: true,
            httpsStart: () => Promise.reject(new Error('unreadable')),
        });
        await expect(s.access.start()).rejects.toThrow('unreadable');
        s.server.close();
        expect(s.listened).toEqual([]);
    });

    it("NETWORK-04: turning off shuts the network out even when the switch can't be saved, and says so", async () => {
        const s = await switchWith({
            lan: true,
            save: lan => {
                if (!lan) throw new Error('EROFS');
            },
        });
        const res = await turn('127.0.0.1', s.port, false);
        s.server.close();
        expect(res.status).toBe(500);
        expect(JSON.parse(res.body).error).toMatch(
            /shut out, but the switch couldn't be saved.*EROFS/,
        );
        expect(s.access.isOn).toBe(false);
        await vi.waitFor(() => expect(s.listened.at(-1)).toEqual(listenAddresses(false)));
    });

    it("NETWORK-09: a loopback listener that can't be opened is said by every answer after", async () => {
        const s = await switchWith({
            lan: true,
            listenOn: a =>
                a.includes('127.0.0.1')
                    ? Promise.reject(new Error('listen EADDRINUSE 127.0.0.1:4310'))
                    : Promise.resolve(),
        });
        await turn('127.0.0.1', s.port, false);
        await vi.waitFor(() =>
            expect(s.access.view(fromPc).problem).toMatch(
                /couldn't listen on this computer: listen EADDRINUSE/,
            ),
        );
        s.server.close();
    });
});

describe('admits', () => {
    it.each([
        [false, '192.168.1.20', false],
        [false, '127.0.0.1', true],
        [false, '::ffff:127.0.0.1', true],
        [false, undefined, false],
        [true, '192.168.1.20', true],
    ])(
        'NETWORK-04: switch on %s, a connection from %s is served: %s',
        async (lan, remote, served) => {
            const s = await switchWith({ lan });
            s.server.close();
            expect(s.access.admits({ remoteAddress: remote })).toBe(served);
        },
    );

    it('NETWORK-04: a request or upgrade from the network while off is closed unanswered', () => {
        const server = http.createServer();
        const context = vi.fn(() => {
            throw new Error('served');
        });
        serveOn(server, {
            network: () => ({ admits: () => false }),
            context,
            wss: new WebSocketServer({ noServer: true }),
            ws: {
                live: newLiveSession(),
                clients: new Set(),
                policy: { hostname: 'h', mdnsFqdn: 'h.local', extraHosts: [] },
                store: new PlayerStore(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-serve-'))),
                packs: () => new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
                broadcast: () => undefined,
                sockets: new SocketCounts(),
            },
        });
        const socket = { remoteAddress: '192.168.1.20', destroy: vi.fn() };
        server.emit('request', { socket }, {});
        server.emit('upgrade', { socket }, socket, Buffer.alloc(0));
        expect(socket.destroy).toHaveBeenCalledTimes(2);
        expect(context).not.toHaveBeenCalled();
    });
});

describe('addressLink', () => {
    it("PAIRING-36: the switch's answer carries the address link while on, and none while off", async () => {
        const link = 'http://192.168.1.250:4310/';
        const asked = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'localhost' } };
        const on = await switchWith({ lan: true, addressLink: link });
        on.server.close();
        expect(on.access.view(asked)).toMatchObject({ lan: true, addressLink: link });
        const off = await switchWith({ lan: false, addressLink: link });
        off.server.close();
        expect(off.access.view(asked)).not.toHaveProperty('addressLink');
    });

    it.each([
        ['192.168.1.250', 'http://192.168.1.250:4310/'],
        ['fd00::5', 'http://[fd00::5]:4310/'],
        [null, null],
    ])('PAIRING-36: the landing page by %s is %s', (address, link) => {
        expect(addressLink(address, 4310)).toBe(link);
    });
});

describe('where it stands (PAIRING-20, 39)', () => {
    const fromPhone = {
        socket: { remoteAddress: '192.168.1.20' },
        headers: { host: 'gamingpc.local:4310' },
    };

    it("PAIRING-20: gives the PC's own page the secure link and GameSlate's certificate, and another device no certificate", async () => {
        const s = await switchWith({ lan: true });
        s.server.close();
        expect(s.access.view(fromPc)).toMatchObject({
            secureLink: 'https://gamingpc.local:4310/',
            authority: AUTHORITY,
        });
        expect(s.access.viewForPc()).toMatchObject({ here: true, authority: AUTHORITY });
        const seen = s.access.view(fromPhone);
        expect(seen).toMatchObject({ lan: true, here: false });
        expect(seen).toHaveProperty('authority', null);
    });

    it('PAIRING-39: says a failed minute check, without its reason, while it lasts', async () => {
        const failed = { now: true };
        const s = await switchWith({ lan: true, checkFailed: () => failed.now });
        s.server.close();
        const words =
            "GameSlate couldn't check this PC's secure address just now, so it keeps using https://gamingpc.local:4310/. It tries again every minute.";
        expect(s.access.view(fromPc)).toHaveProperty('checkProblem', words);
        expect(s.access.view(fromPhone)).toHaveProperty('checkProblem', words);
        failed.now = false;
        expect(s.access.view(fromPc)).toHaveProperty('checkProblem', null);
    });

    it(
        "PAIRING-20: a started daemon's own view carries GameSlate's certificate's fingerprint and end, as the file holds them",
        async () => {
            const { daemon, port, tmp } = await startDaemon({ saved: true, claimed: false });
            const pem = fs.readFileSync(path.join(tmp, 'tls', 'authority.pem'), 'utf8');
            const cert = new X509Certificate(pem);
            const fingerprint = cert.fingerprint256.replaceAll(':', '').match(/.{4}/g)?.join(' ');
            const { network, pairing } = daemon.standing();
            expect(network).toMatchObject({
                lan: true,
                here: true,
                secureLink: `https://${HTTPS_NAME}:${port}/`,
                authority: {
                    fingerprint,
                    validUntil: cert.validToDate.toISOString().slice(0, 10),
                },
                checkProblem: null,
            });
            expect(pairing).toEqual({ asker: 'pc', devices: [], pending: [], main: 'none' });
            /* a phone's answer, over TLS, holds none */
            const cookie = await pairPhone(port);
            const seen = JSON.parse(
                (
                    await request(LAN, port, {
                        path: '/api/network',
                        secure: true,
                        headers: { cookie },
                    })
                ).body,
            );
            expect(seen).toMatchObject({ lan: true, here: false, authority: null });
        },
        KEYGEN_TIMEOUT_MS,
    );
});
