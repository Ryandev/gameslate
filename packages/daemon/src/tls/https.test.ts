import type * as Sources from '@gameslate/sources';
import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { CROSS_ORIGIN } from '../network/access.js';
import { hostIdentity } from '../network/host-names.js';
import { GameSlateDaemon } from '../server.js';
import { isHomeAddress } from './certificate.js';
import { oneNameLocation, secureAddressFor } from './landing-routes.js';

/* the daemon asks the current OS about the network: pinned to the OS the tests run on, or Linux
 * where there is none (a Mac, which GameSlate doesn't support) */
vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return {
        ...actual,
        currentOs: () => actual.osFor(process.platform === 'win32' ? 'win32' : 'linux'),
    };
});

/*
 * https on GameSlate's port (PAIRING-01, 03, 05, 25, 30), against a running daemon with other
 * devices let in. A connection to this machine's own network address comes from that address,
 * not loopback: the test's stand-in for a phone.
 */

/* Not a budget: two RSA 2048 keys are made at the start, which takes seconds on a loaded
 * machine. */
const START_TIMEOUT_MS = 60_000;

function networkAddress(): string {
    for (const addrs of Object.values(os.networkInterfaces())) {
        for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
    }
    throw new Error('these tests need a network address on this machine (none is up)');
}
const LAN = networkAddress();
/* a stand-in for the name avahi publishes */
const HTTPS_NAME = 'gamingpc.local';
const { mdnsFqdn } = hostIdentity(os.hostname());
const APP_PAGE = '<!doctype html><head></head><p>the app</p>';

let daemon: GameSlateDaemon;
let tmp: string;
let port: number;
let authorityPem: string;

beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-https-'));
    fs.writeFileSync(path.join(tmp, 'index.html'), APP_PAGE);
    daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: null,
        network: { saved: true, fixed: false },
        startMdns: () => () => undefined,
        pcNames: () => Promise.resolve({ httpsName: HTTPS_NAME, ip: LAN }),
    });
    await daemon.start();
    port = daemon.port;
    authorityPem = fs.readFileSync(path.join(tmp, 'tls', 'authority.pem'), 'utf8');
}, START_TIMEOUT_MS);

afterAll(async () => {
    await daemon.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
});

type Answer = { status: number; headers: http.IncomingHttpHeaders; body: Buffer };

interface Ask {
    path: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
}

function collect(resolve: (a: Answer) => void) {
    return (res: http.IncomingMessage) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
            resolve({
                status: res.statusCode ?? 0,
                headers: res.headers,
                body: Buffer.concat(chunks),
            }),
        );
    };
}

/** Plain http to `address`, as a device that hasn't set up https sends it. */
function plain(address: string, ask: Ask): Promise<Answer> {
    return new Promise((resolve, reject) => {
        http.request(
            {
                host: address,
                port,
                method: ask.method ?? 'GET',
                path: ask.path,
                agent: false,
                headers: { host: `${address}:${port}`, ...ask.headers },
            },
            collect(resolve),
        )
            .on('error', reject)
            .end(ask.body);
    });
}

/** https to the network address by `name`, trusting only GameSlate's certificate. */
function secure(name: string, ask: Ask, host = `${name}:${port}`): Promise<Answer> {
    return new Promise((resolve, reject) => {
        https
            .request(
                {
                    host: LAN,
                    servername: name,
                    port,
                    ca: authorityPem,
                    method: ask.method ?? 'GET',
                    path: ask.path,
                    agent: false,
                    headers: { host, ...ask.headers },
                },
                collect(resolve),
            )
            .on('error', reject)
            .end(ask.body);
    });
}

let pairedCookie: string | undefined;

/** The cookie of a device the PC paired: the first load's claim over https, made once. Only a
 * paired device gets anything of the player's (PAIRING-69). */
async function paired(): Promise<string> {
    if (pairedCookie !== undefined) return pairedCookie;
    const claim = await secure(HTTPS_NAME, {
        path: '/api/pairing/claim',
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json' },
    });
    expect(claim.status).toBe(200);
    pairedCookie = String(claim.headers['set-cookie']?.[0]).split(';')[0] ?? '';
    return pairedCookie;
}

