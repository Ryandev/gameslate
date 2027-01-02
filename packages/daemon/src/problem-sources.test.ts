import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ProblemRecord } from '@mabelguide/sdk';
import {
    NetcmdNoRamError,
    NetcmdUnansweredError,
    type ConsoleImage,
    type Platform,
} from '@mabelguide/sources';
import { describe, expect, it, vi } from 'vitest';
import { FakeOpener } from './testing/fake-opener.js';
import { IpcMessageSchema, type IpcMessage } from './config/boundaries.js';
import type { PinnedSource } from './config/build-pins.js';
import { ImageHashes } from './pack/image-hashes.js';
import { IMAGE_SHA1, KnownImageHashes } from './testing/known-image-hashes.js';
import { sendState, WrapperProblems, type WrapperProblem } from './attach/launch-wrapper.js';
import { NetcmdAttach } from './attach/netcmd-attach.js';
import { allowingDesk } from './testing/consent.js';

/* Where problem records come from besides the sandbox (docs/specs/reports.md): the RetroArch
 * reader, and a launch wrapper's link to the daemon. */

const BUILD = 'SLUS-00001.0badf00d';
/* a real file, so an image pinned by its sha1 can be stamped and hashed */
const DISC = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-Games-')), 'Secret Save Name.cue');
fs.writeFileSync(DISC, 'FILE');

function platformWith(opts: {
    identify?: boolean;
    netcmd?: boolean;
    attach?: () => Promise<null>;
    buildId?: string;
    sha1?: () => Promise<string>;
}): Platform {
    const platform: Platform = {
        id: 'psx',
        label: 'Test console',
        identify: args => (opts.identify !== false && args[0] === DISC ? image : null),
    };
    const image: ConsoleImage = {
        platform,
        buildId: opts.buildId ?? BUILD,
        path: DISC,
        sha1: opts.sha1 ?? (() => Promise.resolve('0')),
        withRamAnchor: () => image,
        unverifiedRevision: () => `Secret Save Name: ${opts.buildId} not verified`,
        attach: () => null,
        ...(opts.netcmd === false
            ? {}
            : { attachOverNetcmd: opts.attach ?? (() => Promise.resolve(null)) }),
    };
    return platform;
}

const plugin: PinnedSource = {
    gameId: 'g',
    pluginId: 'p',
    stateSchemaVersion: 2,
    capabilities: ['location'],
    supportedBuildIds: new Map([[BUILD, { region: 'US' }]]),
    executableHints: [],
    createSession: () => ({ poll: () => null, close: () => {} }),
    pins: new Map([[BUILD, { kind: 'image', sha1s: [IMAGE_SHA1] }]]),
};

async function readerProblems(
    platform: Platform,
    plugins = [plugin],
    hashes: ImageHashes = new KnownImageHashes(),
): Promise<ProblemRecord[]> {
    const problems: ProblemRecord[] = [];
    const attach = new NetcmdAttach(
        {
            hasIpcBridge: () => false,
            hasUnintroducedWrapper: () => false,
            reportUnsupported: vi.fn(),
            ingestGameState: vi.fn(),
            ingestGameStopped: vi.fn(),
            readingNow: { begin: vi.fn(), end: vi.fn() },
        },
        allowingDesk(),
        plugins,
        {
            settings: { disc: DISC, port: 55355 },
            opener: new FakeOpener(),
            hashes,
            problem: () => null,
            log: () => {},
            open: () => Promise.reject(new Error('faked')),
            platforms: [platform],
            exposure: () => Promise.resolve('loopback'),
            onProblem: r => problems.push(r),
        },
    );
    await attach.tick();
    return problems;
}

const reader = (reason: string, consoleId?: string) => ({
    source: 'reader',
    kind: 'game-not-identified',
    reason,
    ...(consoleId ? { console: consoleId } : {}),
});

