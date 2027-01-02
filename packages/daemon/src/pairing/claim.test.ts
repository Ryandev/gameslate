import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { wallClockMs } from '@mabelguide/sources';
import { MabelDaemon } from '../server.js';
import { runPairing } from './cli.js';
import { runStatus } from '../cli/status.js';
import { CROSS_ORIGIN } from '../network/access.js';
import { ALREADY_CLAIMED, ONLY_PAIRED, ONLY_PRIMARY } from './pairing.js';
import { RESET_PAGE_PATH } from './reset-page.js';

/*
 * The first device to load Mabel claims the primary (PAIRING-59..61, 63, 64), against a
 * running daemon with other devices let in. A connection to this machine's own network address
 * comes from that address, not loopback: the test's stand-in for a phone. A claim can't be
 * undone but by the factory reset, so each describe has a daemon of its own and its tests run in
 * order: those that claim nothing come first.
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
const HTTPS_NAME = 'gamingpc.local';
const IPAD =
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const ANDROID =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

type Answer = { status: number; headers: http.IncomingHttpHeaders; body: string };
interface Ask {
    path: string;
    method?: string;
    headers?: Record<string, string>;
    body?: object;
}

const json = (a: Answer): unknown => JSON.parse(a.body);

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

/** A daemon with other devices let in, and the ways to reach it as the PC and as a device. */
async function startDaemon() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-claim-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><p>the app</p>');
    const daemon = new MabelDaemon({
        port: 0,
        webDistDir: dir,
        configDir: dir,
        ipcSocketPath: null,
        network: { saved: true, fixed: false },
        startMdns: () => () => undefined,
        pcNames: () => Promise.resolve({ httpsName: HTTPS_NAME, ip: LAN }),
    });
    await daemon.start();
    const port = daemon.port;
    const authorityPem = fs.readFileSync(path.join(dir, 'tls', 'authority.pem'), 'utf8');
    const methodOf = (ask: Ask) => ask.method ?? (ask.body === undefined ? 'GET' : 'POST');
    const bodyOf = (ask: Ask) => (ask.body === undefined ? undefined : JSON.stringify(ask.body));
    return {
        dir,
        daemon,
        port,
        file: () => path.join(dir, 'pairing.json'),
        /** the PC's own page: plain http on loopback, with a loopback Host */
        fromPc: (ask: Ask, host = `localhost:${port}`) =>
            new Promise<Answer>((resolve, reject) => {
                http.request(
                    {
                        host: '127.0.0.1',
                        port,
                        method: methodOf(ask),
                        path: ask.path,
                        agent: false,
                        headers: { host, 'content-type': 'application/json', ...ask.headers },
                    },
                    collect(resolve),
                )
                    .on('error', reject)
                    .end(bodyOf(ask));
            }),
        /** a device on the network over https by the one name */
        fromDevice: (ask: Ask, cookie?: string, userAgent = IPAD) =>
            new Promise<Answer>((resolve, reject) => {
                https
                    .request(
                        {
                            host: LAN,
                            servername: HTTPS_NAME,
                            port,
                            ca: authorityPem,
                            method: methodOf(ask),
                            path: ask.path,
                            agent: false,
                            headers: {
                                host: `${HTTPS_NAME}:${port}`,
                                'content-type': 'application/json',
                                'user-agent': userAgent,
                                ...(cookie === undefined ? {} : { cookie }),
                                ...ask.headers,
                            },
                        },
                        collect(resolve),
                    )
                    .on('error', reject)
                    .end(bodyOf(ask));
            }),
        /** a device on the network over plain http */
        overHttp: (ask: Ask) =>
            new Promise<Answer>((resolve, reject) => {
                http.request(
                    {
                        host: LAN,
                        port,
                        method: methodOf(ask),
                        path: ask.path,
                        agent: false,
                        headers: {
                            host: `${HTTPS_NAME}:${port}`,
                            'content-type': 'application/json',
                        },
                    },
                    collect(resolve),
                )
                    .on('error', reject)
                    .end(bodyOf(ask));
            }),
        stop: async () => {
            await daemon.stop();
            fs.rmSync(dir, { recursive: true, force: true });
        },
    };
}
type Running = Awaited<ReturnType<typeof startDaemon>>;

const CLAIM: Ask = { path: '/api/pairing/claim', body: {} };
const cookieOf = (a: Answer) => a.headers['set-cookie']?.[0]?.split(';')[0] ?? '';

/** What the PC's own page reads of who the primary device is. */
const mainSeenByPc = async (s: Running) =>
    (json(await s.fromPc({ path: '/api/pairing' })) as { main: string }).main;

