import { osFor, type Os } from '@gameslate/sources';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Sources from '@gameslate/sources';
import { UninstallPostResponseSchema, UninstallResponseSchema } from '@gameslate/sdk';
import {
    APP_ID,
    daemonUninstall,
    findInstall,
    failureOf,
    folderBytes,
    readUninstallRecords,
    startDetached,
    uninstallArgs,
    UninstallRoutes,
    UNINSTALL_WINDOW_MS,
    type UninstallDeps,
    type UninstallRecord,
} from './uninstall.js';
import { findRoute } from '../http/routes.js';

/* the OS the daemon's own wiring asks (`daemonUninstall`): pinned by the test that checks it,
 * the real one elsewhere */
const pinned = vi.hoisted(() => ({ platform: null as 'win32' | 'linux' | null }));
vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return {
        ...actual,
        currentOs: (): Os =>
            pinned.platform === null ? actual.currentOs() : actual.osFor(pinned.platform),
    };
});

/* Settings → Uninstall GameSlate (docs/specs/uninstall.md). The routes run on a real server on
 * 127.0.0.1: a request from the PC is one with a loopback socket and Host; another device is
 * stood in for by a non-loopback Host or a proxy header, which `isThisComputer` refuses alike. */

const FOLDER = 'C:\\Users\\user\\AppData\\Local\\Programs\\GameSlate';
const EXE = `${FOLDER}\\app\\GameSlate.exe`;

/* the start of an Inno record: its ID, then the AppId it uninstalls, padded (latin1, as Inno
 * writes it; utf16le is taken too) */
const head = (appId: string, encoding: BufferEncoding = 'latin1') =>
    Buffer.concat([
        Buffer.from('Inno Setup Uninstall Log (b) 64-bit'.padEnd(64, '\0'), 'latin1'),
        Buffer.from(appId.padEnd(128, '\0'), encoding),
    ]);
const OURS = { exe: `${FOLDER}\\unins000.exe`, head: head(APP_ID) };
const records =
    (...rs: UninstallRecord[]) =>
    () =>
        rs;

describe('findInstall', () => {
    it('UNINSTALL-03: the installer’s GameSlate is the one whose folder holds Inno’s record naming GameSlate, with the uninstaller beside it', () => {
        expect(findInstall(osFor('win32').desktop, EXE, records(OURS))).toEqual({
            install: { kind: 'installer', folder: FOLDER },
            uninstaller: `${FOLDER}\\unins000.exe`,
        });
        /* Advanced install into another app's folder: its unins000 is that app's, GameSlate's
         * is unins001, in either encoding */
        const other = { exe: `${FOLDER}\\unins000.exe`, head: head('{SOME-OTHER-APP}') };
        for (const encoding of ['latin1', 'utf16le'] as const)
            expect(
                findInstall(
                    osFor('win32').desktop,
                    EXE,
                    records(other, {
                        exe: `${FOLDER}\\unins001.exe`,
                        head: head(APP_ID, encoding),
                    }),
                ).uninstaller,
            ).toBe(`${FOLDER}\\unins001.exe`);
    });

    it('UNINSTALL-09: no record naming GameSlate is an unpacked folder; two are an error, said as one', () => {
        const unpacked = { install: { kind: 'unpacked', folder: FOLDER }, uninstaller: null };
        expect(findInstall(osFor('win32').desktop, EXE, records())).toEqual(unpacked);
        expect(
            findInstall(
                osFor('win32').desktop,
                EXE,
                records({ exe: OURS.exe, head: head('{SOME-OTHER-APP}') }),
            ),
        ).toEqual(unpacked);
        expect(() =>
            findInstall(
                osFor('win32').desktop,
                EXE,
                records(OURS, { ...OURS, exe: `${FOLDER}\\unins001.exe` }),
            ),
        ).toThrow(/2 uninstall records for GameSlate/);
    });

    it('UNINSTALL-09: not a bundle in app\\, or not Windows, is not offered, and no folder is read', () => {
        const unsupported = { install: { kind: 'unsupported' }, uninstaller: null };
        const never = () => {
            throw new Error('read a folder');
        };
        expect(
            findInstall(osFor('win32').desktop, 'C:\\Program Files\\nodejs\\node.exe', never),
        ).toEqual(unsupported);
        expect(findInstall(osFor('win32').desktop, `${FOLDER}\\GameSlate.exe`, never)).toEqual(
            unsupported,
        );
        expect(findInstall(osFor('linux').desktop, '/usr/bin/node', never)).toEqual(unsupported);
        /* a Windows bundle's path where the OS has no uninstaller: only the gate refuses it */
        expect(findInstall(osFor('linux').desktop, EXE, never)).toEqual(unsupported);
    });

    it('UNINSTALL-03: reads each record’s start, only beside a plain unins<NNN>.exe, never through a link', () => {
        const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-uninstall-records-'));
        try {
            const big = Buffer.concat([head(APP_ID), Buffer.alloc(4096, 1)]);
            fs.writeFileSync(path.join(work, 'unins000.dat'), big);
            fs.writeFileSync(path.join(work, 'unins000.exe'), 'exe');
            /* a record with no uninstaller, one beside a link, and names that aren't records */
            fs.writeFileSync(path.join(work, 'unins001.dat'), head(APP_ID));
            fs.writeFileSync(path.join(work, 'unins002.dat'), head(APP_ID));
            fs.symlinkSync(path.join(work, 'unins000.exe'), path.join(work, 'unins002.exe'));
            fs.symlinkSync(path.join(work, 'unins000.dat'), path.join(work, 'unins003.dat'));
            fs.writeFileSync(path.join(work, 'unins003.exe'), 'exe');
            fs.writeFileSync(path.join(work, 'unins0000.dat'), head(APP_ID));
            fs.writeFileSync(path.join(work, 'uninstall.dat'), head(APP_ID));
            const found = readUninstallRecords(work);
            expect(found.map(r => r.exe)).toEqual([path.join(work, 'unins000.exe')]);
            expect(found[0]?.head.length).toBe(512);
            expect(found[0]?.head.equals(big.subarray(0, 512))).toBe(true);
            /* a folder that can't be read is no answer, never "unpacked" */
            expect(() => readUninstallRecords(path.join(work, 'missing'))).toThrow(/ENOENT/);
        } finally {
            fs.rmSync(work, { recursive: true, force: true });
        }
    });
});

