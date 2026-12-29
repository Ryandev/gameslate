import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameSlateDaemon } from '../server.js';
import { DEVICE_NAME_REFUSED } from './given-name.js';
import { ONLY_PAIRED, ONLY_PRIMARY } from './pairing.js';

/*
 * PAIRING-137 to 140 over a running daemon with other devices let in: who may name which device,
 * and who is shown the name. A connection to this machine's network address stands in for a phone,
 * as make-main.test.ts does.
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
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-rename-'));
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
        devices: { id: string; main: boolean; name: string; givenName?: string }[];
        pending: { id: string }[];
    };

/** Pairs a device by a code from the PC; its cookie and the id the PC lists it by. */
async function pairDevice(): Promise<{ cookie: string; id: string }> {
    const before = new Set((await listed()).devices.map(d => d.id));
    const made = json(await fromPc('/api/pairing/add', {})) as { link: string };
    const paired = await fromDevice('/api/pairing/pair', {
        code: /#pair=(.+)$/.exec(made.link)?.[1],
    });
    guardOk(paired);
    const id = (await listed()).devices.find(d => !before.has(d.id))?.id;
    if (id === undefined) throw new Error('the device is not listed');
    return { cookie: paired.cookie, id };
}

/** A device's POST whose body is sent in two parts: `started` once the first is on its way and
 * the daemon has had time to read the headers; `finish` sends the rest and answers. */
function holdBody(route: string, cookie: string, text: string) {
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
                    'content-length': Buffer.byteLength(text),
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
            holder.req?.write(text.slice(0, 1), () => setTimeout(resolve, HEADERS_READ_MS));
        };
        setImmediate(begin);
    });
    return {
        started,
        finish: () => {
            holder.req?.end(text.slice(1));
            return answer;
        },
    };
}
const HEADERS_READ_MS = 300;

const ROUTE = '/api/pairing/rename';
const guardOk = (a: Answer) => {
    if (a.status !== 200) throw new Error(`the set-up was refused: ${a.body}`);
};
const nameOf = async (id: string) => (await listed()).devices.find(d => d.id === id)?.givenName;

