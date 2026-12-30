import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { GameSlateDaemon } from '../server.js';
import { ONLY_PC } from './pairing.js';

/*
 * PAIRING-79 over a running daemon with other devices let in: Make primary is the PC's alone, and
 * moves the primary device in one write. A connection to this machine's network address stands in
 * for a phone, as pairing.test.ts does.
 */

const START_TIMEOUT_MS = 60_000;
const HTTPS_NAME = 'gamingpc.local';
const IPAD =
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';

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
let authorityPem: string;

beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-make-main-'));
    fs.writeFileSync(path.join(tmp, 'index.html'), '<!doctype html><p>the app</p>');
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

interface Answer {
    status: number;
    body: string;
    cookie: string;
}
const json = (a: Answer): unknown => JSON.parse(a.body);

function send(
    request: typeof http.request | typeof https.request,
    options: https.RequestOptions,
    body: object | undefined,
): Promise<Answer> {
    return new Promise((resolve, reject) => {
        request({ ...options, agent: false }, res => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () =>
                resolve({
                    status: res.statusCode ?? 0,
                    body: Buffer.concat(chunks).toString(),
                    cookie: res.headers['set-cookie']?.[0]?.split(';')[0] ?? '',
                }),
            );
        })
            .on('error', reject)
            .end(body === undefined ? undefined : JSON.stringify(body));
    });
}

/** The PC's own page: plain http on loopback with a loopback Host. */
const fromPc = (route: string, body?: object) =>
    send(
        http.request,
        {
            host: '127.0.0.1',
            port,
            path: route,
            method: body === undefined ? 'GET' : 'POST',
            headers: { host: `localhost:${port}`, 'content-type': 'application/json' },
        },
        body,
    );

/** A device on the network over https; `cookie` is its device cookie. */
const fromDevice = (route: string, body?: object, cookie?: string) =>
    send(
        https.request,
        {
            host: LAN,
            servername: HTTPS_NAME,
            port,
            ca: authorityPem,
            path: route,
            method: body === undefined ? 'GET' : 'POST',
            headers: {
                host: `${HTTPS_NAME}:${port}`,
                'content-type': 'application/json',
                'user-agent': IPAD,
                ...(cookie === undefined ? {} : { cookie }),
            },
        },
        body,
    );

/** The devices the PC lists, newest seen first. */
const listed = async () =>
    json(await fromPc('/api/pairing')) as {
        devices: { id: string; main: boolean }[];
        pending: { id: string }[];
    };

/** Pairs a device by a code from the PC; its cookie and the id the PC lists it by. */
async function pairDevice(): Promise<{ cookie: string; id: string }> {
    const before = new Set((await listed()).devices.map(d => d.id));
    const made = json(await fromPc('/api/pairing/add', {})) as { link: string };
    const paired = await fromDevice('/api/pairing/pair', {
        code: /#pair=(.+)$/.exec(made.link)?.[1],
    });
    expect(paired.status).toBe(200);
    const id = (await listed()).devices.find(d => !before.has(d.id))?.id;
    if (id === undefined) throw new Error('the device is not listed');
    return { cookie: paired.cookie, id };
}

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

/** A device's POST whose body is sent in two parts: `started` once the first is on its way and
 * the daemon has had time to read the headers; `finish` sends the rest and answers. */
function holdBody(route: string, cookie: string) {
    const holder: { req?: http.ClientRequest } = {};
    const answer = new Promise<Answer>(resolve => {
        const req = https.request(
            {
                host: LAN,
                servername: HTTPS_NAME,
                port,
                ca: authorityPem,
                path: route,
                method: 'POST',
                agent: false,
                headers: {
                    host: `${HTTPS_NAME}:${port}`,
                    'content-type': 'application/json',
                    'content-length': 2,
                    'user-agent': IPAD,
                    cookie,
                },
            },
            res => {
                const chunks: Buffer[] = [];
                res.on('data', (c: Buffer) => chunks.push(c));
                res.on('end', () =>
                    resolve({
                        status: res.statusCode ?? 0,
                        body: Buffer.concat(chunks).toString(),
                        cookie: '',
                    }),
                );
            },
        );
        /* the daemon cuts a demoted device's connections: no answer, status 0 */
        req.on('error', () => resolve({ status: 0, body: '', cookie: '' }));
        holder.req = req;
    });
    const started = new Promise<void>(resolve => {
        const begin = () => {
            holder.req?.write('{', () => setTimeout(resolve, HEADERS_READ_MS));
        };
        setImmediate(begin);
    });
    return {
        started,
        finish: () => {
            holder.req?.end('}');
            return answer;
        },
    };
}
const HEADERS_READ_MS = 300;

const closes = (ws: WebSocket) => new Promise<void>(resolve => ws.once('close', () => resolve()));
const makeMain = (id: string, as: 'pc' | 'device' = 'pc', cookie?: string) =>
    as === 'pc'
        ? fromPc('/api/pairing/main', { id })
        : fromDevice('/api/pairing/main', { id }, cookie);