describe('the uninstaller’s start', () => {
    it('UNINSTALL-05: silent, with /REMOVEDATA only when the data goes', () => {
        expect(uninstallArgs(true)).toEqual(['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']);
        expect(uninstallArgs(false)).toEqual([
            '/VERYSILENT',
            '/SUPPRESSMSGBOXES',
            '/NORESTART',
            '/REMOVEDATA',
        ]);
    });

    it('UNINSTALL-05: a start that fails is a closed reason, never the runtime’s text', async () => {
        const missing = path.join(os.tmpdir(), 'gs-uninstall-no-such-file', 'unins000.exe');
        const e: unknown = await startDetached(missing, []).then(
            () => null,
            (err: unknown) => err,
        );
        expect(failureOf(e)).toBe('not-found');
        expect(failureOf(Object.assign(new Error('x'), { code: 'EACCES' }))).toBe('refused');
        expect(failureOf(Object.assign(new Error('x'), { code: 'EPERM' }))).toBe('refused');
        expect(failureOf(new Error('anything else'))).toBe('failed');
    });

    it('UNINSTALL-05: the child is detached, holds none of GameSlate’s output, and runs in the temporary folder', async () => {
        const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-uninstall-start-'));
        try {
            const out = path.join(work, 'where.txt');
            /* written whole, then renamed, so the file is never read half-written; on Linux the
             * child also says whether it leads its own process group (what `detached` gives) */
            const report = [
                "const fs = require('node:fs');",
                "const group = process.platform === 'linux' ? fs.readFileSync('/proc/self/stat', 'utf8').split(') ')[1].split(' ')[2] : '';",
                `fs.writeFileSync(${JSON.stringify(out)} + '.part', [process.cwd(), fs.fstatSync(1).rdev, process.pid, group].join('\\n'));`,
                `fs.renameSync(${JSON.stringify(out)} + '.part', ${JSON.stringify(out)});`,
            ].join(' ');
            await startDetached(process.execPath, ['-e', report]);
            const deadline = performance.now() + 30_000;
            while (!fs.existsSync(out) && performance.now() < deadline)
                await new Promise(r => setTimeout(r, 100));
            const [cwd, stdoutDevice, pid, group] = fs.readFileSync(out, 'utf8').split('\n');
            expect(fs.realpathSync(cwd ?? '')).toBe(fs.realpathSync(os.tmpdir()));
            /* stdio ignored: its stdout is the null device, never GameSlate's log file or
             * output (Windows has no /dev/null to compare with: CI's Linux job holds it) */
            if (process.platform !== 'win32')
                expect(stdoutDevice).toBe(String(fs.statSync('/dev/null').rdev));
            /* detached: it leads its own group, so stopping GameSlate's doesn't stop it */
            if (process.platform === 'linux') expect(group).toBe(pid);
        } finally {
            fs.rmSync(work, { recursive: true, force: true });
        }
    }, 60_000);
});