/* the daemon and the command-line tools say things to the console */
const quiet = () => {
    for (const level of ['log', 'warn', 'error', 'info', 'debug'] as const)
        vi.spyOn(console, level).mockImplementation(() => undefined);
};

describe('a device claims, over https (PAIRING-59)', () => {
    let s: Running;
    beforeAll(async () => {
        quiet();
        s = await startDaemon();
    }, START_TIMEOUT_MS);
    afterAll(async () => {
        await s.stop();
        vi.restoreAllMocks();
    });

    it('PAIRING-59, 61: a fresh Mabel has no primary device, and the PC and a device are both told so', async () => {
        expect(await mainSeenByPc(s)).toBe('none');
        expect(json(await s.fromDevice({ path: '/api/pairing' }))).toEqual({
            asker: 'unpaired',
            hasMain: false,
        });
        expect(fs.existsSync(s.file())).toBe(false);
    });

    /* what a prefetch, a probe or the landing page does: never a claim */
    it.each([
        ['a GET of the claim route', () => s.fromDevice({ path: '/api/pairing/claim' })],
        [
            'the landing page’s check of the https address',
            () => s.fromDevice({ path: '/tls-probe.png' }),
        ],
        ['the certificate’s download over https', () => s.fromDevice({ path: '/mabel.crt' })],
        ['the certificate’s download over http', () => s.overHttp({ path: '/mabel.crt' })],
        ['the landing page over http', () => s.overHttp({ path: '/' })],
        ['/healthz', () => s.fromDevice({ path: '/healthz' })],
        ['the port probe: a HEAD of the app', () => s.fromDevice({ path: '/', method: 'HEAD' })],
        [
            'mabel status',
            async () => {
                const lines: string[] = [];
                await runStatus(s.port, {
                    fetch,
                    say: l => void lines.push(l),
                    command: '~/.local/bin/mabel',
                });
                return { status: 200, headers: {}, body: lines.join('\n') };
            },
        ],
        [
            'mabel pairing (Add a device)',
            async () => {
                const lines: string[] = [];
                await runPairing([], s.port, {
                    fetch,
                    ask: () => Promise.resolve('n'),
                    say: l => void lines.push(l),
                    command: '~/.local/bin/mabel',
                    afterReset: () => Promise.resolve(),
                });
                return { status: 200, headers: {}, body: lines.join('\n') };
            },
        ],
        ['a plugin’s asset', () => s.fromDevice({ path: '/local-assets/some/asset.png' })],
    ])('PAIRING-59, 61: %s claims nothing', async (_what, ask) => {
        await ask();
        expect(await mainSeenByPc(s)).toBe('none');
        const stored = fs.existsSync(s.file()) ? fs.readFileSync(s.file(), 'utf8') : '{}';
        expect(stored).not.toContain('primary');
    });

    it.each([
        ['a foreign Origin', { origin: 'https://evil.example' }, CROSS_ORIGIN],
        ['the http landing page’s own Origin', { origin: `http://${HTTPS_NAME}:0` }, CROSS_ORIGIN],
    ])('PAIRING-59, 25: %s claims nothing', async (_what, headers, error) => {
        const origin = headers.origin.replace(':0', `:${s.port}`);
        const res = await s.fromDevice({ ...CLAIM, headers: { origin } });
        expect(res.status).toBe(403);
        expect(json(res)).toEqual({ error });
        expect(await mainSeenByPc(s)).toBe('none');
    });

    it('PAIRING-59: a foreign Host claims nothing', async () => {
        const res = await s.fromDevice({ ...CLAIM, headers: { host: `evil.example:${s.port}` } });
        expect(res.status).toBe(403);
        expect(await mainSeenByPc(s)).toBe('none');
    });

    it('PAIRING-59: over plain http from the network, a claim reaches nothing but the landing page', async () => {
        const res = await s.overHttp(CLAIM);
        expect(res.status).not.toBe(200);
        expect(res.headers['set-cookie']).toBeUndefined();
        expect(await mainSeenByPc(s)).toBe('none');
    });

    it.each([
        ['a proxy header', { 'x-forwarded-for': '192.168.1.40' }, `localhost:${0}`],
        ['a Tailscale header', { 'tailscale-user-login': 'x' }, `localhost:${0}`],
        ['a .local name', {}, `${HTTPS_NAME}:${0}`],
    ])(
        'PAIRING-59, 10: a loopback socket with %s is not the PC, and over plain http claims nothing',
        async (_what, headers, host) => {
            const res = await s.fromPc({ ...CLAIM, headers }, host.replace(':0', `:${s.port}`));
            /* a .local Host on loopback is refused by the Host allowlist's own rules or by being
             * neither the PC nor TLS; either way nothing is claimed */
            expect(res.status).toBe(403);
            expect(await mainSeenByPc(s)).toBe('none');
        },
    );

    it("PAIRING-59: a claim whose file can't be written claims nothing, and says so", async () => {
        fs.chmodSync(s.dir, 0o500);
        try {
            const res = await s.fromDevice(CLAIM);
            expect(res.status).toBe(500);
            expect(json(res)).toEqual({ error: "Mabel couldn't save its paired devices." });
            expect(res.headers['set-cookie']).toBeUndefined();
        } finally {
            fs.chmodSync(s.dir, 0o700);
        }
        expect(await mainSeenByPc(s)).toBe('none');
        expect(json(await s.fromDevice({ path: '/api/pairing' }))).toEqual({
            asker: 'unpaired',
            hasMain: false,
        });
    });

    it('PAIRING-59: of two claims at once the first one handled wins and the other is told so', async () => {
        const [a, b] = await Promise.all([
            s.fromDevice(CLAIM, undefined, IPAD),
            s.fromDevice(CLAIM, undefined, ANDROID),
        ]);
        const won = [a, b].filter(r => r.status === 200);
        const lost = [a, b].filter(r => r.status === 409);
        expect(won).toHaveLength(1);
        expect(lost).toHaveLength(1);
        expect(json(lost[0] ?? a)).toEqual({ error: ALREADY_CLAIMED });
        expect(lost[0]?.headers['set-cookie']).toBeUndefined();
        expect(await mainSeenByPc(s)).toBe('device');
        expect(
            (json(await s.fromPc({ path: '/api/pairing' })) as { devices: unknown[] }).devices,
        ).toHaveLength(1);
    });
});

