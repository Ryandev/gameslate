import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Sources from '@gameslate/sources';
import WebSocket from 'ws';
import { GameSlateDaemon } from '../server.js';
import { NO_MAIN_TO_LET_IN } from './network-access.js';

/*
 * The card's page against a real daemon with two tabs on the PC and a phone (FIRSTRUN-04, 06, 08):
 * the tray turns the network on, a device joins and leaves, another device turns it off, a Factory
 * reset comes while a page is open. Page tests alone give the card a fixed answer; what the PC then
 * tells every open page is held here.
 */

vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return {
        ...actual,
        currentOs: () => actual.osFor(process.platform === 'win32' ? 'win32' : 'linux'),
    };
});

/* this machine's address on the network: a Host that is not the PC's own, as a phone's is */
function networkAddress(): string {
    for (const addrs of Object.values(os.networkInterfaces())) {
        for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
    }
    throw new Error('this test needs a network address on this machine (none is up)');
}
const LAN = networkAddress();

const KEYGEN_TIMEOUT_MS = 60_000;
const dirs: string[] = [];
const open: Array<{ daemon: GameSlateDaemon }> = [];
afterEach(async () => {
    for (const { daemon } of open.splice(0)) await daemon.stop();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

async function startedDaemon() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-connect-live-'));
    dirs.push(dir);
    const daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: dir,
        configDir: dir,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
        startMdns: () => () => undefined,
        pcNames: () => Promise.resolve({ httpsName: 'gamingpc.local', ip: '192.168.1.20' }),
    });
    await daemon.start();
    open.push({ daemon });
    return daemon;
}

function post(
    port: number,
    route: string,
    body: object,
): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
        http.request(
            {
                host: '127.0.0.1',
                port,
                method: 'POST',
                path: route,
                agent: false,
                headers: { host: `localhost:${port}`, 'content-type': 'application/json' },
            },
            res => {
                let text = '';
                res.on('data', (c: Buffer) => (text += c.toString('utf8')));
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }));
            },
        )
            .on('error', reject)
            .end(JSON.stringify(body));
    });
}

const HTTPS_NAME = 'gamingpc.local';

interface Phone {
    ca: string;
    cookie: string;
}

/** A phone the PC paired: a code made on the PC's page, spent over https, as a phone does. */
async function pairedPhone(daemon: GameSlateDaemon, dir: string): Promise<Phone> {
    const { port } = daemon;
    const made: unknown = JSON.parse((await post(port, '/api/pairing/add', {})).body);
    const code = String(
        typeof made === 'object' && made !== null && 'link' in made ? made.link : '',
    ).split('#pair=')[1];
    const ca = fs.readFileSync(path.join(dir, 'tls', 'authority.pem'), 'utf8');
    const spent = await new Promise<string>((resolve, reject) => {
        https
            .request(
                {
                    host: LAN,
                    servername: HTTPS_NAME,
                    port,
                    ca,
                    method: 'POST',
                    path: '/api/pairing/pair',
                    agent: false,
                    headers: { host: `${HTTPS_NAME}:${port}`, 'content-type': 'application/json' },
                },
                res => {
                    res.resume();
                    res.on('end', () => resolve(res.headers['set-cookie']?.[0] ?? ''));
                },
            )
            .on('error', reject)
            .end(JSON.stringify({ code }));
    });
    const cookie = spent.split(';')[0] ?? '';
    expect(cookie).not.toBe('');
    return { ca, cookie };
}

interface Told {
    type: string;
    screensAway?: number;
    networkOn?: boolean;
}

/* a page's live socket: the last thing it was told of the network and of the devices away */
class Tab {
    last: Told | null = null;
    private constructor(private readonly ws: WebSocket) {
        ws.on('message', (d: Buffer) => {
            const msg: Told = JSON.parse(d.toString('utf8'));
            if (msg.type === 'hello' || msg.type === 'heartbeat') this.last = msg;
        });
    }
    /** the PC's own page: `localhost` is the PC (plain http on loopback) */
    static async onPc(port: number): Promise<Tab> {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
            headers: { host: `localhost:${port}`, origin: `http://localhost:${port}` },
        });
        return Tab.opened(ws);
    }
    /** a paired phone's page, over https with its cookie: an unpaired device gets no socket */
    static async onPhone(port: number, phone: Phone): Promise<Tab> {
        const origin = `https://${HTTPS_NAME}:${port}`;
        /* ws hands `servername` and `ca` to TLS, though its types don't list them */
        const options: object = {
            ca: phone.ca,
            servername: HTTPS_NAME,
            headers: { host: `${HTTPS_NAME}:${port}`, cookie: phone.cookie },
            origin,
        };
        return Tab.opened(new WebSocket(`wss://${LAN}:${port}/ws`, options));
    }
    private static async opened(ws: WebSocket): Promise<Tab> {
        const tab = new Tab(ws);
        await new Promise((resolve, reject) => {
            ws.once('open', resolve);
            ws.once('error', reject);
        });
        await settled();
        return tab;
    }
    close(): Promise<void> {
        this.ws.close();
        return settled();
    }
}
const settled = () => new Promise<void>(resolve => setTimeout(resolve, 100));

describe('two tabs on the PC and a phone, against a daemon', () => {
    it(
        'FIRSTRUN-04, 06, 08: the tray, a device, another device turning it off and a Factory reset reach every open page',
        async () => {
            const daemon = await startedDaemon();
            const { port } = daemon;
            expect((await post(port, '/api/pairing/claim', {})).status).toBe(200);
            const tabA = await Tab.onPc(port);
            const tabB = await Tab.onPc(port);
            expect(tabA.last).toMatchObject({ networkOn: false, screensAway: 0 });

            /* the tray's choice: every open page is told the network is on */
            expect(await daemon.connect.fromPc()).toEqual({ network: 'on', problem: null });
            await new Promise(resolve => setTimeout(resolve, 2300));
            expect(tabA.last).toMatchObject({ networkOn: true });
            expect(tabB.last).toMatchObject({ networkOn: true });

            /* a second tab on the PC is not a device; a phone is, and its leaving takes it off */
            const [dir = ''] = dirs;
            const phone = await Tab.onPhone(port, await pairedPhone(daemon, dir));
            expect(tabA.last).toMatchObject({ screensAway: 1 });
            expect(tabB.last).toMatchObject({ screensAway: 1 });
            await phone.close();
            expect(tabA.last).toMatchObject({ screensAway: 0 });

            /* turned off by a device, or in Settings: told to the pages, not left as it was */
            expect((await post(port, '/api/network', { lan: false })).status).toBe(200);
            await new Promise(resolve => setTimeout(resolve, 2300));
            expect(tabA.last).toMatchObject({ networkOn: false });
            expect(tabB.last).toMatchObject({ networkOn: false });

            /* a Factory reset under the open page: its press is refused, and nothing is let in */
            expect((await post(port, '/api/pairing/reset', {})).status).toBe(200);
            const pressed = await post(port, '/api/network', { lan: true });
            expect(JSON.parse(pressed.body).error).toBe(NO_MAIN_TO_LET_IN);
            expect(daemon.lanAccess).toBe(false);
            expect(await daemon.connect.fromPc()).toEqual({ network: 'left-off', problem: null });
            await tabA.close();
            await tabB.close();
        },
        KEYGEN_TIMEOUT_MS,
    );
});