describe('folderBytes', () => {
    it('UNINSTALL-03: the map builds’ size counts plain files, follows no link, and is 0 before any build', () => {
        const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-uninstall-size-'));
        try {
            const dir = path.join(work, 'local-assets');
            expect(folderBytes(dir)).toBe(0);
            fs.mkdirSync(path.join(dir, 'game', 'maps'), { recursive: true });
            fs.writeFileSync(path.join(dir, 'game', 'a.png'), Buffer.alloc(100));
            fs.writeFileSync(path.join(dir, 'game', 'maps', 'b.svg'), Buffer.alloc(23));
            const outside = path.join(work, 'outside');
            fs.mkdirSync(outside);
            fs.writeFileSync(path.join(outside, 'big'), Buffer.alloc(5000));
            fs.symlinkSync(outside, path.join(dir, 'link'));
            fs.symlinkSync(path.join(outside, 'big'), path.join(dir, 'file-link'));
            expect(folderBytes(dir)).toBe(123);
        } finally {
            fs.rmSync(work, { recursive: true, force: true });
        }
    });
});

/* ---- the routes ---- */

type Answer = { status: number; json: unknown };
let server: http.Server | null = null;
afterEach(() => {
    server?.close();
    server = null;
    pinned.platform = null;
});

function fakeDeps(over: Partial<UninstallDeps> = {}) {
    const home = '/home/user';
    const started: Array<{ file: string; args: readonly string[] }> = [];
    let clock = 0;
    const deps: UninstallDeps = {
        desktop: osFor('win32').desktop,
        home,
        configDir: path.join(home, '.config', 'gameslate'),
        localAssetsDir: path.join(home, '.local', 'share', 'gameslate', 'local-assets'),
        installedRoot: path.join(home, '.local', 'share', 'gameslate', 'installed'),
        findInstall: () => Promise.resolve(findInstall(osFor('win32').desktop, EXE, records(OURS))),
        start: (file, args) => {
            started.push({ file, args });
            return Promise.resolve();
        },
        now: () => clock,
        log: () => undefined,
        ...over,
    };
    return { deps, started, advance: (ms: number) => (clock += ms) };
}

async function serve(routes: UninstallRoutes): Promise<number> {
    const s = http.createServer((req, res) => {
        const found = findRoute(routes.routes(), req.method, req.url ?? '/');
        if (!found) {
            res.writeHead(404).end();
            return;
        }
        found.route.handle(req, res, found.rest);
    });
    server = s;
    await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
    const address = s.address();
    if (typeof address !== 'object' || address === null) throw new Error('no port');
    return address.port;
}

function ask(
    port: number,
    opts: { method?: string; body?: string; headers?: Record<string, string> } = {},
): Promise<Answer> {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: '127.0.0.1',
                port,
                method: opts.method ?? 'GET',
                path: '/api/uninstall',
                agent: false,
                headers: { host: `localhost:${port}`, ...opts.headers },
            },
            res => {
                let text = '';
                res.on('data', (c: Buffer) => (text += c.toString('utf8')));
                res.on('end', () =>
                    resolve({ status: res.statusCode ?? 0, json: JSON.parse(text) as unknown }),
                );
            },
        );
        req.on('error', reject);
        req.end(opts.body);
    });
}

const post = (port: number, body: unknown, headers: Record<string, string> = {}) =>
    ask(port, {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: { 'content-type': 'application/json', ...headers },
    });