describe('the primary device, as a phone (PAIRING-59, 60, 63, 64)', () => {
    let s: Running;
    let cookie = '';
    beforeAll(async () => {
        quiet();
        s = await startDaemon();
        const claimed = await s.fromDevice(CLAIM);
        cookie = cookieOf(claimed);
        expect(claimed.status).toBe(200);
    }, START_TIMEOUT_MS);
    afterAll(async () => {
        await s.stop();
        vi.restoreAllMocks();
    });

    it('PAIRING-59: the claim sets the device cookie as a pairing does, and the answer is the primary device’s view', async () => {
        const again = await s.fromDevice({ path: '/api/pairing' }, cookie);
        expect(again.headers['set-cookie']?.[0]).toMatch(
            /^__Host-mabel-device=[A-Za-z0-9_-]{43}; Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=34560000$/,
        );
        expect(json(again)).toMatchObject({
            asker: 'primary',
            name: 'iPad · Safari',
            devices: [{ name: 'iPad · Safari', main: true }],
            pending: [],
        });
    });

    it('PAIRING-59: the claim is in pairing.json, as a key’s hash, and the secret is not', () => {
        const stored = fs.readFileSync(s.file(), 'utf8');
        expect(JSON.parse(stored)).toMatchObject({ primary: { kind: 'device' } });
        expect(stored).not.toContain(cookie.split('=')[1] ?? 'missing');
        expect(fs.statSync(s.file()).mode & 0o777).toBe(0o600);
    });

    it('PAIRING-59: every later claim is refused: from another device, from the same one, and from the PC', async () => {
        const other = await s.fromDevice(CLAIM, undefined, ANDROID);
        expect(other.status).toBe(409);
        expect(json(other)).toEqual({ error: 'Mabel already has a primary device.' });
        expect((await s.fromDevice(CLAIM, cookie)).status).toBe(409);
        expect((await s.fromPc(CLAIM)).status).toBe(409);
        expect(await mainSeenByPc(s)).toBe('device');
    });

    it('PAIRING-59, 64: a device that did not claim is told Mabel has a primary device', async () => {
        expect(json(await s.fromDevice({ path: '/api/pairing' }, undefined, ANDROID))).toEqual({
            asker: 'unpaired',
            hasMain: true,
        });
    });

    const managing: readonly Ask[] = [
        { path: '/api/pairing/add', body: {} },
        { path: '/api/pairing/cancel', body: { id: '0000000000000000' } },
        { path: '/api/pairing/remove', body: { id: '0000000000000000' } },
        { path: '/api/pairing/reset', body: {} },
    ];

    /* the reset takes the primary device too, from either: the describe of resets says so, and each
     * has a daemon of its own there */
    it.each(managing.filter(ask => ask.path !== '/api/pairing/reset'))(
        'PAIRING-27, 60: $path is taken from the primary device and from the PC',
        async ask => {
            expect((await s.fromDevice(ask, cookie)).status).toBe(200);
            expect((await s.fromPc(ask)).status).toBe(200);
        },
    );

    it.each(managing)(
        'PAIRING-27, 60: $path is refused to an unpaired device and to a paired one that is not the primary device',
        async ask => {
            const code = (
                json(await s.fromPc({ path: '/api/pairing/add', body: {} })) as { link: string }
            ).link.split('#pair=')[1];
            const paired = await s.fromDevice(
                { path: '/api/pairing/pair', body: { code } },
                undefined,
                ANDROID,
            );
            expect(paired.status).toBe(200);
            expect(json(paired)).toEqual({
                asker: 'paired',
                name: 'Android · Chrome',
                hasMain: true,
            });
            for (const device of [undefined, cookieOf(paired)]) {
                const res = await s.fromDevice(ask, device, ANDROID);
                expect(res.status).toBe(403);
                expect(json(res)).toEqual({ error: ONLY_PRIMARY });
            }
        },
    );

    it('PAIRING-60: the primary device adds a device, lists it, and removes it', async () => {
        const made = await s.fromDevice({ path: '/api/pairing/add', body: {} }, cookie);
        expect(made.status).toBe(200);
        const code = (json(made) as { link: string }).link.split('#pair=')[1];
        const paired = await s.fromDevice(
            { path: '/api/pairing/pair', body: { code } },
            undefined,
            ANDROID,
        );
        expect(paired.status).toBe(200);
        const view = json(await s.fromDevice({ path: '/api/pairing' }, cookie)) as {
            devices: { id: string; name: string; main: boolean }[];
        };
        const android = view.devices.find(d => d.name === 'Android · Chrome');
        expect(android).toMatchObject({ main: false });
        const removed = await s.fromDevice(
            { path: '/api/pairing/remove', body: { id: android?.id } },
            cookie,
        );
        expect(removed.status).toBe(200);
        const left = (json(removed) as { devices: { id: string }[] }).devices.map(d => d.id);
        expect(left).not.toContain(android?.id);
        expect(left).toContain(view.devices.find(d => d.main)?.id);
    });

    it('PAIRING-60: Remove of the primary device is refused, so one tap cannot lock it out', async () => {
        const view = json(await s.fromDevice({ path: '/api/pairing' }, cookie)) as {
            devices: { id: string; main: boolean }[];
        };
        const main = view.devices.find(d => d.main);
        for (const asker of [cookie, undefined]) {
            const res = await (asker === undefined
                ? s.fromPc({ path: '/api/pairing/remove', body: { id: main?.id } })
                : s.fromDevice({ path: '/api/pairing/remove', body: { id: main?.id } }, asker));
            expect(res.status).toBe(409);
        }
        expect(await mainSeenByPc(s)).toBe('device');
        expect(json(await s.fromDevice({ path: '/api/pairing' }, cookie))).toMatchObject({
            asker: 'primary',
        });
    });

    it('PAIRING-60: the primary device does what a paired device does', async () => {
        const res = await s.fromDevice({ path: '/api/jobs/cancel', body: {} }, cookie);
        /* what it asked for may not exist in this daemon, but its level is not the refusal */
        expect(res.body).not.toContain(ONLY_PAIRED);
    });

    it('PAIRING-60: its key is taken only over TLS: the cookie over plain http counts for nothing', async () => {
        const res = await new Promise<Answer>((resolve, reject) => {
            http.request(
                {
                    host: LAN,
                    port: s.port,
                    method: 'POST',
                    path: '/api/pairing/add',
                    agent: false,
                    headers: { host: `${HTTPS_NAME}:${s.port}`, cookie },
                },
                collect(resolve),
            )
                .on('error', reject)
                .end('{}');
        });
        expect(res.body).not.toContain('"link"');
        expect(res.status).not.toBe(200);
    });

    /* PAIRING-63: nothing of what only the PC may do is gained by being the primary device */
    it.each<[string, Ask]>([
        ['uninstalling', { path: '/api/uninstall', body: {} }],
        ['remaking the certificate', { path: '/api/certificate/reset', body: {} }],
        ['turning the network switch on', { path: '/api/network', body: { lan: true } }],
        ["the Steam shortcut's Reset page", { path: RESET_PAGE_PATH }],
    ])('PAIRING-63: the primary device cannot do what only the PC can: %s', async (_what, ask) => {
        const res = await s.fromDevice(ask, cookie);
        expect(res.status).toBe(403);
        expect(res.body).not.toContain('"link"');
    });

    it('PAIRING-63: the primary device is told it is not the PC: no fingerprint, and uninstalling is for the PC', async () => {
        const network = json(await s.fromDevice({ path: '/api/network' }, cookie)) as {
            here: boolean;
            authority: unknown;
        };
        expect(network).toMatchObject({ here: false, authority: null });
        expect(json(await s.fromDevice({ path: '/api/uninstall' }, cookie))).toMatchObject({
            here: false,
        });
        /* and the PC's own answers carry them */
        expect(json(await s.fromPc({ path: '/api/network' }))).toMatchObject({ here: true });
    });

    it('PAIRING-64: the PC’s own view names the primary device, and `mabel status` prints it', async () => {
        expect(await mainSeenByPc(s)).toBe('device');
        const lines: string[] = [];
        const io = { fetch, say: (l: string) => void lines.push(l), command: '~/.local/bin/mabel' };
        expect(await runStatus(s.port, io)).toBe(0);
        expect(lines).toContain('  Primary device: iPad · Safari');
        expect(lines.join('\n')).not.toContain('No primary device yet');
    });

    it('PAIRING-64: the start-up lines say the same, from the daemon’s own standing', () => {
        expect(s.daemon.pairing.viewFor({ kind: 'pc' })).toMatchObject({
            asker: 'pc',
            main: 'device',
        });
    });
});

