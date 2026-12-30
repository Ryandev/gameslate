import fs from 'node:fs';
import { noGuides } from '../testing/guides.js';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
    PageProblemBodySchema,
    ProblemMessagesResponseSchema,
    ProblemRecordSchema,
    ProblemsResponseSchema,
} from '@gameslate/sdk';
import { CROSS_ORIGIN } from '../network/access.js';
import { ONLY_PC } from '../pairing/pairing.js';
import { handleHttp, type HttpContext } from '../http/http-routes.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import { ProblemLog } from './problem-log.js';
import { pageRecord, PROBLEM_LOG_UNREADABLE, ProblemRoutes } from './problem-routes.js';
import { UpdateRoutes } from '../updates/update-routes.js';
import { noPairing } from '../testing/pairing.js';

/* The problem routes through the whole request handler (REPORTS-20), and the page's record. */

let tmp = '';
let server: http.Server | null = null;
let port = 0;
let log: ProblemLog;

/* the web build: one script of three lines and its map, as vite writes them */
function writeWebBuild(dir: string): void {
    const assets = path.join(dir, 'web', 'assets');
    fs.mkdirSync(assets, { recursive: true });
    fs.writeFileSync(path.join(assets, 'index-AbC123.js'), 'a();\nb();\nc();\n');
    fs.writeFileSync(
        path.join(assets, 'index-AbC123.js.map'),
        JSON.stringify({
            version: 3,
            sources: ['../../src/App.tsx'],
            names: [],
            mappings: 'AAAA;AACA;AACA',
        }),
    );
}

function request(
    target: string,
    opts: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: '127.0.0.1',
                port,
                agent: false,
                method: opts.method ?? 'GET',
                path: target,
                headers: { host: `127.0.0.1:${port}`, ...opts.headers },
            },
            res => {
                let body = '';
                res.on('data', (c: Buffer) => (body += c.toString('utf8')));
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
            },
        );
        req.on('error', reject);
        req.end(opts.body);
    });
}

const post = (target: string, body: unknown, headers: Record<string, string> = {}) =>
    request(target, {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: { 'content-type': 'application/json', ...headers },
    });

beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-problem-routes-'));
    writeWebBuild(tmp);
    log = new ProblemLog({
        file: path.join(tmp, 'problems.json'),
        coreVersion: '2.3.0',
        log: () => {},
    });
    const webDistDir = path.join(tmp, 'web');
    const ctx: HttpContext = {
        policy: { hostname: 'testhost', mdnsFqdn: 'gameslate-testhost.local', extraHosts: [] },
        webDistDir,
        localAssetsDir: undefined,
        packs: new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        registry: new Map(),
        pluginControl: null,
        problems: new ProblemRoutes({ log, coreVersion: '2.3.0', webDistDir, os: 'win32 x64' }),
        updates: new UpdateRoutes(null),
        uninstall: { routes: () => [] },
        activeGameId: null,
        seq: 0,
        disc: () => null,
        network: { routes: () => [] },
        https: { httpsName: null, authority: null, hostname: 'pc' },
        pairing: noPairing(tmp),
        guides: noGuides,
    };
    server = http.createServer((req, res) => handleHttp(ctx, req, res));
    await new Promise<void>(r => server?.listen(0, '127.0.0.1', r));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;
});

afterAll(async () => {
    await new Promise<void>(r => (server ? server.close(() => r()) : r()));
});

const ROUTES: Array<[string, string, unknown]> = [
    ['GET', '/api/problems', undefined],
    ['GET', '/api/problems/messages', undefined],
    ['POST', '/api/problems/page', { kind: 'uncaught-error' }],
    ['POST', '/api/problems/reported', { ids: [1] }],
];

