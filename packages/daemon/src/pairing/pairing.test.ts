import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import createDebug from 'debug';
import WebSocket from 'ws';
import { GameSlateDaemon } from '../server.js';
import net from 'node:net';
import tls from 'node:tls';
import { CODE_REFUSED, ONLY_PAIRED, ONLY_PC, ONLY_PRIMARY, Pairing } from './pairing.js';
import { DEVICE_COOKIE, PairingStore } from './store.js';
import { RESET_PAGE_CSP, RESET_PAGE_PATH } from './reset-page.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { PluginControl } from '../plugins/control.js';
import { emptyPluginControl, grantsFor, loaded } from '../testing/plugin-control.js';
import { FileGrants } from '../plugins/file-grants.js';
import { InstallRoutes } from '../install/install-routes.js';
import { PluginInstaller } from '../install/installer.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';

/*
 * Pairing against a running daemon with other devices let in (PAIRING-10..18, 22, 26, 27). A
 * connection to this machine's own network address comes from that address, not loopback: the
 * test's stand-in for a phone. The PC is a loopback connection with a loopback Host.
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

let daemon: GameSlateDaemon;
let tmp: string;
let port: number;
let authorityPem: string;
/* everything the daemon writes to its console and to stderr while the tests run, `debug`'s
 * `gameslate:*` lines included (PAIRING-22) */
const logged: string[] = [];
const stderrLines: string[] = [];
let debugWas = '';

beforeAll(async () => {
    for (const level of ['log', 'warn', 'error', 'info', 'debug'] as const) {
        vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
            logged.push(args.map(String).join(' '));
        });
    }
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
        logged.push(String(chunk));
        stderrLines.push(String(chunk));
        return true;
    });
    debugWas = createDebug.disable();
    createDebug.enable('gameslate:*');
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pairing-'));
    fs.writeFileSync(path.join(tmp, 'index.html'), '<!doctype html><p>the app</p>');
    fs.mkdirSync(path.join(tmp, 'assets'));
    fs.writeFileSync(path.join(tmp, 'assets', 'app-0123abcd.js'), 'void 0;');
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
    /* the cog's routes, those for plugins added by URL among them, as the daemon's start-up
     * gives them */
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
    daemon.setPluginControl(
        emptyPluginControl(
            tmp,
            { installer, routes: new InstallRoutes(installer, () => 0) },
            daemon.consent,
        ),
    );
    port = daemon.port;
    authorityPem = fs.readFileSync(path.join(tmp, 'tls', 'authority.pem'), 'utf8');
}, START_TIMEOUT_MS);

afterAll(async () => {
    await daemon.stop();
    createDebug.disable();
    createDebug.enable(debugWas);
    vi.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
});

type Answer = { status: number; headers: http.IncomingHttpHeaders; body: string };

interface Ask {
    path: string;
    method?: string;
    headers?: Record<string, string>;
    body?: object;
}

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

const bodyOf = (ask: Ask) => (ask.body === undefined ? undefined : JSON.stringify(ask.body));
const methodOf = (ask: Ask) => ask.method ?? (ask.body === undefined ? 'GET' : 'POST');

/** The PC's own page: plain http on loopback, with a loopback Host. */
function fromPc(ask: Ask, host = `localhost:${port}`): Promise<Answer> {
    return new Promise((resolve, reject) => {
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
    });
}

/** A device on the network over https by the one name; `cookie` is its device cookie. */
function fromDevice(ask: Ask, cookie?: string, from = LAN): Promise<Answer> {
    return new Promise((resolve, reject) => {
        https
            .request(
                {
                    host: from,
                    servername: HTTPS_NAME,
                    port,
                    ca: authorityPem,
                    method: methodOf(ask),
                    path: ask.path,
                    agent: false,
                    headers: {
                        host: `${HTTPS_NAME}:${port}`,
                        'content-type': 'application/json',
                        'user-agent': IPAD,
                        ...(cookie === undefined ? {} : { cookie }),
                        ...ask.headers,
                    },
                },
                collect(resolve),
            )
            .on('error', reject)
            .end(bodyOf(ask));
    });
}

const json = (a: Answer): unknown => JSON.parse(a.body);

/** A new code from the PC: its id and the code in its link's fragment. */
async function newCode(): Promise<{
    id: string;
    code: string;
    link: string;
    shortCode: string;
    body: string;
}> {
    const made = await fromPc({ path: '/api/pairing/add', body: {} });
    expect(made.status).toBe(200);
    const { id, link, shortCode } = json(made) as { id: string; link: string; shortCode: string };
    const code = /#pair=(.+)$/.exec(link)?.[1];
    if (code === undefined) throw new Error(`no code in ${link}`);
    return { id, code, link, shortCode, body: made.body };
}