describe('records from the RetroArch reader', () => {
    it('REPORTS-19: the console and the reason, from the branch that gave up, and no names', async () => {
        const cases: Array<[Platform, object]> = [
            [platformWith({ identify: false }), reader('no-plugin')],
            [platformWith({ buildId: 'SLUS-00001.12345678' }), reader('unverified-build', 'psx')],
            [platformWith({ netcmd: false }), reader('not-over-netcmd', 'psx')],
            [
                platformWith({
                    attach: () => Promise.reject(new NetcmdNoRamError(`${DISC}: no RAM`)),
                }),
                reader('memory-not-found', 'psx'),
            ],
            [
                platformWith({ attach: () => Promise.reject(new TypeError(`${DISC}: a bug`)) }),
                reader('attach-failed', 'psx'),
            ],
        ];
        for (const [platform, expected] of cases) {
            const problems = await readerProblems(platform);
            expect(problems).toEqual([expected]);
            expect(JSON.stringify(problems)).not.toMatch(/Secret|Games|SLUS/);
        }
    });

    it('REPORTS-19: an image still being hashed is passing, and records nothing', async () => {
        const pinned: PinnedSource = {
            ...plugin,
            pins: new Map([[BUILD, { kind: 'image', sha1s: ['1'.repeat(40)] }]]),
        };
        const hashing = platformWith({ sha1: () => new Promise<string>(() => {}) });
        expect(
            await readerProblems(hashing, [pinned], new ImageHashes({ file: null, log: () => {} })),
        ).toEqual([]);
    });

    it('REPORTS-19: RetroArch not answering, or holding another game, records nothing', async () => {
        expect(
            await readerProblems(
                platformWith({
                    attach: () => Promise.reject(new NetcmdUnansweredError('no reply')),
                }),
            ),
        ).toEqual([]);
        expect(await readerProblems(platformWith({}))).toEqual([]);
    });
});

const record = (line: number): ProblemRecord => ({
    source: 'plugin',
    plugin: { id: 'demo', version: '1.0.0', sdkApi: 5 },
    problem: { kind: 'threw', line },
});

describe("a launch wrapper's records", () => {
    it("REPORTS-26: sends a record's plugin words beside it, plain, and the record without them when it threw none", () => {
        const problems = new WrapperProblems();
        const sent: unknown[] = [];
        problems.attach(m => sent.push(m) > 0);
        problems.add(record(1), 'line one\n\u202Eline two');
        problems.add(record(2));
        /* words that clean to nothing: the record goes alone, never with words the daemon
         * would refuse, losing the record */
        problems.add(record(3), ' \u202E \n ');
        expect(sent).toEqual([
            { type: 'bridge:problem', record: record(1), said: 'line one line two' },
            { type: 'bridge:problem', record: record(2) },
            { type: 'bridge:problem', record: record(3) },
        ]);
        for (const message of sent) expect(IpcMessageSchema.safeParse(message).success).toBe(true);
    });

    it('REPORTS-26: the daemon refuses words a wrapper sent unplain or too long', () => {
        for (const said of ['two\nlines', '\u202Eflipped', 'x'.repeat(301), ''])
            expect(
                IpcMessageSchema.safeParse({ type: 'bridge:problem', record: record(3), said })
                    .success,
            ).toBe(false);
    });

    it('REPORTS-16: sends each distinct record once, queued until the daemon is there', () => {
        const problems = new WrapperProblems();
        problems.add(record(1));
        problems.add(record(1));
        problems.add(record(2));
        const sent: ProblemRecord[] = [];
        let connected = false;
        problems.attach(m => connected && m.type === 'bridge:problem' && sent.push(m.record) > 0);
        expect(sent).toEqual([]);
        connected = true;
        problems.flush();
        expect(sent).toEqual([record(1), record(2)]);
        problems.add(record(1));
        expect(sent).toHaveLength(2);
    });

    it('REPORTS-16: the daemon takes a plugin record from a wrapper, and nothing with text', () => {
        expect(
            IpcMessageSchema.safeParse({ type: 'bridge:problem', record: record(3) }).success,
        ).toBe(true);
        for (const bad of [
            { ...record(3), message: 'Steam ticket' },
            { source: 'page', kind: 'uncaught-error' },
        ]) {
            expect(
                IpcMessageSchema.safeParse({ type: 'bridge:problem', record: bad }).success,
            ).toBe(false);
        }
    });
});

