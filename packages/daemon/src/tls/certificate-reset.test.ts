import type * as Sources from '@gameslate/sources';
import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runCertificate } from '../certificate-cli.js';
import { GameSlateDaemon } from '../server.js';
import { CertificateResetSchema, certificateResetRoutes } from './certificate-reset.js';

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
 * `gameslate certificate reset` against a running daemon with other devices let in
 * (PAIRING-35). A connection to this machine's own network address comes from that address, not
 * loopback: the test's stand-in for a phone.
 */

/* Not a budget: RSA 2048 keys are made at the start and at each reset, which takes seconds on a
 * loaded machine. */
const KEYGEN_TIMEOUT_MS = 60_000;
const HTTPS_NAME = 'gamingpc.local';
const TLS_FILES = ['authority.key', 'authority.pem', 'server.key', 'server.pem'];

function networkAddress(): string {
    for (const addrs of Object.values(os.networkInterfaces())) {
        for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
    }
    throw new Error('these tests need a network address on this machine (none is up)');
}
const LAN = networkAddress();

let daemon: GameSlateDaemon;
let tmp: string;
let port: number;

beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cert-reset-'));
    fs.writeFileSync(path.join(tmp, 'index.html'), '<!doctype html><p>the app</p>');
    daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
        network: { saved: true, fixed: false },
        startMdns: () => () => undefined,
        pcNames: () => Promise.resolve({ httpsName: HTTPS_NAME, ip: LAN }),
    });
    await daemon.start();
    port = daemon.port;
}, KEYGEN_TIMEOUT_MS);

afterAll(async () => {
    await daemon.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
});

const tlsFiles = () =>
    Object.fromEntries(
        TLS_FILES.map(f => [f, fs.readFileSync(path.join(tmp, 'tls', f), 'utf8')] as const),
    );

type Answer = { status: number; body: string };

function collect(resolve: (a: Answer) => void) {
    return (res: http.IncomingMessage) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() }),
        );
    };
}

/** A POST as GameSlate on this computer sends it: loopback, Host localhost, no Origin. */
function postHere(
    route: string,
    headers: Record<string, string> = {},
    body = '{}',
): Promise<Answer> {
    return new Promise((resolve, reject) => {
        http.request(
            {
                host: '127.0.0.1',
                port,
                method: 'POST',
                path: route,
                agent: false,
                headers: {
                    host: `localhost:${port}`,
                    'content-type': 'application/json',
                    ...headers,
                },
            },
            collect(resolve),
        )
            .on('error', reject)
            .end(body);
    });
}

/** A POST from a phone: the network address, over plain http or over TLS. */
function postFromNetwork(route: string, secure: boolean): Promise<Answer> {
    const options = {
        host: LAN,
        port,
        method: 'POST',
        path: route,
        agent: false,
        headers: { host: `${HTTPS_NAME}:${port}`, 'content-type': 'application/json' },
    };
    return new Promise((resolve, reject) => {
        (secure
            ? https.request({ ...options, servername: HTTPS_NAME, rejectUnauthorized: false })
            : http.request(options)
        )
            .on('response', collect(resolve))
            .on('error', reject)
            .end('{}');
    });
}

/** A TLS handshake to the network address trusting only `ca`: 'trusted', or the error. */
function handshake(ca: string): Promise<string> {
    return new Promise(resolve => {
        const socket = tls.connect({ host: LAN, port, servername: HTTPS_NAME, ca });
        socket.once('secureConnect', () => {
            socket.destroy();
            resolve('trusted');
        });
        socket.once('error', (e: Error) => resolve(e.message));
    });
}

/** A TLS connection trusting only `ca`, kept open: `ask` sends one request on it and gives the
 * answer's first line. */
function openConnection(ca: string): Promise<{ ask: () => Promise<string> }> {
    return new Promise((resolve, reject) => {
        const socket = tls.connect({ host: LAN, port, servername: HTTPS_NAME, ca });
        socket.once('error', reject);
        socket.once('secureConnect', () =>
            resolve({
                ask: () =>
                    new Promise<string>(answered => {
                        socket.once('data', (chunk: Buffer) => {
                            answered(chunk.toString().split('\r\n')[0] ?? '');
                            socket.destroy();
                        });
                        socket.write(
                            `GET /healthz HTTP/1.1\r\nHost: ${HTTPS_NAME}:${port}\r\nConnection: close\r\n\r\n`,
                        );
                    }),
            }),
        );
    });
}