/** Pairs a device: the cookie its browser would send back. */
async function pairDevice(): Promise<{ cookie: string; setCookie: string }> {
    const { code } = await newCode();
    const paired = await fromDevice({ path: '/api/pairing/pair', body: { code } });
    expect(paired.status).toBe(200);
    const setCookie = paired.headers['set-cookie']?.[0] ?? '';
    return { cookie: setCookie.split(';')[0] ?? '', setCookie };
}

/** A paired device's live socket: by address, naming the certificate's name for TLS and the
 * Host, as a device would. */
async function openLive(cookie: string): Promise<WebSocket> {
    const options: object = {
        ca: authorityPem,
        servername: HTTPS_NAME,
        headers: { host: `${HTTPS_NAME}:${port}`, cookie },
    };
    const ws = new WebSocket(`wss://${LAN}:${port}/ws`, options);
    await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
    });
    return ws;
}

/** A body that never arrives whole: a request declaring more than it sends, then reset. */
function abortedPost(route: string, viaTls: boolean): Promise<void> {
    return new Promise(resolve => {
        const options = {
            host: viaTls ? LAN : '127.0.0.1',
            port,
            method: 'POST',
            path: route,
            agent: false,
            headers: {
                host: viaTls ? `${HTTPS_NAME}:${port}` : `localhost:${port}`,
                'content-type': 'application/json',
                'content-length': '100',
            },
            ...(viaTls ? { servername: HTTPS_NAME, ca: authorityPem } : {}),
        };
        const req = (viaTls ? https : http).request(options);
        req.on('error', () => undefined);
        req.on('close', () => resolve());
        req.write('{"c');
        setTimeout(() => req.destroy(), 50);
    });
}

const devicesOnPc = async () =>
    (json(await fromPc({ path: '/api/pairing' })) as { devices: { id: string }[] }).devices;

describe('Add a device', () => {
    it("PAIRING-11, 12: the PC's code is in the https link's fragment, and pairs a device once", async () => {
        const { code, link } = await newCode();
        expect(link).toBe(`https://${HTTPS_NAME}:${port}/#pair=${code}`);
        const made = await fromPc({ path: '/api/pairing' });
        expect(json(made)).toMatchObject({ asker: 'pc' });
        const first = await fromDevice({ path: '/api/pairing/pair', body: { code } });
        expect(first.status).toBe(200);
        expect(json(first)).toEqual({ asker: 'paired', name: 'iPad · Safari', hasMain: false });
        const again = await fromDevice({ path: '/api/pairing/pair', body: { code } });
        expect(again.status).toBe(403);
        expect(json(again)).toEqual({ error: CODE_REFUSED });
    });

    it('PAIRING-132: a code never made and a spent one get the same status and the same line, the one that says the code did not work', async () => {
        const { code } = await newCode();
        await fromDevice({ path: '/api/pairing/pair', body: { code } });
        /* both wrong tries come from the loopback address: the LAN address's tally is nearly full */
        const spent = await fromDevice(
            { path: '/api/pairing/pair', body: { code } },
            undefined,
            '127.0.0.1',
        );
        const never = await fromDevice(
            { path: '/api/pairing/pair', body: { code: 'A'.repeat(code.length) } },
            undefined,
            '127.0.0.1',
        );
        expect(spent.status).toBe(never.status);
        expect(json(spent)).toEqual(json(never));
        expect(CODE_REFUSED).toBe(
            "That code didn't work. Check the eight digits, or get a new code on the PC.",
        );
        expect(json(never)).toEqual({ error: CODE_REFUSED });
    });

    it('PAIRING-75: the typed code pairs a device through the route, once, and ends the link’s code; and the link ends the typed one', async () => {
        const first = await newCode();
        expect(first.shortCode).toMatch(/^\d{4} \d{4}$/);
        const typed = await fromDevice({
            path: '/api/pairing/pair',
            body: { code: first.shortCode },
        });
        expect(typed.status).toBe(200);
        expect(typed.headers['set-cookie']?.[0]).toMatch(/^__Host-gameslate-device=/);
        expect(json(typed)).toMatchObject({ asker: 'paired' });
        /* one wrong try only: every test here comes from one address, and five slow it */
        const dead = await fromDevice({ path: '/api/pairing/pair', body: { code: first.code } });
        expect(dead.status).toBe(403);
        expect(json(dead)).toEqual({ error: CODE_REFUSED });
        /* the other way round (the typed half dies with the link) is held in the store's test */
        const second = await newCode();
        const linked = await fromDevice({ path: '/api/pairing/pair', body: { code: second.code } });
        expect(linked.status).toBe(200);
    });

    it('PAIRING-75: a typed code is never taken over plain http, not even from the PC, and the refused try does not spend it', async () => {
        const { shortCode } = await newCode();
        const res = await fromPc({ path: '/api/pairing/pair', body: { code: shortCode } });
        expect(res.status).toBe(403);
        expect(res.headers['set-cookie']).toBeUndefined();
        const still = await fromDevice({ path: '/api/pairing/pair', body: { code: shortCode } });
        expect(still.status).toBe(200);
    });

    it('PAIRING-26: the cookie is __Host-, Secure, HttpOnly, SameSite=Strict, Path=/, no Domain', async () => {
        const { setCookie } = await pairDevice();
        const [pair, ...attributes] = setCookie.split(/;\s*/);
        expect(pair).toMatch(/^__Host-gameslate-device=[A-Za-z0-9_-]{43}$/);
        expect(attributes).toEqual(
            expect.arrayContaining(['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/']),
        );
        expect(setCookie).not.toMatch(/Domain=/i);
    });

    it('PAIRING-26: a pairing always sets a new secret, never the cookie the device sent', async () => {
        const { cookie } = await pairDevice();
        const { code } = await newCode();
        const again = await fromDevice({ path: '/api/pairing/pair', body: { code } }, cookie);
        expect(again.status).toBe(200);
        const fresh = again.headers['set-cookie']?.[0]?.split(';')[0];
        expect(fresh).toMatch(/^__Host-gameslate-device=[A-Za-z0-9_-]{43}$/);
        expect(fresh).not.toBe(cookie);
    });

    it('PAIRING-12: a code is never taken over plain http, not even from the PC', async () => {
        const { code } = await newCode();
        const res = await fromPc({ path: '/api/pairing/pair', body: { code } });
        expect(res.status).toBe(403);
        expect(res.headers['set-cookie']).toBeUndefined();
        /* the refused try didn't spend it */
        const paired = await fromDevice({ path: '/api/pairing/pair', body: { code } });
        expect(paired.status).toBe(200);
    });

    it('PAIRING-13: the PC lists the device by name, with when it was last seen, and its pending codes', async () => {
        await fromPc({ path: '/api/pairing/reset', body: {} });
        await pairDevice();
        const { id } = await newCode();
        const view = json(await fromPc({ path: '/api/pairing' }));
        expect(view).toMatchObject({
            asker: 'pc',
            devices: [{ name: 'iPad · Safari', lastSeen: expect.any(Number) }],
            pending: [{ id, expiresInS: expect.any(Number) }],
        });
        /* exact on the store's own clock (pairing-store.test.ts); here, real time passes */
        const left = (view as { pending: { expiresInS: number }[] }).pending[0]?.expiresInS ?? 0;
        expect(left).toBeGreaterThan(0);
        expect(left).toBeLessThanOrEqual(900);
    });
});