describe('GET /api/uninstall', () => {
    it('UNINSTALL-01, UNINSTALL-02: another device learns only that it isn’t the PC', async () => {
        const port = await serve(new UninstallRoutes(fakeDeps().deps));
        const others: Array<Record<string, string>> = [
            { host: `192.168.1.10:${port}` },
            { 'x-forwarded-for': '192.168.1.20' },
            { 'tailscale-user-login': 'someone@example.com' },
        ];
        for (const headers of others) {
            const a = await ask(port, { headers });
            expect(a.status).toBe(200);
            expect(a.json).toEqual({ here: false });
        }
    });

    it('UNINSTALL-02: another site’s page is refused', async () => {
        const port = await serve(new UninstallRoutes(fakeDeps().deps));
        const a = await ask(port, { headers: { origin: 'http://evil.example' } });
        expect(a.status).toBe(403);
    });

    it('UNINSTALL-03, UNINSTALL-10: the PC gets the install, the data folders, a moved folder, the map builds’ size and its certificates', async () => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-uninstall-home-'));
        try {
            const configDir = path.join(home, '.config', 'gameslate');
            const localAssetsDir = path.join(home, 'elsewhere', 'local-assets');
            fs.mkdirSync(path.join(configDir, 'tls'), { recursive: true });
            fs.mkdirSync(localAssetsDir, { recursive: true });
            fs.writeFileSync(path.join(localAssetsDir, 'x.png'), Buffer.alloc(42));
            const installedRoot = path.join(home, '.local', 'share', 'gameslate', 'installed');
            const { deps } = fakeDeps({ home, configDir, localAssetsDir, installedRoot });
            const port = await serve(new UninstallRoutes(deps));
            const a = await ask(port);
            expect(a.status).toBe(200);
            expect(UninstallResponseSchema.parse(a.json)).toEqual({
                here: true,
                install: { kind: 'installer', folder: FOLDER },
                dataFolders: [
                    '~\\.config\\gameslate',
                    '~\\.local\\share\\gameslate',
                    '~\\.cache\\gameslate',
                ],
                movedFolders: [localAssetsDir],
                mapBuildsBytes: 42,
                certificates: true,
                started: false,
            });
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });

    it("OSDESK-04: the data folders are shown with the OS's own separator, whichever OS the daemon runs on", async () => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-uninstall-home-'));
        try {
            const { deps } = fakeDeps({
                home,
                configDir: path.join(home, '.config', 'gameslate'),
                desktop: osFor('linux').desktop,
            });
            const port = await serve(new UninstallRoutes(deps));
            const view = UninstallResponseSchema.parse((await ask(port)).json);
            expect(view).toMatchObject({
                dataFolders: [
                    '~/.config/gameslate',
                    '~/.local/share/gameslate',
                    '~/.cache/gameslate',
                ],
            });
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });

    it.each([
        ['win32', '\\'],
        ['linux', '/'],
    ] as const)(
        "OSDESK-04: the daemon's own wiring shows the data folders with the current OS's separator (%s)",
        async (platform, sep) => {
            pinned.platform = platform;
            const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-uninstall-home-'));
            try {
                const port = await serve(daemonUninstall({ configDir: path.join(home, 'cfg') }));
                const view = UninstallResponseSchema.parse((await ask(port)).json);
                expect(view).toMatchObject({
                    here: true,
                    dataFolders: [
                        ['~', '.config', 'gameslate'].join(sep),
                        ['~', '.local', 'share', 'gameslate'].join(sep),
                        ['~', '.cache', 'gameslate'].join(sep),
                    ],
                });
            } finally {
                fs.rmSync(home, { recursive: true, force: true });
            }
        },
    );

    it('UNINSTALL-03: no certificates and no map-builds folder are said as such, not as a size of 0', async () => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-uninstall-home-'));
        try {
            const configDir = path.join(home, '.config', 'gameslate');
            const { deps } = fakeDeps({ home, configDir, localAssetsDir: undefined });
            const port = await serve(new UninstallRoutes(deps));
            const view = UninstallResponseSchema.parse((await ask(port)).json);
            expect(view).toMatchObject({ here: true, mapBuildsBytes: null, certificates: false });
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });

    it('UNINSTALL-03: a view that can’t be read is a 500 in the core’s words, with no path in it', async () => {
        const logged: string[] = [];
        const { deps } = fakeDeps({
            log: line => logged.push(line),
            findInstall: () =>
                Promise.reject(new Error('C:\\Users\\user\\GameSlate holds 2 uninstall records')),
        });
        const port = await serve(new UninstallRoutes(deps));
        const a = await ask(port);
        expect(a.status).toBe(500);
        expect(a.json).toEqual({ kind: 'refused', error: "the PC couldn't read its own folders" });
        expect(logged.join('\n')).toContain('2 uninstall records');
    });
});