describe('records from a plugin the daemon loads', () => {
    it("REPORTS-16, REPORTS-26: a failure in its load's calls is recorded with its pinned manifest's id, version and contract, its own words beside the record", async () => {
        const { loadPlugins } = await import('./plugins/loader.js');
        const { posixHost } = await import('./game-folders/folder-host.js');
        const { createHash } = await import('node:crypto');
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-problem-load-'));
        const dir = path.join(root, 'broken');
        fs.mkdirSync(dir);
        const code = `globalThis.__gs = { describe: () => { throw new Error('C:/Users/user secret'); } };\n`;
        fs.writeFileSync(path.join(dir, 'live.js'), code);
        const { SDK_API } = await import('@mabelguide/sdk');
        fs.writeFileSync(
            path.join(dir, 'manifest.json'),
            JSON.stringify({
                id: 'broken',
                name: 'Broken',
                version: '1.2.3',
                sdkApi: SDK_API,
                testedWith: ['9.9.9'],
                games: [{ id: 'broken-game', title: 'Broken' }],
                code: {
                    file: 'live.js',
                    sha256: createHash('sha256').update(code).digest('hex'),
                },
            }),
        );
        const problems: ProblemRecord[] = [];
        const said: Array<string | undefined> = [];
        await loadPlugins([root], {
            coreVersion: '9.9.9',
            log: () => {},
            onProblem: (r, words) => {
                problems.push(r);
                said.push(words);
            },
            gameFolders: {
                home: '/home/user',
                folders: [],
                steamLibraries: [],
                never: [],
                dropped: [],
                homePath: '/home/user',
                host: posixHost,
                buildFoldersProblem: null,
            },
        });
        expect(problems).toEqual([
            {
                source: 'plugin',
                plugin: { id: 'broken', version: '1.2.3', sdkApi: SDK_API },
                problem: { kind: 'threw' },
            },
        ]);
        expect(said).toEqual(['C:/Users/user secret']);
    });
});

describe("the daemon's side of the records", () => {
    it("REPORTS-16, REPORTS-26: a wrapper's record over the IPC socket goes in the daemon's log, its plugin's words beside it", async () => {
        const { MabelDaemon } = await import('./server.js');
        const { ProblemLog } = await import('./problems/problem-log.js');
        const { ProblemRoutes } = await import('./problems/problem-routes.js');
        const net = await import('node:net');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-problem-ipc-'));
        const daemon = new MabelDaemon({
            port: 0,
            webDistDir: dir,
            configDir: dir,
            ipcSocketPath: path.join(dir, 's.sock'),
            network: { saved: false, fixed: false },
        });
        const log = new ProblemLog({
            file: path.join(dir, 'problems.json'),
            coreVersion: '2.3.0',
            log: () => {},
        });
        daemon.setProblems({
            log,
            routes: new ProblemRoutes({
                log,
                coreVersion: '2.3.0',
                webDistDir: dir,
                os: 'linux x64',
            }),
        });
        await daemon.start();
        try {
            const conn = net.createConnection(path.join(dir, 's.sock'));
            await new Promise<void>(r => conn.once('connect', () => r()));
            conn.write(JSON.stringify({ type: 'bridge:hello', pid: process.pid }) + '\n');
            conn.write(
                JSON.stringify({ type: 'bridge:problem', record: record(7), said: 'boom CANARY' }) +
                    '\n',
            );
            for (let i = 0; i < 200 && log.views().length === 0; i++)
                await new Promise(r => setTimeout(r, 10));
            conn.end();
            expect(log.views().map(v => v.record)).toEqual([record(7)]);
            expect(log.messages().map(m => m.text)).toEqual(['boom CANARY']);
        } finally {
            await daemon.stop();
        }
    });

    it.each([
        ['daemon', 1, 'log'],
        ['run', 0, 'wrapper'],
        ['extract-assets', 0, 'nowhere'],
    ])(
        "REPORTS-16, REPORTS-17, REPORTS-26: `%s` installs %i crash handler and sends a plugin's records, and their words, to its %s",
        async (sub, crashes, to) => {
            const { problemsFor } = await import('./problems/daemon-problems.js');
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-problem-sub-'));
            const installed: unknown[] = [];
            const problems = problemsFor(sub, { configDir: dir }, '2.3.0', log =>
                installed.push(log),
            );
            const sent: WrapperProblem[] = [];
            problems.wrapper.attach(m => m.type === 'bridge:problem' && sent.push(m) > 0);
            problems.add(record(1), 'boom');
            expect(installed).toHaveLength(crashes);
            expect(
                problems.log.views().length > 0 ? 'log' : sent.length > 0 ? 'wrapper' : 'nowhere',
            ).toBe(to);
            /* REPORTS-26: the plugin's words go the same way as its record */
            const words = [...problems.log.messages().map(m => m.text), ...sent.map(p => p.said)];
            expect(words).toEqual(to === 'nowhere' ? [] : ['boom']);
        },
    );
});