/** A bare TLS handshake to the network address with the client's own settings: its version,
 * or the error that refused it. */
function handshake(options: tls.ConnectionOptions): Promise<string> {
    return new Promise(resolve => {
        const socket = tls.connect({
            host: LAN,
            port,
            servername: HTTPS_NAME,
            ca: authorityPem,
            ...options,
        });
        socket.once('secureConnect', () => {
            resolve(socket.getProtocol() ?? 'none');
            socket.destroy();
        });
        socket.once('error', e => resolve(`refused: ${e.message}`));
    });
}

describe('https on the network', () => {
    it("PAIRING-01: a client trusting only GameSlate's certificate gets the app by each name", async () => {
        for (const name of [HTTPS_NAME, mdnsFqdn]) {
            const res = await secure(name, { path: '/' }, `${HTTPS_NAME}:${port}`);
            expect(res.status, name).toBe(200);
            expect(res.body.toString()).toContain('<p>the app</p>');
        }
        const ping = await secure(HTTPS_NAME, { path: '/api/ping' });
        expect(JSON.parse(ping.body.toString())).toMatchObject({ ok: true });
    });

    it('PAIRING-01: shares the port with http: the same port answers both', async () => {
        expect((await plain(LAN, { path: '/' })).status).toBe(200);
        expect((await secure(HTTPS_NAME, { path: '/api/ping' })).status).toBe(200);
    });

    it("PAIRING-01: sends the server certificate alone, never GameSlate's with it", async () => {
        /* a client that checks nothing sees only what the server sent */
        const chain = await new Promise<tls.DetailedPeerCertificate>((resolve, reject) => {
            const socket = tls.connect({ host: LAN, port, rejectUnauthorized: false });
            socket.once('secureConnect', () => {
                const peer = socket.getPeerCertificate(true);
                socket.destroy();
                resolve(peer);
            });
            socket.once('error', reject);
        });
        expect(chain.subject.CN).toBe(HTTPS_NAME);
        const issuer: tls.DetailedPeerCertificate | undefined = chain.issuerCertificate;
        expect(issuer === undefined || issuer.fingerprint256 === chain.fingerprint256).toBe(true);
    });

    it('PAIRING-01: a client trusting another authority is refused', async () => {
        const other = await handshake({ ca: [] });
        expect(other).toMatch(/^refused: /);
    });

    it('PAIRING-01: takes TLS 1.3, and TLS 1.2 with ECDHE', async () => {
        expect(await handshake({})).toBe('TLSv1.3');
        expect(
            await handshake({ maxVersion: 'TLSv1.2', ciphers: 'ECDHE-RSA-AES128-GCM-SHA256' }),
        ).toBe('TLSv1.2');
    });

    it('PAIRING-01: refuses TLS 1.1, even from a client that would take any cipher', async () => {
        const old = await handshake({
            minVersion: 'TLSv1.1',
            maxVersion: 'TLSv1.1',
            ciphers: 'ALL:@SECLEVEL=0',
        });
        expect(old).toMatch(/^refused: /);
    });

    it.each([['AES128-GCM-SHA256'], ['AES256-SHA256'], ['DHE-RSA-AES128-GCM-SHA256']])(
        'PAIRING-01: refuses TLS 1.2 without ECDHE (%s)',
        async cipher => {
            const res = await handshake({ maxVersion: 'TLSv1.2', ciphers: cipher });
            expect(res).toMatch(/^refused: /);
        },
    );
});