describe('who manages devices (PAIRING-27)', () => {
    const managing: readonly Ask[] = [
        { path: '/api/pairing/add', body: {} },
        { path: '/api/pairing/cancel', body: { id: '0000000000000000' } },
        { path: '/api/pairing/remove', body: { id: '0000000000000000' } },
        { path: '/api/pairing/reset', body: {} },
    ];

    it.each(managing)('refuses $path to an unpaired device and to a paired one', async ask => {
        const { cookie } = await pairDevice();
        const before = (await devicesOnPc()).length;
        for (const device of [undefined, cookie]) {
            const res = await fromDevice(ask, device);
            expect(res.status).toBe(403);
            expect(json(res)).toEqual({ error: ONLY_PRIMARY });
        }
        expect(await devicesOnPc()).toHaveLength(before);
    });

    it('lists the devices to the PC only', async () => {
        const { cookie } = await pairDevice();
        expect(json(await fromDevice({ path: '/api/pairing' }, cookie))).toEqual({
            asker: 'paired',
            name: 'iPad · Safari',
            hasMain: false,
        });
        expect(json(await fromDevice({ path: '/api/pairing' }))).toEqual({
            asker: 'unpaired',
            hasMain: false,
        });
        expect(json(await fromPc({ path: '/api/pairing' }))).toMatchObject({ asker: 'pc' });
    });
});

/* The Host leg (a loopback socket naming the PC's .local name or address) is refused before
 * here by the Host allowlist in this test's daemon; `isThisComputer`'s own table holds it
 * (network-access.test.ts). */
describe('the PC is a loopback socket, a loopback Host and no proxy header (PAIRING-10)', () => {
    it.each([
        [
            'a loopback socket with a proxy header',
            { 'x-forwarded-for': '192.168.1.40' },
            null,
            ONLY_PRIMARY,
        ],
        [
            'a loopback socket with a Tailscale header',
            { 'tailscale-user-login': 'x' },
            null,
            ONLY_PRIMARY,
        ],
        ['a loopback socket with a foreign Origin', { origin: 'https://evil.example' }, null, null],
        ['a loopback socket with a foreign Host', {}, `evil.example:${port}`, null],
    ])('%s is refused what only the PC may do', async (_, headers, host, error) => {
        const res = await fromPc(
            { path: '/api/pairing/add', body: {}, headers },
            host ?? `localhost:${port}`,
        );
        expect(res.status).toBe(403);
        /* refused as not the PC, not by an earlier check that would hide a broken one */
        if (error !== null) expect(res.body).toBe(JSON.stringify({ error }));
        expect(await fromPc({ path: '/api/pairing' })).toMatchObject({ status: 200 });
    });

    it('a network socket naming localhost is refused', async () => {
        const res = await fromDevice({
            path: '/api/pairing/add',
            body: {},
            headers: { host: `localhost:${port}` },
        });
        expect(res.status).toBe(403);
        expect(json(res)).toEqual({ error: ONLY_PRIMARY });
    });
});