describe('the primary device, as the PC’s own page (PAIRING-59, 60, 64)', () => {
    let s: Running;
    beforeAll(async () => {
        quiet();
        s = await startDaemon();
    }, START_TIMEOUT_MS);
    afterAll(async () => {
        await s.stop();
        vi.restoreAllMocks();
    });

    it("PAIRING-59: the PC's own page claims with no key, and gets no cookie", async () => {
        const res = await s.fromPc(CLAIM);
        expect(res.status).toBe(200);
        expect(res.headers['set-cookie']).toBeUndefined();
        expect(json(res)).toMatchObject({ asker: 'pc', main: 'pc' });
        expect(JSON.parse(fs.readFileSync(s.file(), 'utf8'))).toMatchObject({
            primary: { kind: 'pc' },
            devices: [],
        });
    });

    it('PAIRING-59: a device that loads after it is an ordinary unpaired device, told so', async () => {
        const res = await s.fromDevice(CLAIM);
        expect(res.status).toBe(409);
        expect(json(res)).toEqual({ error: ALREADY_CLAIMED });
        expect(json(await s.fromDevice({ path: '/api/pairing' }))).toEqual({
            asker: 'unpaired',
            hasMain: true,
        });
        expect((await s.fromPc(CLAIM)).status).toBe(409);
    });

    it("PAIRING-64: the PC's own page is the primary device in `mabel status`", async () => {
        const lines: string[] = [];
        const io = { fetch, say: (l: string) => void lines.push(l), command: '~/.local/bin/mabel' };
        expect(await runStatus(s.port, io)).toBe(0);
        expect(lines).toContain("  Primary device: this PC's own browser");
    });

    it('PAIRING-60: an unpaired device cannot manage devices, though the PC is the primary device', async () => {
        const res = await s.fromDevice({ path: '/api/pairing/add', body: {} });
        expect(res.status).toBe(403);
        expect(json(res)).toEqual({ error: ONLY_PRIMARY });
    });
});