describe('plain http from the network', () => {
    it('PAIRING-03: answers the landing page at /', async () => {
        const res = await plain(LAN, { path: '/' });
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
        expect(res.body.toString()).toContain('<h1>Set up this device</h1>');
        expect(res.body.toString()).not.toContain('the app');
        expect(res.headers['content-security-policy']).toMatch(/default-src 'none'/);
    });

    it.each([
        ['the one https name', () => `${HTTPS_NAME}:${port}`, () => `${HTTPS_NAME}:${port}`],
        ["the PC's other .local name", () => `${mdnsFqdn}:${port}`, () => `${HTTPS_NAME}:${port}`],
        ['its address', () => `${LAN}:${port}`, () => `${LAN}:${port}`],
    ])(
        'PAIRING-05: opened on %s, continues to https on the name the certificate holds',
        async (_, opened, continues) => {
            const res = await plain(LAN, { path: '/', headers: { host: opened() } });
            expect(res.body.toString()).toContain(`data-secure="https://${continues()}/"`);
        },
    );

    it('PAIRING-36: opened by address, tries the one name first and tells an iPhone or iPad to use it', async () => {
        const byAddress = (await plain(LAN, { path: '/' })).body.toString();
        expect(byAddress).toContain(`data-named="https://${HTTPS_NAME}:${port}/"`);
        expect(byAddress).toContain('On iPhone and iPad, GameSlate works only by its name');
        expect(byAddress).toContain(`href="http://${HTTPS_NAME}:${port}/"`);
        const byName = (
            await plain(LAN, { path: '/', headers: { host: `${HTTPS_NAME}:${port}` } })
        ).body.toString();
        expect(byName).not.toContain('data-named="');
        expect(byName).not.toContain('works only by its name');
    });

    it.each([
        ['/healthz'],
        ['/index.html'],
        ['/api/plugins'],
        ['/api/network'],
        ['/assets/app.js'],
        ['/tls-probe.png'],
    ])('PAIRING-03: sends %s to the landing page', async target => {
        const res = await plain(LAN, { path: target });
        expect(res.status).toBe(302);
        expect(res.headers.location).toBe('/');
    });

    it('PAIRING-03: refuses a change other than turning the switch off', async () => {
        const res = await plain(LAN, {
            path: '/api/problems',
            method: 'POST',
            body: '{}',
            headers: { 'content-type': 'application/json' },
        });
        expect(res.status).toBe(404);
    });

    it('PAIRING-03: a HEAD of the landing page is answered, not sent round to itself', async () => {
        const res = await plain(LAN, { path: '/', method: 'HEAD' });
        expect(res.status).toBe(404);
    });

    it('PAIRING-03, 69: refuses the live socket to plain http from the network and to an unpaired device; loopback and a paired device on https open', async () => {
        const outcome = async (url: string, options: object = {}) => {
            const ws = new WebSocket(url, options);
            const said = await new Promise<string>(resolve => {
                ws.on('open', () => resolve('open'));
                ws.on('unexpected-response', (_req, res) => resolve(`status ${res.statusCode}`));
                ws.on('error', e => resolve(`error ${e.message}`));
            });
            ws.terminate();
            return said;
        };
        expect(await outcome(`ws://${LAN}:${port}/ws`)).toBe('status 403');
        expect(await outcome(`ws://127.0.0.1:${port}/ws`)).toBe('open');
        /* ws hands `servername` and `ca` to TLS, though its types don't list them */
        const phone = { ca: authorityPem, servername: HTTPS_NAME };
        expect(await outcome(`wss://${LAN}:${port}/ws`, phone)).toBe('status 403');
        const withCookie = { ...phone, headers: { cookie: await paired() } };
        expect(await outcome(`wss://${LAN}:${port}/ws`, withCookie)).toBe('open');
    });

    it('PAIRING-33: the probe image is served over https', async () => {
        const res = await secure(HTTPS_NAME, { path: '/tls-probe.png?try=3' });
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('image/png');
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body.subarray(0, 8)).toEqual(
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        );
    });

    it('PAIRING-03: on loopback, http answers the whole app as before', async () => {
        expect((await plain('127.0.0.1', { path: '/' })).body.toString()).toContain(
            '<p>the app</p>',
        );
        expect((await plain('127.0.0.1', { path: '/healthz' })).status).toBe(200);
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        await new Promise<void>((resolve, reject) => {
            ws.on('open', () => resolve());
            ws.on('error', reject);
        });
        ws.close();
    });
});

