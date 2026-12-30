import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GameSlateDaemon } from '../server.js';
import { CARD_ASKED_FOR_MS, ConnectPhone, connectRoutes } from './connect-phone.js';
import { ONLY_PC } from './pairing.js';

/*
 * "Connect a phone or tablet" asked at the PC (FIRSTRUN-04, 05): the ask itself, and against a
 * running daemon that starts with the network off, as a new install does.
 */

function connectWith(over: Partial<ConstructorParameters<typeof ConnectPhone>[0]> = {}) {
    let now = 1000;
    const turnOn = vi.fn((): Promise<string | null> => Promise.resolve(null));
    const phone = new ConnectPhone({
        main: () => 'pc',
        isOn: () => false,
        turnOn,
        now: () => now,
        log: () => {},
        ...over,
    });
    return { phone, turnOn, later: (ms: number) => (now += ms) };
}

describe('the ask (FIRSTRUN-04)', () => {
    it('FIRSTRUN-04: with a primary device the network is turned on, and the PC’s page is told once', async () => {
        const { phone, turnOn } = connectWith();
        expect(await phone.fromPc()).toEqual({ network: 'on', problem: null });
        expect(turnOn).toHaveBeenCalledOnce();
        expect(phone.take()).toBe(true);
        expect(phone.take()).toBe(false);
    });

    it('FIRSTRUN-04: with no primary device it turns nothing on, and the PC’s page is still told, so its button does the rest', async () => {
        const { phone, turnOn } = connectWith({ main: () => 'none' });
        expect(await phone.fromPc()).toEqual({ network: 'left-off', problem: null });
        expect(turnOn).not.toHaveBeenCalled();
        expect(phone.take()).toBe(true);
    });

    it('FIRSTRUN-04: with no primary device and the network on already, the answer says it is on and nothing is turned on', async () => {
        const { phone, turnOn } = connectWith({ main: () => 'none', isOn: () => true });
        expect(await phone.fromPc()).toEqual({ network: 'on', problem: null });
        expect(turnOn).not.toHaveBeenCalled();
    });

    it('FIRSTRUN-04: the reason the network was not turned on is told with the ask, once, for the page to say', async () => {
        const { phone } = connectWith({
            turnOn: () => Promise.resolve('GameSlate could not listen'),
        });
        await phone.fromPc();
        expect(phone.told()).toEqual({ asked: true, problem: 'GameSlate could not listen' });
        expect(phone.told()).toEqual({ asked: false, problem: null });
    });

    it('FIRSTRUN-04: nobody asked, nobody is told', () => {
        expect(connectWith().phone.take()).toBe(false);
    });

    it('FIRSTRUN-04: the page is told within a minute of the ask and not after it', async () => {
        const inTime = connectWith();
        await inTime.phone.fromPc();
        inTime.later(CARD_ASKED_FOR_MS);
        expect(inTime.phone.take()).toBe(true);
        const late = connectWith();
        await late.phone.fromPc();
        late.later(CARD_ASKED_FOR_MS + 1);
        expect(late.phone.take()).toBe(false);
        /* a late page asking clears it too: a second ask is the only way to be told again */
        expect(late.phone.take()).toBe(false);
    });

    it.each([
        [
            'a refusal',
            () => Promise.resolve('GameSlate couldn’t listen on the network: busy'),
            'GameSlate couldn’t listen on the network: busy',
        ],
        ['a write that throws', () => Promise.reject(new Error('EPERM')), 'EPERM'],
    ])(
        'FIRSTRUN-04: %s leaves the network off, says why, and still shows the card',
        async (_n, turnOn, said) => {
            const { phone } = connectWith({ turnOn });
            expect(await phone.fromPc()).toEqual({ network: 'left-off', problem: said });
            expect(phone.take()).toBe(true);
        },
    );
});

let daemon: GameSlateDaemon;
let tmp: string;
let port: number;
let authorityPem: string;
const HTTPS_NAME = 'gamingpc.local';

function networkAddress(): string {
    for (const addrs of Object.values(os.networkInterfaces()))
        for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
    throw new Error('these tests need a network address on this machine (none is up)');
}
const LAN = networkAddress();

beforeAll(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-connect-'));
    fs.writeFileSync(path.join(tmp, 'index.html'), '<!doctype html><p>the app</p>');
    daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: null,
        /* a new install: the network is off until pressed */
        network: { saved: false, fixed: false },
        startMdns: () => () => undefined,
        pcNames: () => Promise.resolve({ httpsName: HTTPS_NAME, ip: LAN }),
    });
    await daemon.start();
    port = daemon.port;
}, 60_000);

afterAll(async () => {
    await daemon.stop();
    vi.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
});

interface Answer {
    status: number;
    body: string;
}
const answer = (resolve: (a: Answer) => void) => (res: http.IncomingMessage) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() }),
    );
};

/** The PC's own page: loopback, with a loopback Host. */
function fromPc(path: string, over: { method?: string; headers?: Record<string, string> } = {}) {
    const method = over.method ?? 'POST';
    return new Promise<Answer>((resolve, reject) => {
        http.request(
            {
                host: '127.0.0.1',
                port,
                method,
                path,
                agent: false,
                headers: {
                    host: `localhost:${port}`,
                    'content-type': 'application/json',
                    ...over.headers,
                },
            },
            answer(resolve),
        )
            .on('error', reject)
            .end(method === 'POST' ? '{}' : undefined);
    });
}