describe('what needs a paired device (PAIRING-16)', () => {
    const changes: readonly Ask[] = [
        { path: '/api/plugins/feature', body: { pluginId: 'none', feature: 'live', on: true } },
        { path: '/api/plugins/install', body: {} },
        { path: '/api/jobs/start', body: {} },
        { path: '/api/jobs/cancel', body: {} },
        { path: '/api/updates/check', body: {} },
    ];

    it.each(changes)(
        '$path is refused to an unpaired device, and passes for a paired one and the PC',
        async ask => {
            const refused = await fromDevice(ask);
            expect(refused.status).toBe(403);
            expect(json(refused)).toEqual({ error: ONLY_PAIRED });
            const { cookie } = await pairDevice();
            const paired = await fromDevice(ask, cookie);
            expect(paired.body).not.toContain(ONLY_PAIRED);
            expect((await fromPc(ask)).body).not.toContain(ONLY_PAIRED);
        },
    );

    it("a paired device's cookie over plain http counts for nothing", async () => {
        const { cookie } = await pairDevice();
        const res = await new Promise<Answer>((resolve, reject) => {
            http.request(
                {
                    host: LAN,
                    port,
                    method: 'POST',
                    path: '/api/jobs/start',
                    agent: false,
                    headers: { host: `${HTTPS_NAME}:${port}`, cookie },
                },
                collect(resolve),
            )
                .on('error', reject)
                .end('{}');
        });
        /* network http answers only the landing page: never the change */
        expect(res.status).not.toBe(200);
        expect(res.body).not.toContain('"state"');
    });
});

describe('Remove and Reset', () => {
    it("PAIRING-14: Remove closes the device's open connection at once, and its next change is refused", async () => {
        const { cookie } = await pairDevice();
        const ws = await openLive(cookie);
        const closed = new Promise<void>(resolve => ws.once('close', () => resolve()));
        const listed = (
            json(await fromDevice({ path: '/api/pairing' }, cookie)) as {
                name: string;
            }
        ).name;
        expect(listed).toBe('iPad · Safari');
        const devices = await devicesOnPc();
        const id = devices[0]?.id;
        for (const d of devices) await fromPc({ path: '/api/pairing/remove', body: { id: d.id } });
        expect(id).toBeDefined();
        await closed;
        const after = await fromDevice({ path: '/api/jobs/cancel', body: {} }, cookie);
        expect(json(after)).toEqual({ error: ONLY_PAIRED });
        expect(json(await fromDevice({ path: '/api/pairing' }, cookie))).toEqual({
            asker: 'unpaired',
            hasMain: false,
        });
    });

    /* the PC's page and `gameslate pairing reset` post the route; the tray calls it directly */
    const resets = [
        {
            way: 'the PC page’s route',
            reset: async () =>
                expect((await fromPc({ path: '/api/pairing/reset', body: {} })).status).toBe(200),
        },
        {
            way: 'Pairing.reset() (the tray’s call)',
            reset: () => Promise.resolve(daemon.pairing.reset()),
        },
    ];

    it.each(resets)(
        'PAIRING-18: Reset by $way unpairs every device, closes their connections and cancels every code',
        async ({ reset }) => {
            const a = await pairDevice();
            const b = await pairDevice();
            const { code } = await newCode();
            const ws = await openLive(a.cookie);
            const closed = new Promise<void>(resolve => ws.once('close', () => resolve()));
            await reset();
            await closed;
            for (const { cookie } of [a, b])
                expect(json(await fromDevice({ path: '/api/pairing' }, cookie))).toEqual({
                    asker: 'unpaired',
                    hasMain: false,
                });
            const late = await fromDevice({ path: '/api/pairing/pair', body: { code } });
            expect(late.status).toBe(403);
            expect(await devicesOnPc()).toEqual([]);
        },
    );
});

