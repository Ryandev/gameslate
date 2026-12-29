import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GameSlateDaemon } from '../server.js';

/*
 * `touch`, the one boolean a device adds to the claim and to the code it spends (PAIRING-120 to
 * 124), against a running daemon. A connection to this machine's own network address comes from
 * that address, not loopback: the test's stand-in for a phone. The claim can't be undone, so it
 * is the last test.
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
const MAC =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15';
const ANDROID =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

let daemon: GameSlateDaemon;
let tmp: string;
let port: number;
let authorityPem: string;

beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-touch-'));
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
    headers: http.IncomingHttpHeaders;
    body: string;
}

function send(
    pathname: string,
    body: object | undefined,
    over: { userAgent?: string; cookie?: string; pc?: boolean },
): Promise<Answer> {
    const collect = (resolve: (a: Answer) => void) => (res: http.IncomingMessage) => {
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
    const method = body === undefined ? 'GET' : 'POST';
    return new Promise((resolve, reject) => {
        const req =
            over.pc === true
                ? http.request(
                      {
                          host: '127.0.0.1',
                          port,
                          method,
                          path: pathname,
                          agent: false,
                          headers: {
                              host: `localhost:${port}`,
                              'content-type': 'application/json',
                          },
                      },
                      collect(resolve),
                  )
                : https.request(
                      {
                          host: LAN,
                          servername: HTTPS_NAME,
                          port,
                          ca: authorityPem,
                          method,
                          path: pathname,
                          agent: false,
                          headers: {
                              host: `${HTTPS_NAME}:${port}`,
                              'content-type': 'application/json',
                              'user-agent': over.userAgent ?? MAC,
                              ...(over.cookie === undefined ? {} : { cookie: over.cookie }),
                          },
                      },
                      collect(resolve),
                  );
        req.on('error', reject).end(body === undefined ? undefined : JSON.stringify(body));
    });
}

const json = (a: Answer): unknown => JSON.parse(a.body);

async function newCode(): Promise<string> {
    const made = await send('/api/pairing/add', {}, { pc: true });
    const link = (json(made) as { link: string }).link;
    const code = /#pair=(.+)$/.exec(link)?.[1];
    if (code === undefined) throw new Error(`no code in ${link}`);
    return code;
}

/** The name the PC gave the device it just paired, from its own answer. */
const nameIn = (answer: Answer): string => (json(answer) as { name: string }).name;

const deviceNames = async (): Promise<string[]> => {
    const view = json(await send('/api/pairing', undefined, { pc: true })) as {
        devices: { name: string }[];
    };
    return view.devices.map(d => d.name);
};

async function pairWith(
    extra: object,
    userAgent = MAC,
): Promise<{ answer: Answer; code: string; cookie: string }> {
    const code = await newCode();
    const answer = await send('/api/pairing/pair', { code, ...extra }, { userAgent });
    return { answer, code, cookie: (answer.headers['set-cookie']?.[0] ?? '').split(';')[0] ?? '' };
}

describe('touch in the pair body', () => {
    it('PAIRING-121: a Mac that says touch is named iPad; no touch, or false, stays Mac', async () => {
        const names = [];
        for (const extra of [{ touch: true }, { touch: false }, {}])
            names.push(nameIn((await pairWith(extra)).answer));
        expect(names).toEqual(['iPad · Safari', 'Mac · Safari', 'Mac · Safari']);
        expect(await deviceNames()).toContain('iPad · Safari');
    });

    it('PAIRING-121: touch on a system that is not a Mac changes nothing', async () => {
        const { answer } = await pairWith({ touch: true }, ANDROID);
        expect(nameIn(answer)).toBe('Android · Chrome');
    });

    it.each([
        ['"yes"', 'yes'],
        ['1', 1],
        ['null', null],
        ['an object', {}],
    ])(
        'PAIRING-120: a touch of %s is refused as a malformed body is, and the code is not spent',
        async (_label, touch) => {
            const { answer, code } = await pairWith({ touch });
            expect(answer.status).toBe(400);
            expect(json(answer)).toEqual({ error: 'invalid body' });
            const good = await send('/api/pairing/pair', { code, touch: true }, {});
            expect(good.status).toBe(200);
        },
    );

    it('PAIRING-120: any other extra key is refused', async () => {
        const { answer, code } = await pairWith({ touch: true, name: 'Ryan’s iPad' });
        expect(answer.status).toBe(400);
        const good = await send('/api/pairing/pair', { code }, {});
        expect(good.status).toBe(200);
        expect(await deviceNames()).not.toContain('Ryan’s iPad');
    });

    it('PAIRING-122: touch decides no level: a device that said it and one that did not are told the same', async () => {
        const touched = await pairWith({ touch: true });
        const plain = await pairWith({});
        for (const { cookie } of [touched, plain]) {
            const view = await send('/api/pairing', undefined, { cookie });
            expect(json(view)).toMatchObject({ asker: 'paired' });
            const managing = await send('/api/pairing/add', {}, { cookie });
            expect(managing.status).toBe(403);
        }
        expect(touched.answer.status).toBe(plain.answer.status);
    });

    it('PAIRING-123: a hostile User-Agent with touch reads a fixed label only', async () => {
        const hostile = '<img src=x onerror=alert(1)> Macintosh';
        const { answer } = await pairWith({ touch: true }, hostile);
        expect(nameIn(answer)).toBe('iPad');
        expect(answer.body).not.toContain('onerror');
    });
});

describe('touch in the claim body', () => {
    it.each([
        ['"yes"', 'yes'],
        ['1', 1],
        ['null', null],
    ])(
        'PAIRING-120: a claim with a touch of %s is refused and claims nothing',
        async (_label, touch) => {
            const claim = await send('/api/pairing/claim', { touch }, {});
            expect(claim.status).toBe(400);
        },
    );

    it('PAIRING-120: a claim with another key is refused', async () => {
        const claim = await send('/api/pairing/claim', { touch: true, name: 'x' }, {});
        expect(claim.status).toBe(400);
    });

    it('PAIRING-121: the claim of a Mac that says touch names the primary device iPad', async () => {
        const claim = await send('/api/pairing/claim', { touch: true }, {});
        expect(claim.status).toBe(200);
        expect(json(claim)).toMatchObject({ asker: 'primary', name: 'iPad · Safari' });
    });
});