describe('REPORTS-25: a failed read, from a wrapper and from the daemon', () => {
    it('a wrapper tells it once a run of failures, after its record, and again once told to (a read worked, the session ended, the daemon reconnected)', () => {
        const problems = new WrapperProblems();
        const sent: IpcMessage[] = [];
        problems.attach(m => sent.push(m) > 0);
        problems.add(record(1));
        problems.readingFailed(record(1));
        problems.readingFailed(record(1));
        problems.tellAgain();
        problems.readingFailed(record(1));
        expect(sent).toEqual([
            { type: 'bridge:problem', record: record(1) },
            { type: 'bridge:reading-stopped', record: record(1), retryInMs: 0 },
            { type: 'bridge:reading-stopped', record: record(1), retryInMs: 0 },
        ]);
        for (const message of sent) expect(IpcMessageSchema.safeParse(message).success).toBe(true);
    });

    it('a wrapper tells it again after a state was read and sent, which took the line down', () => {
        const problems = new WrapperProblems();
        const sent: IpcMessage[] = [];
        const link = { send: (m: IpcMessage) => sent.push(m) > 0 };
        problems.attach(link.send);
        /* the message itself is the link's business: what matters is that one went */
        const sentOne: IpcMessage = { type: 'bridge:stopped', gameId: 'g' };
        problems.readingFailed(record(1));
        sendState(link, problems, sentOne);
        problems.readingFailed(record(1));
        expect(sent.map(m => m.type)).toEqual([
            'bridge:reading-stopped',
            'bridge:stopped',
            'bridge:reading-stopped',
        ]);
    });

    it('a wrapper tells it again on a new connection, whose daemon has no line up', () => {
        const problems = new WrapperProblems();
        const sent: IpcMessage[] = [];
        problems.attach(m => sent.push(m) > 0);
        problems.readingFailed(record(1));
        problems.relinked();
        problems.readingFailed(record(1));
        expect(sent.filter(m => m.type === 'bridge:reading-stopped')).toHaveLength(2);
    });

    it('REPORTS-54: on a new connection a wrapper tells of its stopped reading by itself, once, though no read fails while its plugin waits to restart', () => {
        const problems = new WrapperProblems();
        const sent: IpcMessage[] = [];
        let away = true;
        problems.attach(m => !away && sent.push(m) > 0);
        problems.readingFailed(record(1));
        away = false;
        problems.relinked();
        expect(sent).toHaveLength(1);
        problems.relinked();
        expect(sent).toHaveLength(2);
        problems.tellAgain();
        problems.relinked();
        expect(sent).toHaveLength(2);
    });

    it('REPORTS-61: a wrapper says when its stopped game is tried again, tells a wait that moves while it runs, and on a new connection what is left of it, never the old one', () => {
        const problems = new WrapperProblems();
        const sent: IpcMessage[] = [];
        let away = false;
        let next: number | null = 240_000;
        problems.attach(message => !away && sent.push(message) > 0);
        problems.askNextTryOf(() => next);
        const waits = () => sent.map(told => ('retryInMs' in told ? told.retryInMs : 'none said'));
        problems.lookAtNextTry();
        expect(sent).toEqual([]);
        problems.readingFailed(record(1));
        problems.lookAtNextTry();
        expect(waits()).toEqual([240_000]);
        next = null;
        problems.lookAtNextTry();
        problems.lookAtNextTry();
        expect(waits()).toEqual([240_000, null]);
        for (const message of sent) expect(IpcMessageSchema.safeParse(message).success).toBe(true);
        /* away: it moves twice, and only how it stands at the link's return is sent */
        away = true;
        next = 60_000;
        problems.lookAtNextTry();
        next = 30_000;
        problems.relinked();
        away = false;
        problems.relinked();
        expect(waits()).toEqual([240_000, null, 30_000]);
        /* read again: nothing more to look at */
        problems.tellAgain();
        next = null;
        problems.lookAtNextTry();
        expect(sent).toHaveLength(3);
    });

    it("the daemon takes a failed read's plugin record, and nothing with text", () => {
        expect(
            IpcMessageSchema.safeParse({ type: 'bridge:reading-stopped', record: record(3) })
                .success,
        ).toBe(true);
        for (const bad of [
            { ...record(3), message: 'Steam ticket' },
            { source: 'page', kind: 'uncaught-error' },
        ])
            expect(
                IpcMessageSchema.safeParse({ type: 'bridge:reading-stopped', record: bad }).success,
            ).toBe(false);
    });

    it.each([
        ['poll', 1],
        ['views', 0],
        ['createSession', 0],
    ] as const)('a fault in %s stops the reading %i times', async (call, stops) => {
        const { problemsFor } = await import('./problems/daemon-problems.js');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-problem-call-'));
        /* the daemon: told with the record's id in its log */
        const daemonSide = problemsFor('daemon', { configDir: dir }, '2.3.0', () => {});
        const told: Array<[ProblemRecord, number | null]> = [];
        const daemon = {
            reading: { failed: (r: ProblemRecord, id: number | null) => told.push([r, id]) },
        };
        daemonSide.tellReading(daemon);
        daemonSide.add(record(1), undefined, call);
        expect(told).toEqual(stops ? [[record(1), daemonSide.log.idOf(record(1))]] : []);
        expect(daemonSide.log.idOf(record(1))).not.toBeNull();
        /* a wrapper: sent on to the daemon */
        const runSide = problemsFor('run', { configDir: dir }, '2.3.0', () => {});
        const sent: IpcMessage[] = [];
        runSide.wrapper.attach(m => sent.push(m) > 0);
        runSide.add(record(1), undefined, call);
        expect(sent.filter(m => m.type === 'bridge:reading-stopped')).toHaveLength(stops);
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it.each(['daemon', 'run'] as const)(
        'REPORTS-64: a late poll whose reading goes on at once is kept as a problem by `%s`, and stops nothing',
        async sub => {
            const { problemsFor } = await import('./problems/daemon-problems.js');
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-problem-quiet-'));
            const side = problemsFor(sub, { configDir: dir }, '2.3.0', () => {});
            const failed = vi.fn();
            side.tellReading({ reading: { failed } });
            const sent: string[] = [];
            side.wrapper.attach(message => sent.push(message.type) > 0);
            side.add(record(1), undefined, 'poll', true);
            expect(failed).not.toHaveBeenCalled();
            expect(sent).toEqual(sub === 'run' ? ['bridge:problem'] : []);
            expect(side.log.idOf(record(1)) !== null).toBe(sub === 'daemon');
            /* the next one that doesn't go on is told */
            side.add(record(1), undefined, 'poll', false);
            expect(failed).toHaveBeenCalledTimes(sub === 'daemon' ? 1 : 0);
            expect(sent.slice(1)).toEqual(sub === 'run' ? ['bridge:reading-stopped'] : []);
            fs.rmSync(dir, { recursive: true, force: true });
        },
    );
});