describe("GameSlate's certificate", () => {
    it('PAIRING-30: is served over http and https as DER, and only it', async () => {
        for (const res of [
            await plain(LAN, { path: '/gameslate.crt' }),
            await secure(HTTPS_NAME, { path: '/gameslate.crt' }),
        ]) {
            expect(res.status).toBe(200);
            expect(res.headers['content-type']).toBe('application/x-x509-ca-cert');
            expect(res.headers['content-disposition']).toBe(
                `attachment; filename="gameslate-${hostIdentity(os.hostname()).hostname}.crt"`,
            );
            expect(res.headers['cache-control']).toBe('no-store');
            expect(res.body.toString('latin1')).not.toMatch(/PRIVATE KEY|BEGIN/);
            const served = new X509Certificate(res.body);
            expect(served.ca).toBe(true);
            expect(served.raw.equals(new X509Certificate(authorityPem).raw)).toBe(true);
        }
    });

    it('PAIRING-30: is the one that signed the server certificate', async () => {
        const served = new X509Certificate((await plain(LAN, { path: '/gameslate.crt' })).body);
        const leaf = await new Promise<X509Certificate>((resolve, reject) => {
            const socket = tls.connect({
                host: LAN,
                port,
                servername: HTTPS_NAME,
                ca: authorityPem,
            });
            socket.once('secureConnect', () => {
                const peer = socket.getPeerX509Certificate();
                socket.destroy();
                if (peer === undefined) reject(new Error('no certificate'));
                else resolve(peer);
            });
            socket.once('error', reject);
        });
        expect(leaf.ca).toBe(false);
        expect(leaf.checkIssued(served)).toBe(true);
        expect(leaf.verify(served.publicKey)).toBe(true);
    });
});

describe('the Origin over TLS', () => {
    /* as a paired device: the level is checked before the Origin (PAIRING-43), so the Origin check
     * is met only by a device that passes the level */
    const askOn = async (origin: string | undefined) =>
        secure(HTTPS_NAME, {
            path: '/api/network',
            method: 'POST',
            body: JSON.stringify({ lan: true }),
            headers: {
                'content-type': 'application/json',
                cookie: await paired(),
                ...(origin === undefined ? {} : { origin }),
            },
        });

    it('PAIRING-25: refuses a change from the http landing page on the same host and port', async () => {
        const res = await askOn(`http://${HTTPS_NAME}:${port}`);
        expect(res.status).toBe(403);
        expect(JSON.parse(res.body.toString()).error).toBe(CROSS_ORIGIN);
    });

    it('PAIRING-25: takes the https page itself, or no Origin, as far as the Origin goes', async () => {
        /* { lan: true } from the network is refused next, by NETWORK-03: past the Origin check */
        for (const origin of [`https://${HTTPS_NAME}:${port}`, undefined]) {
            const res = await askOn(origin);
            expect(res.status).toBe(403);
            expect(JSON.parse(res.body.toString()).error).not.toBe(CROSS_ORIGIN);
        }
    });

    it.each([
        ['http', false],
        ['https', true],
    ])('PAIRING-25: a wss upgrade from the %s page is taken: %s', async (scheme, taken) => {
        const origin = `${scheme}://${HTTPS_NAME}:${port}`;
        /* ws hands `servername` and `ca` to TLS, though its types don't list them */
        const options = {
            ca: authorityPem,
            servername: HTTPS_NAME,
            headers: { host: `${HTTPS_NAME}:${port}`, cookie: await paired() },
            origin,
        };
        const ws = new WebSocket(`wss://${LAN}:${port}/ws`, options);
        const outcome = await new Promise<string>(resolve => {
            ws.on('open', () => resolve('open'));
            ws.on('unexpected-response', (_req, res) => resolve(`status ${res.statusCode}`));
            ws.on('error', e => resolve(`error ${e.message}`));
        });
        ws.terminate();
        expect(outcome).toBe(taken ? 'open' : 'status 403');
    });
});