describe("the Steam shortcut's Reset page (PAIRING-19)", () => {
    it('PAIRING-19: the PC gets the page, with its own policy and what pairing holds', async () => {
        await pairDevice();
        await newCode();
        await newCode();
        const page = await fromPc({ path: RESET_PAGE_PATH });
        expect(page.status).toBe(200);
        expect(page.headers['content-type']).toBe('text/html; charset=utf-8');
        expect(page.headers['content-security-policy']).toBe(RESET_PAGE_CSP);
        expect(page.headers['cross-origin-opener-policy']).toBe('same-origin');
        expect(page.headers['cache-control']).toBe('no-store');
        /* read from the PC's own view: earlier tests leave devices and codes of their own */
        const view = json(await fromPc({ path: '/api/pairing' })) as {
            devices: unknown[];
            pending: unknown[];
        };
        const devices = view.devices.length;
        const pending = view.pending.length;
        /* apart, so a page that swapped them reads wrong */
        expect(pending).not.toBe(devices);
        expect(page.body).toContain(
            `${devices} ${devices === 1 ? 'device is' : 'devices are'} paired, and ${pending} pairing codes are waiting.`,
        );
    });

    it.each([
        ['an unpaired device', () => fromDevice({ path: RESET_PAGE_PATH })],
        [
            'a paired device',
            async () => fromDevice({ path: RESET_PAGE_PATH }, (await pairDevice()).cookie),
        ],
        [
            'a network socket naming localhost',
            () => fromDevice({ path: RESET_PAGE_PATH, headers: { host: `localhost:${port}` } }),
        ],
        [
            'a loopback socket with a proxy header',
            () => fromPc({ path: RESET_PAGE_PATH, headers: { 'x-forwarded-for': '192.168.1.40' } }),
        ],
    ])('PAIRING-19: %s is refused the page, and learns nothing of pairing', async (_, ask) => {
        const res = await ask();
        expect(res.status).toBe(403);
        expect(json(res)).toEqual({ error: ONLY_PC });
    });

    it('PAIRING-19: over plain http from the network the page is the landing page, as every path there', async () => {
        const res = await new Promise<Answer>((resolve, reject) => {
            http.request(
                {
                    host: LAN,
                    port,
                    method: 'GET',
                    path: RESET_PAGE_PATH,
                    agent: false,
                    headers: { host: `${HTTPS_NAME}:${port}` },
                },
                collect(resolve),
            )
                .on('error', reject)
                .end();
        });
        expect(res.status).toBe(302);
        expect(res.headers.location).toBe('/');
        expect(res.body).not.toContain('paired');
    });

    it("PAIRING-19: the page's Remove posts the PC's reset route, which the page's own Origin passes", async () => {
        await pairDevice();
        const reset = await fromPc({
            path: '/api/pairing/reset',
            body: {},
            headers: { origin: `http://localhost:${port}` },
        });
        expect(reset.status).toBe(200);
        expect(await devicesOnPc()).toEqual([]);
    });
});

describe('secrets (PAIRING-22, 76)', () => {
    it('the code and the device secret are in no log and in no answer but the one that sets the cookie', async () => {
        const { code, shortCode } = await newCode();
        /* PAIRING-76: the code is waiting, with its typed half, and no listing holds it */
        const waiting = await fromPc({ path: '/api/pairing' });
        expect(waiting.body).toContain('"pending":[{');
        /* a wrong typed code, then a right one of a second code, both spent here (PAIRING-76) */
        const wrongDigits = shortCode.startsWith('0000') ? '99999999' : '00000000';
        /* from the loopback address over TLS: the LAN address's tally is full from the tests above */
        const wrongTyped = await fromDevice(
            { path: '/api/pairing/pair', body: { code: wrongDigits } },
            undefined,
            '127.0.0.1',
        );
        expect(wrongTyped.status).toBe(403);
        const second = await newCode();
        const typedPaired = await fromDevice({
            path: '/api/pairing/pair',
            body: { code: second.shortCode },
        });
        expect(typedPaired.status).toBe(200);
        const paired = await fromDevice({ path: '/api/pairing/pair', body: { code } });
        const secret = paired.headers['set-cookie']?.[0]?.split(';')[0]?.split('=')[1] ?? '';
        expect(secret).toHaveLength(43);
        const seen = [
            waiting,
            wrongTyped,
            typedPaired,
            await fromPc({ path: '/api/pairing' }),
            await fromDevice({ path: '/api/pairing' }, `__Host-gameslate-device=${secret}`),
        ].map(a => a.body);
        for (const text of [...logged, ...seen, paired.body]) {
            expect(text).not.toContain(shortCode);
            expect(text).not.toContain(shortCode.replace(' ', ''));
            expect(text).not.toContain(second.shortCode);
            expect(text).not.toContain(second.shortCode.replace(' ', ''));
            expect(text).not.toContain(wrongDigits);
        }
        const file = fs.readFileSync(path.join(tmp, 'pairing.json'), 'utf8');
        expect(file).not.toContain(shortCode);
        expect(file).not.toContain(shortCode.replace(' ', ''));
        /* the spies see `debug`'s lines: one is written while it runs (the daemon's own) */
        expect(stderrLines.some(line => line.includes('gameslate:'))).toBe(true);
        for (const text of [...logged, ...seen, paired.body]) {
            expect(text).not.toContain(code);
            expect(text).not.toContain(secret);
        }
        expect(fs.readFileSync(path.join(tmp, 'pairing.json'), 'utf8')).not.toContain(secret);
    });
});