/** Another device on the network, over https by GameSlate's one name. */
function fromDevice(path: string) {
    return new Promise<Answer>((resolve, reject) => {
        https
            .request(
                {
                    host: LAN,
                    servername: HTTPS_NAME,
                    port,
                    ca: authorityPem,
                    method: 'POST',
                    path,
                    agent: false,
                    headers: { host: `${HTTPS_NAME}:${port}`, 'content-type': 'application/json' },
                },
                answer(resolve),
            )
            .on('error', reject)
            .end('{}');
    });
}

const parsed = (a: Answer): unknown => JSON.parse(a.body);

describe('against a daemon whose network is off (FIRSTRUN-04, 05, 06)', () => {
    it('FIRSTRUN-04: the page at every address shape, and a link from another site, leaves the network off and asks for nothing', async () => {
        expect(daemon.lanAccess).toBe(false);
        for (const address of ['/', '/#connect', '/?connect=1', '/?connect=1#connect']) {
            await fromPc(address, { method: 'GET' });
            expect(daemon.lanAccess).toBe(false);
        }
        /* a page of another site posting to the PC is refused, whatever it asks */
        for (const route of ['/api/network', '/api/connect', '/api/connect-card']) {
            const foreign = await fromPc(route, { headers: { origin: 'https://evil.example' } });
            expect(foreign.status).toBe(403);
        }
        expect(daemon.lanAccess).toBe(false);
        expect(parsed(await fromPc('/api/connect-card'))).toEqual({ asked: false, problem: null });
    });

    it('FIRSTRUN-04: with no primary device, `gameslate connect` turns nothing on, and the PC’s page is told once', async () => {
        expect(daemon.pairing.viewFor({ kind: 'pc' })).toMatchObject({ main: 'none' });
        expect(parsed(await fromPc('/api/connect'))).toEqual({
            network: 'left-off',
            problem: null,
        });
        expect(daemon.lanAccess).toBe(false);
        expect(parsed(await fromPc('/api/connect-card'))).toEqual({ asked: true, problem: null });
        expect(parsed(await fromPc('/api/connect-card'))).toEqual({ asked: false, problem: null });
    });

    it('FIRSTRUN-04, 05: with a primary device, `gameslate connect` turns the network on, and the PC’s page is told once', async () => {
        expect((await fromPc('/api/pairing/claim')).status).toBe(200);
        expect(parsed(await fromPc('/api/connect'))).toEqual({ network: 'on', problem: null });
        expect(daemon.lanAccess).toBe(true);
        expect(parsed(await fromPc('/api/connect-card'))).toEqual({ asked: true, problem: null });
        expect(parsed(await fromPc('/api/connect-card'))).toEqual({ asked: false, problem: null });
        authorityPem = fs.readFileSync(path.join(tmp, 'tls', 'authority.pem'), 'utf8');
    });

    it('FIRSTRUN-06: a second device is refused both routes, and cannot clear the PC’s ask', async () => {
        await fromPc('/api/connect');
        for (const route of ['/api/connect', '/api/connect-card']) {
            const refused = await fromDevice(route);
            expect(refused.status).toBe(403);
            expect(parsed(refused)).toEqual({ error: ONLY_PC });
        }
        expect(parsed(await fromPc('/api/connect-card'))).toEqual({ asked: true, problem: null });
    });

    it('FIRSTRUN-04: a request that came through a proxy on the PC is not the PC', async () => {
        for (const route of ['/api/connect', '/api/connect-card']) {
            const proxied = await fromPc(route, { headers: { 'x-forwarded-for': '192.168.1.40' } });
            expect(proxied.status).toBe(403);
        }
    });
});

describe('the routes judge the asker themselves, as well as the daemon’s gate (FIRSTRUN-06)', () => {
    it('FIRSTRUN-06: a request from another address is refused by the handler, and nothing is turned on or cleared', async () => {
        const { phone, turnOn } = connectWith();
        await phone.fromPc();
        const routes = connectRoutes(phone, ONLY_PC);
        /* served with no gate in front, on every address, so only the handler can refuse */
        const server = http.createServer((req, res) =>
            routes.find(r => r.path === req.url)?.handle(req, res, ''),
        );
        await new Promise<void>(resolve => server.listen(0, '0.0.0.0', resolve));
        const address = server.address();
        const at = typeof address === 'object' && address !== null ? address.port : 0;
        turnOn.mockClear();
        try {
            for (const route of ['/api/connect', '/api/connect-card']) {
                const refused = await new Promise<Answer>((resolve, reject) =>
                    http
                        .request(
                            { host: LAN, port: at, method: 'POST', path: route, agent: false },
                            answer(resolve),
                        )
                        .on('error', reject)
                        .end('{}'),
                );
                expect(refused.status).toBe(403);
            }
        } finally {
            server.close();
        }
        expect(turnOn).not.toHaveBeenCalled();
        expect(phone.take()).toBe(true);
    });
});