describe('POST /api/uninstall', () => {
    it('UNINSTALL-05: starts the uninstaller once, with the data choice, and answers 202', async () => {
        for (const keepData of [true, false]) {
            const { deps, started } = fakeDeps();
            const port = await serve(new UninstallRoutes(deps));
            const a = await post(port, { keepData });
            expect(a.status).toBe(202);
            expect(UninstallPostResponseSchema.parse(a.json)).toEqual({ kind: 'started' });
            expect(started).toEqual([
                { file: `${FOLDER}\\unins000.exe`, args: uninstallArgs(keepData) },
            ]);
            server?.close();
        }
    });

    it('UNINSTALL-02: refused, starting nothing, from another site, another device, a proxy, a rebinding name, a form, or with any other body', async () => {
        const { deps, started } = fakeDeps();
        const port = await serve(new UninstallRoutes(deps));
        const refusals: Array<[number, Promise<Answer>]> = [
            [403, post(port, { keepData: true }, { origin: 'http://evil.example' })],
            [403, post(port, { keepData: true }, { origin: 'null' })],
            [403, post(port, { keepData: true }, { host: `192.168.1.10:${port}` })],
            [403, post(port, { keepData: true }, { host: `rebind.example:${port}` })],
            [403, post(port, { keepData: true }, { 'x-forwarded-for': '192.168.1.20' })],
            [403, post(port, { keepData: true }, { via: '1.1 caddy' })],
            [
                415,
                post(port, 'keepData=true', {
                    'content-type': 'application/x-www-form-urlencoded',
                }),
            ],
            [415, post(port, '{"keepData":true}', { 'content-type': 'text/plain' })],
            [400, post(port, 'not json')],
            [400, post(port, { keepData: 'yes' })],
            [400, post(port, { keepData: true, folder: 'C:\\' })],
            [400, post(port, {})],
            [413, post(port, { keepData: true, pad: 'x'.repeat(2000) })],
        ];
        for (const [status, answer] of refusals) expect((await answer).status).toBe(status);
        expect(started).toEqual([]);
    });

    it('UNINSTALL-05: a second POST, even after 60 s, is refused and starts nothing; the GET says it started', async () => {
        const { deps, started, advance } = fakeDeps();
        const port = await serve(new UninstallRoutes(deps));
        const [first, second] = await Promise.all([
            post(port, { keepData: true }),
            post(port, { keepData: true }),
        ]);
        expect([first?.status, second?.status].sort()).toEqual([202, 409]);
        advance(UNINSTALL_WINDOW_MS + 1);
        expect((await post(port, { keepData: false })).status).toBe(409);
        expect(started).toHaveLength(1);
        expect(UninstallResponseSchema.parse((await ask(port)).json)).toMatchObject({
            started: true,
        });
    });

    it('UNINSTALL-05: a GameSlate the installer didn’t put in, or one already stopping, starts nothing', async () => {
        const unpacked = fakeDeps({
            findInstall: () => Promise.resolve(findInstall(osFor('win32').desktop, EXE, records())),
        });
        const port = await serve(new UninstallRoutes(unpacked.deps));
        expect((await post(port, { keepData: true })).status).toBe(409);
        expect(unpacked.started).toEqual([]);
        server?.close();

        const stopping = fakeDeps();
        const routes = new UninstallRoutes(stopping.deps);
        expect(routes.stoppingWith(0)).toBe(0);
        const port2 = await serve(routes);
        expect((await post(port2, { keepData: true })).status).toBe(409);
        expect(stopping.started).toEqual([]);
    });

    it('UNINSTALL-05: an uninstaller that won’t start is a 500 with a closed reason, and may be tried again', async () => {
        let fail = true;
        const logged: string[] = [];
        const { deps } = fakeDeps({
            log: line => logged.push(line),
            start: () =>
                fail
                    ? Promise.reject(
                          Object.assign(new Error(`spawn C:\\Users\\user\\x EACCES`), {
                              code: 'EACCES',
                          }),
                      )
                    : Promise.resolve(),
        });
        const port = await serve(new UninstallRoutes(deps));
        const a = await post(port, { keepData: true });
        expect(a.status).toBe(500);
        expect(a.json).toEqual({ kind: 'failed', reason: 'refused' });
        expect(JSON.stringify(a.json)).not.toContain('Users');
        expect(logged.join('\n')).toContain('EACCES');
        fail = false;
        expect((await post(port, { keepData: true })).status).toBe(202);
    });
});

describe('exit codes while uninstalling', () => {
    it('UNINSTALL-06: 75 becomes 0 from the start until 60 s after it; other codes are kept', async () => {
        expect(new UninstallRoutes(fakeDeps().deps).stoppingWith(75)).toBe(75);
        const { deps, advance } = fakeDeps();
        const routes = new UninstallRoutes(deps);
        const port = await serve(routes);
        expect((await post(port, { keepData: true })).status).toBe(202);
        expect(routes.stoppingWith(75)).toBe(0);
        expect(routes.stoppingWith(0)).toBe(0);
        expect(routes.stoppingWith(1)).toBe(1);
        advance(UNINSTALL_WINDOW_MS - 1);
        expect(routes.stoppingWith(75)).toBe(0);
        advance(2);
        expect(routes.stoppingWith(75)).toBe(75);
    });
});