describe('POST /api/pairing/rename (PAIRING-137)', () => {
    let primary: { cookie: string; id: string };
    let own: { cookie: string; id: string };
    let other: { cookie: string; id: string };
    beforeAll(async () => {
        guardOk(await fromPc('/api/pairing/claim', {}));
        primary = await pairDevice();
        own = await pairDevice();
        other = await pairDevice();
        guardOk(await fromPc('/api/pairing/main', { id: primary.id }));
    });
    beforeEach(async () => {
        for (const d of [primary, own, other]) await fromPc(ROUTE, { id: d.id, name: '' });
    });

    it('PAIRING-137: the PC names any device by its id, and is answered with its list', async () => {
        const done = await fromPc(ROUTE, { id: own.id, name: ' Joshua’s iPhone ' });
        expect(done.status).toBe(200);
        expect(json(done)).toMatchObject({
            asker: 'pc',
            devices: expect.arrayContaining([
                expect.objectContaining({
                    id: own.id,
                    name: 'iPad · Safari',
                    givenName: 'Joshua’s iPhone',
                }),
            ]) as unknown,
        });
        expect(await nameOf(other.id)).toBeUndefined();
    });

    it('PAIRING-137: the PC that names no device is refused: it has no device of its own', async () => {
        expect((await fromPc(ROUTE, { name: 'x' })).status).toBe(400);
    });

    it('PAIRING-137: the primary device names another by its id, and itself with or without one', async () => {
        expect(
            (await fromDevice(ROUTE, { id: own.id, name: 'Kitchen' }, primary.cookie)).status,
        ).toBe(200);
        expect(await nameOf(own.id)).toBe('Kitchen');
        expect(
            (await fromDevice(ROUTE, { id: primary.id, name: 'Mine' }, primary.cookie)).status,
        ).toBe(200);
        expect(await nameOf(primary.id)).toBe('Mine');
        expect((await fromDevice(ROUTE, { name: 'Mine too' }, primary.cookie)).status).toBe(200);
        expect(await nameOf(primary.id)).toBe('Mine too');
    });

    it('PAIRING-137, PAIRING-140: any other device names itself, from its session, and its answer holds its own name alone', async () => {
        await fromPc(ROUTE, { id: other.id, name: 'Secret name' });
        const done = await fromDevice(ROUTE, { name: 'Bedroom iPad' }, own.cookie);
        expect(json(done)).toEqual({
            asker: 'paired',
            name: 'iPad · Safari',
            givenName: 'Bedroom iPad',
            hasMain: true,
        });
        expect(await nameOf(own.id)).toBe('Bedroom iPad');
        expect(await nameOf(other.id)).toBe('Secret name');
        const read = await fromDevice('/api/pairing', undefined, own.cookie);
        expect(read.body).toContain('Bedroom iPad');
        expect(read.body).not.toContain('Secret name');
    });

    it('PAIRING-137: a device that is not the primary and sends an id is refused, its own id too, and nothing changes', async () => {
        for (const id of [other.id, primary.id, own.id, 'ffffffffffffffff']) {
            const refused = await fromDevice(ROUTE, { id, name: 'Mine now' }, own.cookie);
            expect(refused.status).toBe(403);
            expect(json(refused)).toEqual({ error: ONLY_PRIMARY });
        }
        expect((await listed()).devices.map(d => d.givenName)).toEqual([
            undefined,
            undefined,
            undefined,
        ]);
    });

    it('PAIRING-137, PAIRING-140: an unpaired device is refused and is shown no name', async () => {
        await fromPc(ROUTE, { id: own.id, name: 'Secret name' });
        for (const body of [{ name: 'x' }, { id: own.id, name: 'x' }]) {
            const refused = await fromDevice(ROUTE, body);
            expect(refused.status).toBe(403);
            expect(json(refused)).toEqual({ error: ONLY_PAIRED });
        }
        expect((await fromDevice('/api/pairing')).body).not.toContain('Secret name');
        expect(await nameOf(own.id)).toBe('Secret name');
    });

    it('PAIRING-137: an id that is not paired any more is refused in those words', async () => {
        const gone = await fromPc(ROUTE, { id: 'ffffffffffffffff', name: 'x' });
        expect(gone.status).toBe(404);
        expect(json(gone)).toEqual({ error: "That device isn't paired any more." });
    });

    it('PAIRING-137: a device removed while its request is on its way names nothing', async () => {
        const leaving = await pairDevice();
        const held = holdBody(ROUTE, leaving.cookie, JSON.stringify({ name: 'Ghost' }));
        await held.started;
        await fromPc('/api/pairing/remove', { id: leaving.id });
        /* the removal cuts its connection (0), or it is told it is unpaired */
        expect([0, 403]).toContain((await held.finish()).status);
        expect((await fromPc('/api/pairing')).body).not.toContain('Ghost');
    });

    it('PAIRING-138: a name that breaks the rule is told the rule, a very long one too, and changes nothing', async () => {
        await fromPc(ROUTE, { id: own.id, name: 'Kept' });
        for (const name of ['iPad\u001b[2K', 'a\nb', 'x'.repeat(41), 'x'.repeat(1500)]) {
            const refused = await fromDevice(ROUTE, { name }, own.cookie);
            expect(refused.status).toBe(400);
            expect(json(refused)).toEqual({ error: DEVICE_NAME_REFUSED });
        }
        expect(await nameOf(own.id)).toBe('Kept');
    });

    it('PAIRING-138: an empty name goes back to the guess', async () => {
        await fromPc(ROUTE, { id: own.id, name: 'Kept' });
        const done = await fromDevice(ROUTE, { name: '  ' }, own.cookie);
        expect(json(done)).toEqual({ asker: 'paired', name: 'iPad · Safari', hasMain: true });
    });

    it('PAIRING-140: the PC’s log is told no name, kept, refused or unwritable', async () => {
        const said: string[] = [];
        const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(how =>
            vi.spyOn(console, how).mockImplementation((...args) => void said.push(args.join(' '))),
        );
        const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(chunk => {
            said.push(String(chunk));
            return true;
        });
        const write = vi.spyOn(fs, 'writeFileSync');
        try {
            await fromDevice(ROUTE, { name: 'Log canary' }, own.cookie);
            await fromDevice(ROUTE, { name: 'Log canary\n' }, own.cookie);
            write.mockImplementationOnce(() => {
                throw new Error('disk full');
            });
            expect((await fromDevice(ROUTE, { name: 'Log canary 2' }, own.cookie)).status).toBe(
                500,
            );
        } finally {
            for (const s of [...spies, stderr, write]) s.mockRestore();
        }
        expect(said.join('\n')).toContain('disk full');
        expect(said.join('\n')).not.toContain('Log canary');
        /* what a problem report is made from */
        for (const route of ['/api/problems', '/api/problems/messages'])
            expect((await fromPc(route)).body).not.toContain('Log canary');
        expect(await nameOf(own.id)).toBe('Log canary');
    });
});