describe('the problem routes', () => {
    it.each(ROUTES)(
        "REPORTS-20: %s %s refuses another site's page",
        async (method, target, body) => {
            const reply = await request(target, {
                method,
                headers: { origin: 'https://evil.example', 'content-type': 'text/plain' },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });
            expect(reply.status).toBe(403);
            expect(reply.body).toContain(CROSS_ORIGIN);
        },
    );

    it.each(ROUTES)(
        'REPORTS-20: %s %s refuses a Host that is not this machine',
        async (method, target) => {
            const reply = await request(target, { method, headers: { host: 'evil.example' } });
            expect(reply.status).toBe(403);
        },
    );

    it('REPORTS-20: takes only bounded bodies of enums, patterns and integers', async () => {
        const refused = [
            { kind: 'uncaught-error', message: 'Steam ticket' },
            { kind: 'boom' },
            { kind: 'uncaught-error', script: '../../secret.js', at: { line: 1, column: 1 } },
            { kind: 'uncaught-error', script: 'index-AbC123.js', at: { line: -1, column: 1 } },
        ];
        for (const body of refused)
            expect((await post('/api/problems/page', body)).status).toBe(400);
        expect((await post('/api/problems/page', 'not json')).status).toBe(400);
        expect((await post('/api/problems/page', ' '.repeat(2001))).status).toBe(413);
        expect((await post('/api/problems/reported', { ids: ['x'] })).status).toBe(400);
        expect(log.views()).toEqual([]);
    });

    it("REPORTS-05: no route's answer holds an issue link, and the daemon's code builds none", async () => {
        await post('/api/problems/page', { kind: 'unhandled-rejection' });
        const reply = await request('/api/problems');
        expect(reply.status).toBe(200);
        expect(ProblemsResponseSchema.parse(JSON.parse(reply.body)).problems).toHaveLength(1);
        expect(reply.body).not.toMatch(/github|issues|https?:/i);
        /* all of src/, not only problems/: the daemon's code is every folder beside this one */
        const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
        const code = fs
            .readdirSync(src, { recursive: true, encoding: 'utf8' })
            .filter(f => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))
            .map(f => fs.readFileSync(path.join(src, f), 'utf8'))
            .join('\n');
        expect(code).not.toMatch(/issues\/new/);
    });
});

describe("a problem log that can't be read", () => {
    it.each(ROUTES)(
        "REPORTS-15: %s %s answers that it can't, not an empty list",
        (method, target, body) => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-problem-unreadable-'));
            const file = path.join(dir, 'problems.json');
            fs.writeFileSync(file, 'not json');
            const routes = new ProblemRoutes({
                log: new ProblemLog({ file, coreVersion: '2.3.0', log: () => {} }),
                coreVersion: '2.3.0',
                webDistDir: dir,
                os: 'linux x64',
            });
            const route = routes.routes().find(r => r.method === method && r.path === target);
            let status = 0;
            let sent = '';
            const res = {
                writeHead: (s: number) => {
                    status = s;
                    return res;
                },
                end: (text: string) => {
                    sent = text;
                },
            };
            route?.handle(
                Object.assign(Readable.from([JSON.stringify(body ?? {})]), {
                    method,
                    url: target,
                    headers: { host: '127.0.0.1' },
                }) as unknown as http.IncomingMessage,
                res as unknown as http.ServerResponse,
                '',
            );
            expect(status).toBe(503);
            expect(sent).toContain(PROBLEM_LOG_UNREADABLE);
        },
    );
});