describe('a claim only a load makes (PAIRING-59, 61)', () => {
    let s: Running;
    beforeAll(async () => {
        quiet();
        s = await startDaemon();
    }, START_TIMEOUT_MS);
    afterAll(async () => {
        await s.stop();
        vi.restoreAllMocks();
    });

    /* Held here: the daemon's start and restart, `mabel status` and `mabel pairing`. The
     * install's opening of the page (PR #221), an update, the tray's Open and
     * `mabel open` have no code that claims: they open a page or touch nothing of pairing,
     * so there is nothing for a test to run until the page loads. */
    it('PAIRING-61: a start, a restart and the commands the player runs leave Mabel with no primary device', async () => {
        expect(s.daemon.pairing.viewFor({ kind: 'pc' })).toMatchObject({
            asker: 'pc',
            main: 'none',
        });
        const said: string[] = [];
        const command = '~/.local/bin/mabel';
        await runStatus(s.port, { fetch, say: l => void said.push(l), command });
        await runPairing([], s.port, {
            fetch,
            ask: () => Promise.resolve('n'),
            say: l => void said.push(l),
            command,
            afterReset: () => Promise.resolve(),
        });
        expect(said.join('\n')).toContain('No primary device yet');
        /* a restart over the same folder: the daemon starts again, still with none */
        await s.daemon.stop();
        const again = new MabelDaemon({
            port: 0,
            webDistDir: s.dir,
            configDir: s.dir,
            ipcSocketPath: null,
            network: { saved: true, fixed: false },
            startMdns: () => () => undefined,
            pcNames: () => Promise.resolve({ httpsName: HTTPS_NAME, ip: LAN }),
        });
        await again.start();
        try {
            expect(again.pairing.viewFor({ kind: 'pc' })).toMatchObject({ main: 'none' });
        } finally {
            await again.stop();
        }
        /* the first stop is the afterAll's: the daemon it stops again is a no-op */
    });
});