describe('gameslate certificate reset, against the running GameSlate (PAIRING-35)', () => {
    it(
        'PAIRING-35: a device on the network, over http or https, can never reset',
        async () => {
            const before = tlsFiles();
            const overTls = await postFromNetwork('/api/certificate/reset', true);
            expect(overTls.status).toBe(403);
            /* plain http from the network answers only the landing page's few routes */
            const overHttp = await postFromNetwork('/api/certificate/reset', false);
            expect(overHttp.status).toBe(404);
            /* nor a page of another site the PC's own browser has open */
            const crossSite = await postHere('/api/certificate/reset', {
                origin: 'https://example.com',
            });
            expect(crossSite.status).toBe(403);
            /* and the PC itself sends `{}`: any other body changes nothing */
            expect((await postHere('/api/certificate/reset', {}, '{"keep":false}')).status).toBe(
                400,
            );
            expect(tlsFiles()).toEqual(before);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-35: Reset pairing leaves both certificates as they were',
        async () => {
            const before = tlsFiles();
            expect((await postHere('/api/pairing/reset')).status).toBe(200);
            expect(tlsFiles()).toEqual(before);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-35: from the PC, makes a new certificate that the running server serves at once, with no restart, and the old one is no longer trusted',
        async () => {
            const before = tlsFiles();
            const oldCa = before['authority.pem'] ?? '';
            expect(await handshake(oldCa)).toBe('trusted');
            /* a connection open before the reset is left to run on the old certificate */
            const open = await openConnection(oldCa);
            const lines: string[] = [];
            const exit = await runCertificate(['reset', '--yes'], port, {
                fetch,
                ask: () => Promise.reject(new Error('--yes asks nothing')),
                say: line => lines.push(line),
            });
            expect(exit, lines.join('\n')).toBe(0);
            const after = tlsFiles();
            for (const f of TLS_FILES) expect(after[f], f).not.toBe(before[f]);
            expect(fs.readdirSync(path.join(tmp, 'tls')).sort()).toEqual(TLS_FILES);
            const newCa = after['authority.pem'] ?? '';
            /* the same server, without a restart: a device trusting the new certificate gets in,
             * one trusting only the old is refused */
            expect(await handshake(newCa)).toBe('trusted');
            expect(await handshake(oldCa)).not.toBe('trusted');
            expect(await open.ask()).toMatch(/^HTTP\/1\.1 200/);
            /* what the command printed is the running copy's new certificate */
            const cert = new X509Certificate(newCa);
            const fingerprint = cert.fingerprint256.replaceAll(':', '').match(/.{4}/g)?.join(' ');
            expect(lines[1]).toBe(
                `  GameSlate's certificate: SHA-256 ${fingerprint}, valid until ${cert.validToDate.toISOString().slice(0, 10)}`,
            );
            expect(lines.join('\n')).toContain(`open http://${HTTPS_NAME}:${port}/ on it`);
            /* the PC's own page and the landing page's download give the new one too */
            const { network } = daemon.standing();
            expect(network.lan && network.authority?.fingerprint).toBe(fingerprint);
            expect(network.lan && network.authority?.endsEarly).toBe(false);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-35: the answer names the old certificate, so each device can remove it',
        async () => {
            const oldName = new X509Certificate(tlsFiles()['authority.pem'] ?? '').subject.slice(
                'CN='.length,
            );
            const res = await postHere('/api/certificate/reset');
            expect(res.status).toBe(200);
            const answer = CertificateResetSchema.parse(JSON.parse(res.body));
            expect(answer.replaced).toEqual({ kind: 'named', name: oldName });
            expect(answer.made.name).toMatch(/^GameSlate on .+ \d{4}-\d{2}-\d{2}$/);
            expect(res.body).not.toContain('PRIVATE KEY');
        },
        KEYGEN_TIMEOUT_MS,
    );
});

describe("gameslate certificate reset while other devices can't connect (PAIRING-35)", () => {
    it(
        "PAIRING-35: makes GameSlate's certificate alone, gives no landing link, and says there was none before",
        async () => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cert-reset-off-'));
            const off = new GameSlateDaemon({
                port: 0,
                webDistDir: dir,
                configDir: dir,
                ipcSocketPath: path.join(dir, 's.sock'),
                network: { saved: false, fixed: false },
                startMdns: () => () => undefined,
                pcNames: () => Promise.resolve({ httpsName: HTTPS_NAME, ip: LAN }),
            });
            try {
                await off.start();
                const res = await fetch(`http://127.0.0.1:${off.port}/api/certificate/reset`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: '{}',
                });
                expect(res.status).toBe(200);
                const answer = CertificateResetSchema.parse(await res.json());
                expect(answer.landing).toBeNull();
                expect(answer.replaced).toEqual({ kind: 'none' });
                expect(fs.readdirSync(path.join(dir, 'tls')).sort()).toEqual([
                    'authority.key',
                    'authority.pem',
                ]);
            } finally {
                await off.stop();
                fs.rmSync(dir, { recursive: true, force: true });
            }
        },
        KEYGEN_TIMEOUT_MS,
    );
});

describe('a reset that fails (PAIRING-35)', () => {
    it('answers the PC with its own words and a 500, and the command prints them and exits 1', async () => {
        const server = http.createServer((req, res) => {
            const [route] = certificateResetRoutes(() => {
                throw new Error(
                    "GameSlate couldn't write its new certificate, so the old one stays: EROFS",
                );
            });
            route?.handle(req, res, '');
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        const address = server.address();
        const at = typeof address === 'object' && address ? address.port : 0;
        const lines: string[] = [];
        try {
            const exit = await runCertificate(['reset', '--yes'], at, {
                fetch,
                ask: () => Promise.reject(new Error('--yes asks nothing')),
                say: line => lines.push(line),
            });
            expect(exit).toBe(1);
            expect(lines).toEqual([
                "GameSlate couldn't write its new certificate, so the old one stays: EROFS",
            ]);
        } finally {
            server.close();
        }
    });
});
