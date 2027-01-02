import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import type https from 'node:https';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import createDebug from 'debug';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CertificateStore } from './certificate-store.js';
import { CHECK_EVERY_MS, HttpsService, type PcNames } from './https-service.js';
import { SERVER_LIMITS, type ServerLimits } from '../network/request-limits.js';

/* Not a budget: RSA 2048 keys take from 50 ms to seconds on a loaded machine. */
const KEYGEN_TIMEOUT_MS = 60_000;
const MDNS = 'mabel-chimeraos.local';

const folders: string[] = [];
const servers: https.Server[] = [];
afterEach(() => {
    vi.useRealTimers();
    for (const server of servers.splice(0)) server.close();
    for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function serviceWith(names: { now: PcNames | Error }, limits?: ServerLimits) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-https-service-'));
    folders.push(dir);
    const asked = { count: 0 };
    const lines: string[] = [];
    const service = new HttpsService({
        store: new CertificateStore({
            configDir: dir,
            systemHostname: 'chimeraos',
            now: () => Date.UTC(2026, 11, 18, 12),
            command: () => '~/.local/bin/mabel',
        }),
        mdnsFqdn: MDNS,
        names: () => {
            asked.count++;
            return names.now instanceof Error
                ? Promise.reject(names.now)
                : Promise.resolve(names.now);
        },
        setup: () => undefined,
        log: line => lines.push(line),
        ...(limits ? { limits } : {}),
    });
    return { service, dir, asked, lines };
}

/** The server certificate a new TLS connection is given, by the server listening on its own
 * here (the daemon's listeners hand it connections instead). */
async function servedCertificate(server: https.Server, ca: string, name: string) {
    if (!server.listening) {
        servers.push(server);
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    }
    const { port } = server.address() as AddressInfo;
    return new Promise<X509Certificate>((resolve, reject) => {
        const socket = tls.connect({ host: '127.0.0.1', port, servername: name, ca });
        socket.once('secureConnect', () => {
            const peer = socket.getPeerX509Certificate();
            socket.destroy();
            if (peer) resolve(peer);
            else reject(new Error('no certificate'));
        });
        socket.once('error', reject);
    });
}

describe('the https service', () => {
    it(
        "PAIRING-02: a new name is served by new connections once checked, with Mabel's certificate unchanged",
        async () => {
            const names = { now: { httpsName: 'chimeraos.local', ip: '192.168.1.250' } };
            const { service, dir, lines } = serviceWith(names);
            await service.start();
            service.stop();
            const server = service.secureServer;
            if (server === null) throw new Error('no server after start');
            const ca = fs.readFileSync(path.join(dir, 'tls', 'authority.pem'), 'utf8');
            const before = await servedCertificate(server, ca, 'chimeraos.local');
            expect(before.checkHost('chimeraos-2.local')).toBeUndefined();

            names.now = { httpsName: 'chimeraos-2.local', ip: '192.168.1.251' };
            await service.refresh();
            const after = await servedCertificate(server, ca, 'chimeraos-2.local');
            expect(after.checkHost('chimeraos-2.local')).toBe('chimeraos-2.local');
            expect(after.checkIP('192.168.1.251')).toBe('192.168.1.251');
            expect(after.serialNumber).not.toBe(before.serialNumber);
            expect(service.httpsName).toBe('chimeraos-2.local');
            expect(fs.readFileSync(path.join(dir, 'tls', 'authority.pem'), 'utf8')).toBe(ca);
            expect(lines.join('\n')).toMatch(/new https certificate for chimeraos-2\.local/);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-02: neither key is ever logged, by the start-up lines or the debug log',
        async () => {
            const said: string[] = [];
            vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
                said.push(args.map(String).join(' '));
            });
            const savedLog = createDebug.log;
            createDebug.log = (...args: unknown[]) => void said.push(args.map(String).join(' '));
            createDebug.enable('mabel:tls');
            try {
                const names = { now: { httpsName: 'chimeraos.local', ip: '192.168.1.250' } };
                const { service, dir } = serviceWith(names);
                await service.start();
                service.stop();
                names.now = { httpsName: 'chimeraos-2.local', ip: '192.168.1.250' };
                await service.refresh();
                expect(said.join('\n')).toMatch(/fingerprint|https certificate/);
                const keyBodies = ['authority.key', 'server.key'].map(name =>
                    fs
                        .readFileSync(path.join(dir, 'tls', name), 'utf8')
                        .split('\n')[1]
                        ?.slice(0, 40),
                );
                for (const line of said) {
                    expect(line).not.toContain('PRIVATE KEY');
                    for (const body of keyBodies) if (body) expect(line).not.toContain(body);
                }
            } finally {
                createDebug.disable();
                createDebug.log = savedLog;
                vi.restoreAllMocks();
            }
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-02: a minute check that fails is logged, and the name and certificate in use stay',
        async () => {
            const names: { now: PcNames | Error } = {
                now: { httpsName: 'chimeraos.local', ip: null },
            };
            const { service, dir, lines } = serviceWith(names);
            vi.useFakeTimers();
            await service.start();
            const server = service.secureServer;
            if (server === null) throw new Error('no server after start');
            names.now = new Error('avahi gave this PC a name before, and is gone now');
            await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
            service.stop();
            vi.useRealTimers();
            expect(lines.join('\n')).toContain(
                "couldn't check the https certificate: avahi gave this PC a name before, and is gone now",
            );
            expect(service.httpsName).toBe('chimeraos.local');
            const ca = fs.readFileSync(path.join(dir, 'tls', 'authority.pem'), 'utf8');
            const served = await servedCertificate(server, ca, 'chimeraos.local');
            expect(served.checkHost('chimeraos.local')).toBe('chimeraos.local');
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-39: a failed minute check is kept until a check succeeds, and dropped when it stops',
        async () => {
            const names: { now: PcNames | Error } = {
                now: { httpsName: 'chimeraos.local', ip: null },
            };
            const { service } = serviceWith(names);
            vi.useFakeTimers();
            await service.start();
            expect(service.checkFailed).toBe(false);
            names.now = new Error('avahi gave this PC a name before, and is gone now');
            await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
            expect(service.checkFailed).toBe(true);
            names.now = { httpsName: 'chimeraos.local', ip: null };
            await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
            expect(service.checkFailed).toBe(false);
            names.now = new Error('busctl failed: Connection timed out');
            await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
            expect(service.checkFailed).toBe(true);
            service.stop();
            expect(service.checkFailed).toBe(false);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-39: a name a certificate cannot hold fails the check too, and the next good one clears it',
        async () => {
            const names: { now: PcNames | Error } = {
                now: { httpsName: 'chimeraos.local', ip: null },
            };
            const { service } = serviceWith(names);
            vi.useFakeTimers();
            await service.start();
            names.now = { httpsName: 'chimeraos.example', ip: null };
            await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
            expect(service.checkFailed).toBe(true);
            expect(service.httpsName).toBe('chimeraos.local');
            names.now = { httpsName: 'chimeraos.local', ip: null };
            await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
            expect(service.checkFailed).toBe(false);
            service.stop();
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-39: a check still running when the switch goes off, or off and on again, says nothing when it fails',
        async () => {
            const fail: Array<(e: Error) => void> = [];
            const slow = { on: false };
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-https-service-'));
            folders.push(dir);
            const service = new HttpsService({
                store: new CertificateStore({
                    configDir: dir,
                    systemHostname: 'chimeraos',
                    now: () => Date.UTC(2026, 11, 18, 12),
                    command: () => '~/.local/bin/mabel',
                }),
                mdnsFqdn: MDNS,
                names: () =>
                    slow.on
                        ? new Promise<PcNames>((_, reject) => void fail.push(reject))
                        : Promise.resolve({ httpsName: 'chimeraos.local', ip: null }),
                setup: () => undefined,
                log: () => undefined,
            });
            vi.useFakeTimers();
            await service.start();
            slow.on = true;
            await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
            expect(fail).toHaveLength(1);
            service.stop();
            fail[0]?.(new Error('busctl failed: Connection timed out'));
            await vi.advanceTimersByTimeAsync(0);
            expect(service.checkFailed).toBe(false);

            slow.on = false;
            await service.start();
            slow.on = true;
            await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
            expect(fail).toHaveLength(2);
            service.stop();
            slow.on = false;
            await service.start();
            fail[1]?.(new Error('busctl failed: Connection timed out'));
            await vi.advanceTimersByTimeAsync(0);
            expect(service.checkFailed).toBe(false);
            service.stop();
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        "PAIRING-20: Mabel's certificate's fingerprint in groups of four and its end date, as the file holds them",
        async () => {
            const { service, dir } = serviceWith({
                now: { httpsName: 'chimeraos.local', ip: null },
            });
            expect(service.findAuthorityCheck()).toBeNull();
            await service.refresh();
            const cert = new X509Certificate(
                fs.readFileSync(path.join(dir, 'tls', 'authority.pem'), 'utf8'),
            );
            const check = service.findAuthorityCheck();
            expect(check?.fingerprint).toBe(
                cert.fingerprint256.replaceAll(':', '').match(/.{4}/g)?.join(' '),
            );
            expect(check?.fingerprint).toMatch(/^([0-9A-F]{4} ){15}[0-9A-F]{4}$/);
            /* made at noon on 2026-12-18 (the test's clock), for 7300 days from an hour before */
            expect(check?.validUntil).toBe('2046-12-13');
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-02: checks the names every minute while started, and not after it stops',
        async () => {
            const { service, asked } = serviceWith({
                now: { httpsName: 'chimeraos.local', ip: null },
            });
            await service.start();
            vi.useFakeTimers();
            /* the timer was set before the fake clock: start a fresh one under it */
            service.stop();
            await service.start();
            const afterStart = asked.count;
            await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
            expect(asked.count).toBe(afterStart + 1);
            service.stop();
            await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 3);
            expect(asked.count).toBe(afterStart + 1);
            expect(CHECK_EVERY_MS).toBeLessThanOrEqual(60_000);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it.each([
        ['a home network address', '192.168.1.250', '192.168.1.250'],
        ['a public address, which the certificate leaves out', '203.0.113.5', null],
        ['no address', null, null],
    ])(
        "PAIRING-36: the PC's address for Share is %s's as the certificate holds it",
        async (_, ip, address) => {
            const { service } = serviceWith({ now: { httpsName: 'chimeraos.local', ip } });
            expect(service.address).toBeNull();
            await service.refresh();
            expect(service.address).toBe(address);
        },
        KEYGEN_TIMEOUT_MS,
    );
});

describe('the https server cuts a slow connection (NETWORK-18)', () => {
    const QUICK: ServerLimits = {
        ...SERVER_LIMITS,
        headersTimeout: 100,
        requestTimeout: 200,
        connectionsCheckingInterval: 50,
        handshakeTimeout: 100,
    };
    /* the listeners' way: a front server hands each connection to the https server */
    async function front(service: HttpsService): Promise<number> {
        await service.start();
        service.stop();
        const server = service.secureServer;
        if (server === null) throw new Error('no server after start');
        const net_ = net.createServer(socket => server.emit('connection', socket));
        fronts.push(net_);
        await new Promise<void>(resolve => net_.listen(0, '127.0.0.1', resolve));
        return (net_.address() as AddressInfo).port;
    }
    const fronts: net.Server[] = [];
    afterEach(() => {
        for (const f of fronts.splice(0)) f.close();
    });
    /* never waits for a fixed time: it fails if the server hasn't cut the socket in the room */
    const cut = (socket: net.Socket): Promise<void> =>
        new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                socket.destroy();
                reject(new Error('the server had not closed the socket'));
            }, 10_000);
            socket.on('close', () => {
                clearTimeout(timer);
                resolve();
            });
            socket.on('error', () => undefined);
            socket.resume();
        });

    it(
        'NETWORK-18: a TLS client that never finishes its request headers',
        async () => {
            const { service, dir } = serviceWith(
                { now: { httpsName: 'chimeraos.local', ip: '192.168.1.250' } },
                QUICK,
            );
            const port = await front(service);
            const ca = fs.readFileSync(path.join(dir, 'tls', 'authority.pem'), 'utf8');
            const socket = tls.connect({
                host: '127.0.0.1',
                port,
                servername: 'chimeraos.local',
                ca,
            });
            socket.once('secureConnect', () => socket.write('GET / HTTP/1.1\r\nHost: x\r\n'));
            await expect(cut(socket)).resolves.toBeUndefined();
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'NETWORK-18: a connection that starts a TLS handshake and stalls',
        async () => {
            const { service } = serviceWith(
                { now: { httpsName: 'chimeraos.local', ip: '192.168.1.250' } },
                QUICK,
            );
            const port = await front(service);
            const socket = net.connect(port, '127.0.0.1');
            socket.write(Buffer.from([0x16, 0x03, 0x01]));
            await expect(cut(socket)).resolves.toBeUndefined();
        },
        KEYGEN_TIMEOUT_MS,
    );
});