describe('the start of a Mabel paired before the primary device (PAIRING-66)', () => {
    const OLD_DEVICE = {
        id: '0123456789abcdef',
        secretHash: 'a'.repeat(64),
        name: 'iPad · Safari',
        pairedAt: wallClockMs(),
        lastSeen: wallClockMs(),
    };
    const newDaemon = (dir: string) =>
        new MabelDaemon({
            port: 0,
            webDistDir: dir,
            configDir: dir,
            ipcSocketPath: null,
            network: { saved: false, fixed: false },
            startMdns: () => () => undefined,
        });
    const folder = (devices: object[], extra: object = {}) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-migrate-'));
        fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
        fs.writeFileSync(path.join(dir, 'pairing.json'), JSON.stringify({ devices, ...extra }));
        return dir;
    };
    const lines: string[] = [];
    beforeAll(() => {
        vi.spyOn(console, 'warn').mockImplementation(
            (...a: unknown[]) => void lines.push(a.join(' ')),
        );
    });
    afterAll(() => vi.restoreAllMocks());

    const said = () =>
        lines.filter(l => l.includes('was removed once') || l.includes('removed once'));

    it('PAIRING-66: the first start empties the old file, says one line with no device name, and the next start does nothing', async () => {
        const dir = folder([OLD_DEVICE]);
        lines.length = 0;
        const first = newDaemon(dir);
        await first.start();
        try {
            expect(first.pairing.viewFor({ kind: 'pc' })).toMatchObject({
                devices: [],
                main: 'none',
            });
            expect(JSON.parse(fs.readFileSync(path.join(dir, 'pairing.json'), 'utf8'))).toEqual({
                devices: [],
                migrated: true,
            });
            expect(said()).toHaveLength(1);
            expect(said().join()).not.toContain('iPad');
        } finally {
            await first.stop();
        }
        lines.length = 0;
        const second = newDaemon(dir);
        await second.start();
        await second.stop();
        expect(said()).toEqual([]);
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('PAIRING-66: a fresh install and an install with a primary device are untouched and silent', async () => {
        const fresh = folder([]);
        fs.rmSync(path.join(fresh, 'pairing.json'));
        const withMain = folder([OLD_DEVICE], { primary: { kind: 'pc', claimedAt: 1 } });
        for (const dir of [fresh, withMain]) {
            lines.length = 0;
            const d = newDaemon(dir);
            await d.start();
            await d.stop();
            expect(said()).toEqual([]);
        }
        expect(fs.existsSync(path.join(fresh, 'pairing.json'))).toBe(false);
        expect(
            JSON.parse(fs.readFileSync(path.join(withMain, 'pairing.json'), 'utf8')).devices,
        ).toHaveLength(1);
        for (const dir of [fresh, withMain]) fs.rmSync(dir, { recursive: true, force: true });
    });

    it("PAIRING-66: a file that can't be written aborts the start, serving nothing", async () => {
        const dir = folder([OLD_DEVICE]);
        const d = newDaemon(dir);
        fs.chmodSync(dir, 0o500);
        try {
            await expect(d.start()).rejects.toThrow();
        } finally {
            fs.chmodSync(dir, 0o700);
        }
        expect(
            JSON.parse(fs.readFileSync(path.join(dir, 'pairing.json'), 'utf8')).devices,
        ).toHaveLength(1);
        fs.rmSync(dir, { recursive: true, force: true });
    });
});

/** A live connection over https, with the device's cookie when it has one. */
async function openLiveOf(s: Running, cookie?: string, agent = IPAD): Promise<WebSocket> {
    const options: object = {
        ca: fs.readFileSync(path.join(s.dir, 'tls', 'authority.pem'), 'utf8'),
        servername: HTTPS_NAME,
        headers: {
            host: `${HTTPS_NAME}:${s.port}`,
            'user-agent': agent,
            ...(cookie === undefined ? {} : { cookie }),
        },
    };
    const ws = new WebSocket(`wss://${LAN}:${s.port}/ws`, options);
    await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
    });
    return ws;
}