/* Network http reaches only the landing page, so this is held here, on Pairing itself: a
 * `Secure` cookie can only arrive over plain http from a rewritten page. */
describe('who is asking (PAIRING-26)', () => {
    it('a paired cookie counts over TLS only, never over plain http from the network', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-asker-'));
        const store = new PairingStore({ configDir: dir, now: () => 0, monotonic: () => 0 });
        const pairing = new Pairing({ store, links: () => null, port: () => 4310 });
        const spent = store.spendCode(store.addCode().code, '192.168.1.250', IPAD);
        if (spent.kind !== 'paired') throw new Error(`not paired: ${spent.kind}`);
        const headers = { host: `${HTTPS_NAME}:4310`, cookie: `${DEVICE_COOKIE}=${spent.secret}` };
        const plain = new net.Socket();
        Object.defineProperty(plain, 'remoteAddress', { value: '192.168.1.250' });
        const secure = new tls.TLSSocket(new net.Socket());
        Object.defineProperty(secure, 'remoteAddress', { value: '192.168.1.250' });
        expect(pairing.askerOf({ headers, socket: plain })).toEqual({ kind: 'unpaired' });
        expect(pairing.askerOf({ headers, socket: secure })).toMatchObject({ kind: 'paired' });
        plain.destroy();
        secure.destroy();
        fs.rmSync(dir, { recursive: true, force: true });
    });
});