describe("the page's record", () => {
    const web = () => path.join(tmp, 'web');

    it('REPORTS-56: a Map not drawn keeps the reason, and nothing else is taken with it', () => {
        const body = { kind: 'map-not-drawn', reason: 'gl-error' } as const;
        const record = { source: 'page', ...body };
        expect(pageRecord(PageProblemBodySchema.parse(body), web())).toEqual(record);
        expect(ProblemRecordSchema.parse(record)).toEqual(record);
        for (const more of [{ reason: 'Steam ticket' }, { message: 'x' }, { script: 'a.js' }])
            expect(PageProblemBodySchema.safeParse({ ...body, ...more }).success).toBe(false);
        expect(PageProblemBodySchema.safeParse({ kind: 'map-not-drawn' }).success).toBe(false);
        expect(
            PageProblemBodySchema.safeParse({ kind: 'uncaught-error', reason: 'gl-error' }).success,
        ).toBe(false);
    });

    it('REPORTS-18: keeps only the source file and line the current build maps a position to', () => {
        expect(
            pageRecord(
                { kind: 'uncaught-error', script: 'index-AbC123.js', at: { line: 2, column: 3 } },
                web(),
            ),
        ).toEqual({
            source: 'page',
            kind: 'uncaught-error',
            at: { file: 'packages/web/src/App.tsx', line: 2 },
        });
    });

    it('REPORTS-18, REPORTS-22: a script of this build whose map is missing keeps the record, and says so', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-problem-nomap-'));
        fs.mkdirSync(path.join(dir, 'assets'));
        fs.writeFileSync(path.join(dir, 'assets', 'index-NoMap1.js'), 'a();\n');
        const said: string[] = [];
        expect(
            pageRecord(
                { kind: 'uncaught-error', script: 'index-NoMap1.js', at: { line: 1, column: 1 } },
                dir,
                line => said.push(line),
            ),
        ).toEqual({ source: 'page', kind: 'uncaught-error' });
        expect(said).toEqual([expect.stringContaining('index-NoMap1.js.map')]);
    });

    it('REPORTS-18: a script not in the current build, or a position that maps nowhere, keeps no position', () => {
        for (const body of [
            { script: 'index-Old999.js', at: { line: 2, column: 1 } },
            { script: 'index-AbC123.js', at: { line: 9, column: 1 } },
        ]) {
            expect(pageRecord({ kind: 'uncaught-error', ...body }, web())).toEqual({
                source: 'page',
                kind: 'uncaught-error',
            });
        }
    });
});

describe("a plugin's own words (REPORTS-26)", () => {
    const CANARY = 'CANARY-4f1d-SteamTicket';

    it("REPORTS-26: the PC's own page gets them by the problem's id; the list and the log's file never hold them", async () => {
        log.add(
            {
                source: 'plugin',
                plugin: { id: 'demo', version: '1.0.0', sdkApi: 5 },
                problem: { kind: 'threw', gameId: 'game', line: 7 },
            },
            `${CANARY}: cannot read 'flags'\n    at decode (/home/user/x.js:1)`,
        );
        const list = await request('/api/problems');
        const { problems } = ProblemsResponseSchema.parse(JSON.parse(list.body));
        const id = problems.find(p => p.record.source === 'plugin')?.id;
        expect(id).toBeDefined();
        expect(list.body).not.toContain('CANARY');
        expect(fs.readFileSync(path.join(tmp, 'problems.json'), 'utf8')).not.toContain('CANARY');

        /* a loopback socket naming a loopback host: the PC itself */
        const pc = await request('/api/problems/messages');
        expect(pc.status).toBe(200);
        expect(ProblemMessagesResponseSchema.parse(JSON.parse(pc.body))).toEqual({
            messages: [
                { id, text: `${CANARY}: cannot read 'flags' at decode (/home/user/x.js:1)` },
            ],
        });
    });

    it.each([
        ["a device on the network (its Host is the PC's name)", 'testhost', {}],
        [
            'a proxy on the PC forwarding a device',
            '127.0.0.1',
            { 'x-forwarded-for': '192.168.1.20' },
        ],
    ])('REPORTS-26: %s is refused them', async (_who, host, headers) => {
        const reply = await request('/api/problems/messages', {
            headers: { ...headers, host: `${host}:${port}` },
        });
        expect(reply).toEqual({ status: 403, body: JSON.stringify({ error: ONLY_PC }) });
    });
});