describe('a reset by who asks it (PAIRING-18, 62)', () => {
    let s: Running;
    beforeAll(async () => {
        quiet();
        s = await startDaemon();
    }, START_TIMEOUT_MS);
    afterAll(async () => {
        await s.stop();
        vi.restoreAllMocks();
    });

    const claimAsPhone = async () => {
        const res = await s.fromDevice(CLAIM);
        expect(res.status).toBe(200);
        return cookieOf(res);
    };
    const NONE = { asker: 'unpaired', hasMain: false };
    /* a second, ordinary device, paired by a code from the PC, with its live connection open */
    const pairAndroid = async () => {
        const code = (
            json(await s.fromPc({ path: '/api/pairing/add', body: {} })) as { link: string }
        ).link.split('#pair=')[1];
        const paired = await s.fromDevice(
            { path: '/api/pairing/pair', body: { code } },
            undefined,
            ANDROID,
        );
        expect(paired.status).toBe(200);
        const cookie = cookieOf(paired);
        const ws = await openLiveOf(s, cookie, ANDROID);
        const closed = new Promise<void>(resolve => ws.once('close', () => resolve()));
        return { cookie, closed };
    };
    /* every other device is gone too: its connection closes and its key reads as unpaired */
    const expectGone = async (other: { cookie: string; closed: Promise<void> }) => {
        await other.closed;
        expect(json(await s.fromDevice({ path: '/api/pairing' }, other.cookie, ANDROID))).toEqual(
            NONE,
        );
    };

    /* every entry point is the same factory reset (decision 7) */
    it.each<[string, () => Promise<unknown>]>([
        [
            "the PC page's route (the Steam shortcut's page posts it)",
            () => s.fromPc({ path: '/api/pairing/reset', body: {} }),
        ],
        [
            '`mabel pairing reset`',
            () =>
                runPairing(['reset', '--yes'], s.port, {
                    fetch,
                    ask: () => Promise.resolve('y'),
                    say: () => undefined,
                    command: '~/.local/bin/mabel',
                    afterReset: () => Promise.resolve(),
                }),
        ],
        ["the tray's reset", () => Promise.resolve(s.daemon.pairing.reset())],
    ])(
        'PAIRING-18, 62: a reset from %s removes the primary device too, and the next device claims',
        async (_way, reset) => {
            const cookie = await claimAsPhone();
            const other = await pairAndroid();
            await reset();
            await expectGone(other);
            expect(await mainSeenByPc(s)).toBe('none');
            expect(json(await s.fromDevice({ path: '/api/pairing' }, cookie))).toEqual(NONE);
            expect(JSON.parse(fs.readFileSync(s.file(), 'utf8'))).toEqual({
                devices: [],
                migrated: true,
            });
            expect((await s.fromDevice(CLAIM, undefined, ANDROID)).status).toBe(200);
            await s.fromPc({ path: '/api/pairing/reset', body: {} });
        },
    );

    it("PAIRING-18, 62: a reset from the primary device's own page takes the primary device too, answers it as an unpaired device and closes its connection", async () => {
        const cookie = await claimAsPhone();
        const other = await pairAndroid();
        const ws = await openLiveOf(s, cookie);
        const closed = new Promise<void>(resolve => ws.once('close', () => resolve()));
        const res = await s.fromDevice({ path: '/api/pairing/reset', body: {} }, cookie);
        expect(res.status).toBe(200);
        expect(json(res)).toEqual(NONE);
        await closed;
        await expectGone(other);
        expect(await mainSeenByPc(s)).toBe('none');
        expect(JSON.parse(fs.readFileSync(s.file(), 'utf8'))).toEqual({
            devices: [],
            migrated: true,
        });
        /* the old primary device finds itself unpaired, and its next socket is refused (PAIRING-74) */
        expect(json(await s.fromDevice({ path: '/api/pairing' }, cookie))).toEqual(NONE);
        await expect(openLiveOf(s, cookie)).rejects.toThrow('403');
        expect((await s.fromDevice({ path: '/api/pairing/add', body: {} }, cookie)).status).toBe(
            403,
        );
    });

    it('PAIRING-62: after a reset the first of two claims wins, the removed primary device may claim like any other', async () => {
        const cookie = await claimAsPhone();
        await s.fromDevice({ path: '/api/pairing/reset', body: {} }, cookie);
        const [old, other] = await Promise.all([
            s.fromDevice(CLAIM, cookie, IPAD),
            s.fromDevice(CLAIM, undefined, ANDROID),
        ]);
        expect([old, other].filter(r => r.status === 200)).toHaveLength(1);
        expect([old, other].filter(r => r.status === 409)).toHaveLength(1);
        expect(await mainSeenByPc(s)).toBe('device');
        await s.fromPc({ path: '/api/pairing/reset', body: {} });
    });

    it("PAIRING-59, 62: after a reset the PC's page claims again though its browser kept a removed device's cookie", async () => {
        const cookie = await claimAsPhone();
        await s.fromPc({ path: '/api/pairing/reset', body: {} });
        const claimed = await s.fromPc({ ...CLAIM, headers: { cookie } });
        expect(claimed.status).toBe(200);
        /* the PC is known by being this computer, so its browser is given nothing to keep */
        expect(claimed.headers['set-cookie']).toBeUndefined();
        expect(await mainSeenByPc(s)).toBe('pc');
        await s.fromPc({ path: '/api/pairing/reset', body: {} });
    });

    it("PAIRING-19, 62: the Steam page asks when the PC's own browser is the primary device, though no device is paired, and says nothing to reset when no one is", async () => {
        expect((await s.fromPc(CLAIM)).status).toBe(200);
        const asking = await s.fromPc({ path: RESET_PAGE_PATH });
        expect(asking.status).toBe(200);
        expect(asking.body).toContain('id="remove"');
        expect(asking.body).toContain("This PC's own browser is the primary device.");
        await s.fromPc({ path: '/api/pairing/reset', body: {} });
        const nothing = await s.fromPc({ path: RESET_PAGE_PATH });
        expect(nothing.body).not.toContain('id="remove"');
    });

    it('PAIRING-62: a reset with no primary device page open resets from the PC alone, and one with nothing paired still works', async () => {
        expect((await s.fromPc({ path: '/api/pairing/reset', body: {} })).status).toBe(200);
        expect(await mainSeenByPc(s)).toBe('none');
    });
});