describe('where the landing page and TLS send a device', () => {
    const asked = (host: string | undefined, url = '/map?x=1') => ({ headers: { host }, url });
    const facts = { httpsName: 'chimeraos.local', authority: null, hostname: 'chimeraos' };

    it.each([
        [
            'the other .local name',
            'gameslate-chimeraos.local:4310',
            'https://chimeraos.local:4310/map?x=1',
        ],
        [
            'the other .local name, no port',
            'gameslate-chimeraos.local',
            'https://chimeraos.local/map?x=1',
        ],
        ['the one name', 'chimeraos.local:4310', null],
        ['an address', '192.168.1.250:4310', null],
        ['a name the player added (GAMESLATE_ALLOWED_HOSTS)', 'pc.lan:4310', null],
        ['no Host', undefined, null],
    ])('PAIRING-05: TLS on %s goes to %s', (_, host, location) => {
        expect(oneNameLocation(facts, asked(host))).toBe(location);
    });

    it.each([
        [
            'the one name',
            'chimeraos.local:4310',
            { host: 'chimeraos.local:4310', hostname: 'chimeraos.local', namedHost: null },
        ],
        [
            'another .local name',
            'chimeraos-old.local:4310',
            { host: 'chimeraos.local:4310', hostname: 'chimeraos.local', namedHost: null },
        ],
        [
            'a name the player added',
            'pc.lan:4310',
            { host: 'chimeraos.local:4310', hostname: 'chimeraos.local', namedHost: null },
        ],
        [
            'an address',
            '192.168.1.250:4310',
            {
                host: '192.168.1.250:4310',
                hostname: '192.168.1.250',
                namedHost: 'chimeraos.local:4310',
            },
        ],
        [
            'an IPv6 address',
            '[fd00::5]:4310',
            { host: '[fd00::5]:4310', hostname: 'fd00::5', namedHost: 'chimeraos.local:4310' },
        ],
        ['no Host', undefined, null],
    ])(
        'PAIRING-05, PAIRING-36: the landing page opened on %s continues to %j',
        (_, host, secureAt) => {
            expect(secureAddressFor('chimeraos.local', host)).toEqual(secureAt);
        },
    );
});

describe('the one https name', () => {
    it('PAIRING-05: a POST on the other .local name is answered there, not sent on', async () => {
        const res = await secure(mdnsFqdn, {
            path: '/api/network',
            method: 'POST',
            body: JSON.stringify({ lan: true }),
            headers: { 'content-type': 'application/json' },
        });
        expect(res.status).toBe(403);
    });

    it("PAIRING-05: https on the PC's other .local name goes to the same path on the one name", async () => {
        const res = await secure(mdnsFqdn, { path: '/map?x=1' });
        expect(res.status).toBe(302);
        expect(res.headers.location).toBe(`https://${HTTPS_NAME}:${port}/map?x=1`);
    });

    it("PAIRING-05: Share's link is the landing page on the one name, on the PC and on a device", async () => {
        const landing = `http://${HTTPS_NAME}:${port}/`;
        const onPc = JSON.parse(
            (await plain('127.0.0.1', { path: '/api/network' })).body.toString(),
        );
        expect(onPc).toMatchObject({ lan: true, here: true, link: landing });
        const onPhone = JSON.parse(
            (
                await secure(HTTPS_NAME, {
                    path: '/api/network',
                    headers: { cookie: await paired() },
                })
            ).body.toString(),
        );
        expect(onPhone).toMatchObject({ lan: true, here: false, link: landing });
    });

    it("PAIRING-36: Share's link by address is the landing page on the PC's home address", async () => {
        const view = JSON.parse(
            (await plain('127.0.0.1', { path: '/api/network' })).body.toString(),
        );
        /* the certificate holds the address only on a home network (PAIRING-29) */
        expect(view.addressLink).toBe(isHomeAddress(LAN) ? `http://${LAN}:${port}/` : null);
    });

    it('PAIRING-05: https by address stays where it is', async () => {
        const res = await secure(HTTPS_NAME, { path: '/' }, `${LAN}:${port}`);
        expect(res.status).toBe(200);
        expect(res.body.toString()).toContain('<p>the app</p>');
    });
});