describe('POST /api/pairing/main (PAIRING-79)', () => {
    it('PAIRING-79: only the PC may use it: an unpaired device, a paired device and the primary device are each refused', async () => {
        const first = await fromDevice('/api/pairing/claim', {});
        expect(first.status).toBe(200);
        const other = await pairDevice();
        const main = (await listed()).devices.find(d => d.main);
        expect(main).toBeDefined();
        for (const [who, cookie] of [
            ['unpaired', undefined],
            ['paired', other.cookie],
            ['main', first.cookie],
        ] as const) {
            const refused = await makeMain(other.id, 'device', cookie);
            expect(refused.status, who).toBe(403);
            expect(json(refused), who).toEqual({ error: ONLY_PC });
        }
        expect((await listed()).devices.find(d => d.main)?.id).toBe(main?.id);
        await fromPc('/api/pairing/reset', {});
    });

    it("PAIRING-79: the PC makes a device the primary one: the record moves in one answer, codes are cancelled, both devices' connections close and the old main stays paired", async () => {
        const first = await fromDevice('/api/pairing/claim', {});
        const oldId = (await listed()).devices.find(d => d.main)?.id ?? '';
        const next = await pairDevice();
        await fromPc('/api/pairing/add', {});
        expect((await listed()).pending).toHaveLength(1);
        const oldWs = await openLive(first.cookie);
        const newWs = await openLive(next.cookie);
        const closed = Promise.all([closes(oldWs), closes(newWs)]);
        const done = await makeMain(next.id);
        expect(done.status).toBe(200);
        /* PAIRING-111: the answer names who the primary device was, by id and name only */
        const answer = json(done) as { view: { asker: string }; before: unknown };
        expect(answer.view.asker).toBe('pc');
        expect(Object.keys(answer).sort()).toEqual(['before', 'view']);
        expect(answer.before).toEqual({ id: oldId, name: 'iPad · Safari' });
        await closed;
        const after = await listed();
        expect(after.devices.map(d => [d.id, d.main]).sort()).toEqual(
            [
                [oldId, false],
                [next.id, true],
            ].sort(),
        );
        expect(after.pending).toEqual([]);
        expect(json(await fromDevice('/api/pairing', undefined, first.cookie))).toMatchObject({
            asker: 'paired',
        });
        expect((await fromDevice('/api/pairing/add', {}, first.cookie)).status).toBe(403);
        expect((await fromDevice('/api/pairing/add', {}, next.cookie)).status).toBe(200);
        await fromPc('/api/pairing/reset', {});
    });

    it('PAIRING-79: an id that is no longer paired is refused, and nothing changes', async () => {
        const first = await fromDevice('/api/pairing/claim', {});
        const gone = await pairDevice();
        await fromPc('/api/pairing/remove', { id: gone.id });
        const refused = await makeMain(gone.id);
        expect(refused.status).toBe(404);
        expect(json(refused)).toEqual({ error: "That device isn't paired any more." });
        expect(first.status).toBe(200);
        expect((await listed()).devices.filter(d => d.main)).toHaveLength(1);
        await fromPc('/api/pairing/reset', {});
    });

    it('PAIRING-79: with no primary device yet, the chosen device takes the claim', async () => {
        const first = await fromDevice('/api/pairing/claim', {});
        const second = await pairDevice();
        await fromPc('/api/pairing/reset', {});
        const again = await pairDevice();
        expect(first.status).toBe(200);
        expect(second.id).not.toBe(again.id);
        expect((await listed()).devices.some(d => d.main)).toBe(false);
        expect((await makeMain(again.id)).status).toBe(200);
        expect((await listed()).devices.find(d => d.main)?.id).toBe(again.id);
        await fromPc('/api/pairing/reset', {});
    });

    it('PAIRING-79: the device that already is the primary device is answered 409 in the PC’s words, and nothing changes', async () => {
        const first = await fromDevice('/api/pairing/claim', {});
        const mainId = (await listed()).devices.find(d => d.main)?.id ?? '';
        await pairDevice();
        await fromPc('/api/pairing/add', {});
        const refused = await makeMain(mainId);
        expect(first.status).toBe(200);
        expect(refused.status).toBe(409);
        expect(json(refused)).toEqual({ error: 'That device is already the primary device.' });
        const after = await listed();
        expect(after.devices.find(d => d.main)?.id).toBe(mainId);
        expect(after.pending).toHaveLength(1);
        await fromPc('/api/pairing/reset', {});
    });

    it('PAIRING-79: a write that fails answers 500 in a fixed sentence and changes nothing', async () => {
        await fromDevice('/api/pairing/claim', {});
        const mainId = (await listed()).devices.find(d => d.main)?.id ?? '';
        const next = await pairDevice();
        fs.chmodSync(tmp, 0o500);
        let refused: Answer;
        try {
            refused = await makeMain(next.id);
        } finally {
            fs.chmodSync(tmp, 0o700);
        }
        expect(refused.status).toBe(500);
        expect(json(refused)).toEqual({ error: "GameSlate couldn't save its paired devices." });
        expect((await listed()).devices.find(d => d.main)?.id).toBe(mainId);
        await fromPc('/api/pairing/reset', {});
    });

    it('PAIRING-113: a request the old primary device began before the move, its body still coming, makes no code when it arrives', async () => {
        const first = await fromDevice('/api/pairing/claim', {});
        const next = await pairDevice();
        const held = holdBody('/api/pairing/add', first.cookie);
        await held.started;
        expect((await makeMain(next.id)).status).toBe(200);
        const late = await held.finish();
        expect([0, 403]).toContain(late.status);
        expect((await listed()).pending).toEqual([]);
        await fromPc('/api/pairing/reset', {});
    });

    it('PAIRING-79: its refusal to a device is the PC-only sentence', async () => {
        const refused = await fromDevice('/api/pairing/main', { id: '0123456789abcdef' });
        expect(json(refused)).toEqual({ error: ONLY_PC });
    });
});