describe('a device that claims or pairs reconnects at its new level (PAIRING-59)', () => {
    let s: Running;
    beforeAll(async () => {
        quiet();
        s = await startDaemon();
    }, START_TIMEOUT_MS);
    afterAll(async () => {
        await s.stop();
        vi.restoreAllMocks();
    });

    const openLive = (cookie?: string, agent = IPAD) => openLiveOf(s, cookie, agent);

    /* an unpaired device's socket is refused at the upgrade (PAIRING-69), so none stays open to be
     * closed when its device claims or pairs: the next socket, with the new cookie, is let in */
    it('PAIRING-59, 69: a phone whose socket was refused claims, and its next socket is the primary device', async () => {
        const asked: string[] = [];
        const real = s.daemon.pairing.askerOf.bind(s.daemon.pairing);
        vi.spyOn(s.daemon.pairing, 'askerOf').mockImplementation(req => {
            const asker = real(req);
            if (req.headers.upgrade === 'websocket')
                asked.push(asker.kind === 'paired' && asker.device.main ? 'primary' : asker.kind);
            return asker;
        });
        await expect(openLive(undefined, ANDROID)).rejects.toThrow('403');
        await expect(openLive()).rejects.toThrow('403');
        expect(asked).toEqual(['unpaired', 'unpaired']);
        const claimed = await s.fromDevice(CLAIM);
        expect(claimed.status).toBe(200);
        /* another browser, with no cookie, is still refused */
        await expect(openLive(undefined, ANDROID)).rejects.toThrow('403');
        const next = await openLive(cookieOf(claimed));
        expect(asked.at(-1)).toBe('primary');
        next.close();
    });

    it('PAIRING-59, 69: a device that pairs with a code is refused a socket before and let in after', async () => {
        const made = await s.fromDevice({ path: '/api/pairing/add', body: {} }, undefined, ANDROID);
        expect(made.status).toBe(403);
        const code = (
            json(await s.fromPc({ path: '/api/pairing/add', body: {} })) as { link: string }
        ).link.split('#pair=')[1];
        await expect(openLive(undefined, ANDROID)).rejects.toThrow('403');
        const paired = await s.fromDevice(
            { path: '/api/pairing/pair', body: { code } },
            undefined,
            ANDROID,
        );
        expect(paired.status).toBe(200);
        const after = await openLive(cookieOf(paired), ANDROID);
        after.close();
    });
});