describe('the cookie renews with use (PAIRING-15)', () => {
    it("PAIRING-15: the app's who-am-I renews a paired device's cookie for 400 days, never cached, and nobody else's", async () => {
        const { cookie } = await pairDevice();
        const read = await fromDevice({ path: '/api/pairing' }, cookie);
        expect(read.status).toBe(200);
        expect(read.headers['cache-control']).toBe('no-store');
        const renewed = read.headers['set-cookie']?.[0] ?? '';
        expect(renewed.split(';')[0]).toBe(cookie);
        expect(renewed).toContain('Max-Age=34560000');
        expect((await fromDevice({ path: '/api/pairing' })).headers['set-cookie']).toBeUndefined();
        expect((await fromPc({ path: '/api/pairing' })).headers['set-cookie']).toBeUndefined();
    });

    /* a cache that keeps headers would keep the secret beside a public file (the 2026-12-19
     * audit's Low 2) */
    it.each([
        ['the app', '/'],
        ['a built asset, cached for a year', '/assets/app-0123abcd.js'],
        ['a page that is not there', '/registry/nothing'],
        ["GameSlate's certificate", '/gameslate.crt'],
        ['the plugin list', '/api/plugins'],
    ])('PAIRING-15: no other answer carries it: %s', async (_, target) => {
        const { cookie } = await pairDevice();
        const res = await fromDevice({ path: target }, cookie);
        expect(res.status).not.toBe(403);
        expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('a change a paired device makes carries no cookie either', async () => {
        const { cookie } = await pairDevice();
        const res = await fromDevice({ path: '/api/jobs/cancel', body: {} }, cookie);
        expect(res.status).toBe(200);
        expect(res.headers['set-cookie']).toBeUndefined();
    });
});

describe('a body that never arrives', () => {
    it('is answered or dropped, and GameSlate keeps running, on every pairing route', async () => {
        const crashes: unknown[] = [];
        const record = (e: unknown) => crashes.push(e);
        process.on('unhandledRejection', record);
        for (const [route, viaTls] of [
            ['/api/pairing/pair', true],
            ['/api/pairing/add', false],
            ['/api/pairing/reset', false],
            ['/api/plugins/feature', false],
        ] as const)
            await abortedPost(route, viaTls);
        /* the server sees each reset a moment after the client does: room for it, then a
         * request of its own behind them */
        await new Promise(resolve => setTimeout(resolve, 500));
        expect((await fromPc({ path: '/api/pairing' })).status).toBe(200);
        process.off('unhandledRejection', record);
        expect(crashes).toEqual([]);
    });
});

/* Last in the file: the daemon keeps the plugin control it is given, with its build routes, and
 * the build left running. A test below this one would meet both (PAIRING-16's rows of
 * /api/jobs/* would start real builds). */
describe('work a removed device started (PAIRING-41)', () => {
    it('Remove and Reset leave its map build running, and the PC can still cancel it', async () => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pairing-home-'));
        vi.stubEnv('HOME', home);
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const configDir = path.join(home, '.config');
        const plugins = loaded();
        const cancel = vi.fn();
        let workerStarted = () => {};
        const started = new Promise<void>(resolve => (workerStarted = resolve));
        const control = new PluginControl({
            loaded: plugins,
            fileGrants: grantsFor(configDir, plugins),
            blocks: new ReadingBlocks(configDir, () => {}),
            reading: () => ({ records: [], activeGame: null }),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(home, 'local-assets'),
            onLiveSources: () => {},
            onAssetsUpdated: () => {},
            log: () => {},
            downloads: { fileFor: () => Promise.reject(new Error('no downloads here')) },
            gameFolders: () => gameFolderRoots(home, () => {}),
            refreshFolders: () => Promise.resolve(),
            consent: daemon.consent,
            /* a build that runs until it's cancelled */
            startAssetJob: () => {
                workerStarted();
                return { done: new Promise(() => {}), cancel };
            },
        });
        try {
            expect(control.setFeature('demo', 'assets', true)).toBeNull();
            daemon.setPluginControl(control);
            const { cookie } = await pairDevice();
            const build = { gameId: 'g', folder: '~/Games/g' };
            expect(
                (await fromDevice({ path: '/api/jobs/start', body: build }, cookie)).status,
            ).toBe(200);
            await started;
            for (const d of await devicesOnPc())
                await fromPc({ path: '/api/pairing/remove', body: { id: d.id } });
            expect(await devicesOnPc()).toEqual([]);
            /* nothing new from it, and what it started still runs */
            expect(json(await fromDevice({ path: '/api/jobs/cancel', body: {} }, cookie))).toEqual({
                error: ONLY_PAIRED,
            });
            expect(control.currentJob()).toMatchObject({ gameId: 'g', state: 'running' });
            expect(cancel).not.toHaveBeenCalled();
            /* the PC's own page still shows it */
            expect(json(await fromPc({ path: '/api/plugins' }))).toMatchObject({
                job: { gameId: 'g', state: 'running' },
            });
            /* Reset neither */
            expect((await fromPc({ path: '/api/pairing/reset', body: {} })).status).toBe(200);
            expect(control.currentJob()).toMatchObject({ gameId: 'g', state: 'running' });
            expect(cancel).not.toHaveBeenCalled();
            expect((await fromPc({ path: '/api/jobs/cancel', body: {} })).status).toBe(200);
            expect(cancel).toHaveBeenCalledTimes(1);
        } finally {
            vi.unstubAllEnvs();
            fs.rmSync(home, { recursive: true, force: true });
        }
    });
});

describe("the first-boot answer for the PC's page (PAIRING-65)", () => {
    const FIRST_BOOT = '/api/first-boot';
    /* earlier tests reset on this daemon: start each from a PC page that has read it */
    beforeEach(async () => {
        await fromPc({ path: FIRST_BOOT, body: {} });
    });
    const resetOnPc = async () =>
        expect((await fromPc({ path: '/api/pairing/reset', body: {} })).status).toBe(200);

    it('PAIRING-65: a GET with no Origin (an <img> on any page) neither answers nor clears it', async () => {
        await resetOnPc();
        const img = await fromPc({ path: FIRST_BOOT, method: 'GET' });
        expect(img.body).not.toContain('"reset"');
        expect(json(await fromPc({ path: FIRST_BOOT, body: {} }))).toEqual({ reset: true });
    });

    it('PAIRING-65: before any reset the PC is told nothing was reset, and asking twice changes nothing', async () => {
        expect(json(await fromPc({ path: FIRST_BOOT, body: {} }))).toEqual({ reset: false });
        expect(json(await fromPc({ path: FIRST_BOOT, body: {} }))).toEqual({ reset: false });
    });

    it.each([
        ["the PC's route (the command and the Steam page post it)", resetOnPc],
        ["the tray's call", () => Promise.resolve(daemon.pairing.resetByPc())],
    ])(
        'PAIRING-65: a reset started on the PC by %s is told once, then cleared',
        async (_way, reset) => {
            await reset();
            expect(json(await fromPc({ path: FIRST_BOOT, body: {} }))).toEqual({ reset: true });
            expect(json(await fromPc({ path: FIRST_BOOT, body: {} }))).toEqual({ reset: false });
        },
    );

    it('PAIRING-65: a device is refused the answer, and asking does not clear it for the PC', async () => {
        await resetOnPc();
        const { cookie } = await pairDevice();
        for (const asked of [
            await fromDevice({ path: FIRST_BOOT, body: {} }),
            await fromDevice({ path: FIRST_BOOT, body: {} }, cookie),
        ]) {
            expect(asked.status).toBe(403);
            expect(json(asked)).toEqual({ error: ONLY_PC });
        }
        expect(json(await fromPc({ path: FIRST_BOOT, body: {} }))).toEqual({ reset: true });
    });

    it('PAIRING-65: another site cannot ask the PC for it (the PC page’s own Origin only)', async () => {
        await resetOnPc();
        const foreign = await fromPc({
            path: FIRST_BOOT,
            body: {},
            headers: { origin: 'https://evil.example' },
        });
        expect(foreign.status).toBe(403);
        expect(json(await fromPc({ path: FIRST_BOOT, body: {} }))).toEqual({ reset: true });
        await fromPc({ path: FIRST_BOOT, body: {} });
    });

    it("PAIRING-65: a reset from the primary device's own page cannot open the PC's browser, so it tells the PC's page nothing", async () => {
        await resetOnPc();
        await fromPc({ path: FIRST_BOOT, body: {} });
        const claimed = await fromDevice({ path: '/api/pairing/claim', body: {} });
        expect(claimed.status).toBe(200);
        const cookie = claimed.headers['set-cookie']?.[0]?.split(';')[0] ?? '';
        const reset = await fromDevice({ path: '/api/pairing/reset', body: {} }, cookie);
        expect(reset.status).toBe(200);
        expect(json(await fromPc({ path: FIRST_BOOT, body: {} }))).toEqual({ reset: false });
        await resetOnPc();
    });

    it('PAIRING-65: a reset that cannot be written leaves no first-boot notice', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-firstboot-'));
        const store = new PairingStore({ configDir: dir, now: () => 0, monotonic: () => 0 });
        const pairing = new Pairing({ store, links: () => null, port: () => 4310 });
        vi.spyOn(store, 'reset').mockImplementation(() => {
            throw new Error('EPERM: rename pairing.json');
        });
        expect(() => pairing.resetByPc()).toThrow('EPERM');
        expect(pairing.firstBoot.take()).toBe(false);
        vi.restoreAllMocks();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it("PAIRING-65, 52: the Steam shortcut's page carries PAIRING-52's words with the localhost link and Share's link", async () => {
        await pairDevice();
        const page = await fromPc({ path: RESET_PAGE_PATH });
        expect(page.body).toContain(
            `No screen to open GameSlate on from here, so nothing was opened. The first device to open GameSlate becomes its primary device. On this PC, open http://localhost:${port}/ in its browser; on another device, open http://${HTTPS_NAME}:${port}/.`,
        );
    });
});

/* After the build test above, which leaves its control on the daemon and cancels its build */
describe('the folder found for a running game, to a device that is not paired (GAMEDIR-16)', () => {
    it('GET /api/plugins tells the PC and a paired device the folder, and is refused to a stranger (PAIRING-69)', async () => {
        const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pairing-found-')));
        vi.stubEnv('HOME', home);
        const configDir = path.join(home, '.config');
        const game = path.join(home, 'Apps', 'soh');
        fs.mkdirSync(game, { recursive: true });
        fs.writeFileSync(path.join(game, 'oot.o2r'), 'x');
        const plugins = loaded();
        const [entry] = plugins.plugins;
        const [first] = entry?.manifest.games ?? [];
        if (!entry || !first) throw new Error('the demo plugin has a game');
        const withFiles = {
            ...plugins,
            plugins: [
                {
                    ...entry,
                    manifest: {
                        ...entry.manifest,
                        games: [
                            {
                                ...first,
                                inputs: [
                                    { label: 'Game', folders: ['~/Games/g'], files: ['oot.o2r'] },
                                ],
                            },
                        ],
                    },
                },
            ],
        };
        const running = new RunningFolders(
            configDir,
            () => {},
            () => ({
                exePath: () => path.join(game, 'soh'),
                environment: () => '',
            }),
        );
        const control = new PluginControl({
            loaded: withFiles,
            fileGrants: grantsFor(configDir, withFiles),
            blocks: new ReadingBlocks(configDir, () => {}),
            reading: () => ({ records: [], activeGame: null }),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(home, 'local-assets'),
            onLiveSources: () => {},
            onAssetsUpdated: () => {},
            log: () => {},
            downloads: { fileFor: () => Promise.reject(new Error('no downloads here')) },
            gameFolders: () => gameFolderRoots(home, () => {}, undefined, running),
            refreshFolders: () => Promise.resolve(),
            consent: daemon.consent,
        });
        try {
            daemon.setPluginControl(control);
            running.seen(first, 1);
            const foundIn = (a: Answer) => {
                const body: { plugins: Array<{ games: Array<{ found?: unknown }> }> } = JSON.parse(
                    a.body,
                );
                return body.plugins[0]?.games[0]?.found ?? null;
            };
            expect(foundIn(await fromPc({ path: '/api/plugins' }))).toMatchObject({
                folder: '~/Apps/soh',
            });
            const { cookie } = await pairDevice();
            expect(foundIn(await fromDevice({ path: '/api/plugins' }, cookie))).toMatchObject({
                folder: '~/Apps/soh',
            });
            const stranger = await fromDevice({ path: '/api/plugins' });
            expect(stranger.status).toBe(403);
            expect(stranger.body).toBe(JSON.stringify({ error: ONLY_PAIRED }));
            expect(stranger.body).not.toContain('Apps');
        } finally {
            vi.unstubAllEnvs();
            fs.rmSync(home, { recursive: true, force: true });
        }
    });
});
