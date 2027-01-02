import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
    guardNotNull,
    PluginManifestSchema,
    ServerWsMessageSchema,
    type GameState,
    type ProblemRecord,
    type ServerWsMessage,
} from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { attachProblems, problemsFor } from './problems/daemon-problems.js';
import { ProblemLog } from './problems/problem-log.js';
import { ProblemRoutes } from './problems/problem-routes.js';
import { readingStoppedOf } from './reading-stopped.js';
import { MabelDaemon } from './server.js';
import { BUILD_ID, wireAllowed } from './testing/consent.js';
import { emptyPluginControl, loaded } from './testing/plugin-control.js';

/*
 * REPORTS-25: the line that says Mabel lost track of a game. The daemon sets it when a plugin's poll
 * fails, names the plugin and the game from the manifest it loaded, and takes it away when the
 * game's next state is read or the game stops.
 */

const record = (problem: Partial<Extract<ProblemRecord, { source: 'plugin' }>['problem']> = {}) =>
    ({
        source: 'plugin',
        plugin: { id: 'demo', version: '1.0.0', sdkApi: 5 },
        problem: { kind: 'threw', gameId: 'g', ...problem },
    }) satisfies ProblemRecord;

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};

const manifest = loaded().plugins[0]?.manifest;
if (!manifest) throw new Error('the testing plugin has no manifest');
const aliased = PluginManifestSchema.parse({
    ...manifest,
    games: [{ id: 'g', title: 'Game', aliases: ['gg'] }],
});
const aliasedGame = aliased.games[0];
guardNotNull(aliasedGame, 'the aliased manifest has no game');

describe("REPORTS-25: the line's words", () => {
    it.each<[string, ProblemRecord, ReturnType<typeof readingStoppedOf>]>([
        [
            "the plugin's name and the game's title from the manifest",
            record(),
            { gameId: 'g', plugin: 'Demo plugin', game: 'Game', problemId: 4 },
        ],
        [
            'a game named by an alias',
            record({ gameId: 'gg' }),
            { gameId: 'gg', plugin: 'Demo plugin', game: 'Game', problemId: 4 },
        ],
        ['no game named', record({ gameId: undefined }), "demo's failed read names no game"],
        [
            'a plugin not loaded',
            { ...record(), plugin: { id: 'other', version: '1.0.0', sdkApi: 5 } },
            "other isn't among the loaded plugins",
        ],
        ['a game the manifest lacks', record({ gameId: 'h' }), "demo's manifest doesn't list h"],
        [
            'a record not a plugin’s',
            { source: 'page', kind: 'uncaught-error' },
            'a page record stops no reading',
        ],
    ])('%s', (_what, r, expected) => {
        expect(readingStoppedOf(r, 4, [aliased])).toEqual(expected);
    });

    it('REPORTS-30: cleans both names again at the line', () => {
        const dirty = {
            ...aliased,
            name: 'Demo\u202E plugin\n',
            games: [{ ...aliasedGame, title: 'Ga\u2066me\u0007' }],
        };
        expect(readingStoppedOf(record(), 4, [dirty])).toEqual({
            gameId: 'g',
            plugin: 'Demo plugin',
            game: 'Game',
            problemId: 4,
        });
        const empty = { ...dirty, games: [{ ...aliasedGame, title: '\u202E' }] };
        expect(readingStoppedOf(record(), 4, [empty])).toEqual(expect.stringContaining('empty'));
    });

    it("never holds the plugin's own words or anything but the names and the id", () => {
        const line = readingStoppedOf(record({ line: 12, buildId: 'abc' }), 4, [aliased]);
        expect(Object.keys(line).sort()).toEqual(['game', 'gameId', 'plugin', 'problemId']);
    });
});

let tmp = '';
function daemonWithFrames(): { daemon: MabelDaemon; frames: ServerWsMessage[] } {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-reading-stopped-'));
    const daemon = new MabelDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
        network: { saved: false, fixed: false },
    });
    const control = emptyPluginControl(tmp, undefined, daemon.consent);
    control.setLoaded(loaded());
    daemon.setPluginControl(control);
    const frames: ServerWsMessage[] = [];
    vi.spyOn(
        daemon as unknown as { broadcast: (m: ServerWsMessage) => void },
        'broadcast',
    ).mockImplementation(m => {
        frames.push(m);
    });
    return { daemon, frames };
}

const lines = (frames: ServerWsMessage[]) =>
    frames.flatMap(f => (f.type === 'game:reading' ? [f.stopped] : []));
const STOPPED = {
    gameId: 'g',
    plugin: 'Demo plugin',
    game: 'Game',
    problemId: 4,
    retryInMs: 0,
};

afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
});

describe('REPORTS-25: when the line shows and goes', () => {
    it("shows on a failed read of the running game, once for a run of failures, and goes on the game's next state", () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.ingestGameState('g', 2, ['location'], state);
        daemon.reading.failed(record(), 4);
        daemon.reading.failed(record(), 4);
        expect(lines(frames)).toEqual([STOPPED]);
        daemon.ingestGameState('g', 2, ['location'], state);
        expect(lines(frames)).toEqual([STOPPED, null]);
    });

    it('goes when the game stops', () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.ingestGameState('g', 2, ['location'], state);
        daemon.reading.failed(record(), 4);
        daemon.ingestGameStopped('g');
        expect(lines(frames)).toEqual([STOPPED, null]);
    });

    it('goes when a game whose reads failed from the start stops, never having streamed', () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.reading.failed(record(), 4);
        daemon.ingestGameStopped('g');
        expect(lines(frames)).toEqual([STOPPED, null]);
    });

    it("stays while another game's state is read or another game stops", () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.reading.failed(record(), 4);
        daemon.ingestGameState('k', 2, ['location'], state);
        daemon.ingestGameStopped('k');
        expect(lines(frames)).toEqual([STOPPED]);
    });

    it("shows nothing when the daemon can't name the plugin or the game, and says why", () => {
        const { daemon, frames } = daemonWithFrames();
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        daemon.reading.failed(record({ gameId: 'h' }), 4);
        daemon.reading.failed(record({ gameId: 'h' }), 4);
        expect(lines(frames)).toEqual([]);
        /* once, not at the reader's tick rate */
        expect(error.mock.calls).toEqual([
            ["[problems] no stopped line: demo's manifest doesn't list h"],
        ]);
    });

    describe('REPORTS-61: when it is tried again', () => {
        const MINUTE = 60_000;
        /* the plugin's count of restarts, as the daemon's source answers it; a restart is due in `off` */
        function offFor(daemon: MabelDaemon, off: { retryInMs: number } | null) {
            const plugins = loaded();
            const answer = { off };
            const [reader] = plugins.sources;
            guardNotNull(reader, 'the testing plugin has no source');
            plugins.sources = [{ ...reader, pluginId: 'demo', switchedOff: () => answer.off }];
            const control = emptyPluginControl(tmp, undefined, daemon.consent);
            control.setLoaded(plugins);
            daemon.setPluginControl(control);
            return answer;
        }
        const waits = (frames: ServerWsMessage[]) =>
            lines(frames).map(line => line && line.retryInMs);

        afterEach(() => vi.useRealTimers());

        it("a switched-off plugin's line says how long until its restart, or that there is none until the game is started again", () => {
            for (const [retryInMs, told] of [
                [4 * MINUTE + 0.5, 4 * MINUTE + 1],
                [0, 0],
                [Infinity, null],
            ] as const) {
                const { daemon, frames } = daemonWithFrames();
                offFor(daemon, { retryInMs });
                daemon.reading.failed(record(), 4);
                expect(waits(frames)).toEqual([told]);
                daemon.reading.clear('g');
            }
        });

        it('is told again when it moves with no failed read, once, and not while the same wait runs down', () => {
            vi.useFakeTimers();
            const { daemon, frames } = daemonWithFrames();
            const at = performance.now() + 30_000;
            const answer = offFor(daemon, null);
            const running = () => (answer.off = { retryInMs: Math.max(0, at - performance.now()) });
            running();
            daemon.reading.failed(record(), 4);
            for (let second = 0; second < 40; second++) {
                vi.advanceTimersByTime(1000);
                running();
            }
            expect(waits(frames)).toEqual([30_000]);
            answer.off = { retryInMs: 2 * MINUTE };
            vi.advanceTimersByTime(1000);
            expect(waits(frames)).toEqual([30_000, 2 * MINUTE]);
            answer.off = { retryInMs: Infinity };
            vi.advanceTimersByTime(5000);
            expect(waits(frames)).toEqual([30_000, 2 * MINUTE, null]);
            /* the line gone, nothing is looked at or told any more */
            daemon.reading.clear('g');
            answer.off = { retryInMs: MINUTE };
            vi.advanceTimersByTime(5000);
            expect(lines(frames)).toHaveLength(4);
            expect(vi.getTimerCount()).toBe(0);
        });

        it("a wrapper's own wait is taken, and not the daemon's count for the same plugin; one that says none tries again", () => {
            vi.useFakeTimers();
            const { daemon, frames } = daemonWithFrames();
            offFor(daemon, { retryInMs: 7 * MINUTE });
            daemon.reading.failedInWrapper(record(), 4, undefined);
            daemon.reading.failedInWrapper(record(), 4, 2 * MINUTE);
            vi.advanceTimersByTime(5000);
            daemon.reading.failedInWrapper(record(), 4, null);
            expect(waits(frames)).toEqual([0, 2 * MINUTE, null]);
        });

        it('a screen that connects later is told what is left of the wait', () => {
            vi.useFakeTimers();
            const { daemon } = daemonWithFrames();
            expect(daemon.reading.now()).toBeNull();
            daemon.reading.failedInWrapper(record(), 4, 3 * MINUTE);
            vi.advanceTimersByTime(MINUTE);
            expect(daemon.reading.now()).toEqual({ ...STOPPED, retryInMs: 2 * MINUTE });
            vi.advanceTimersByTime(5 * MINUTE);
            expect(daemon.reading.now()?.retryInMs).toBe(0);
        });
    });

    it("the daemon's own failed read reaches the line through its problem log", () => {
        const { daemon, frames } = daemonWithFrames();
        const problems = problemsFor('daemon', { configDir: tmp }, '2.3.0', () => {});
        attachProblems(daemon, problems, tmp, '2.3.0');
        /* an older record first, so the id isn't 1 by chance */
        problems.add({ ...record(), plugin: { id: 'other', version: '1.0.0', sdkApi: 5 } });
        problems.add(record(), undefined, 'poll');
        expect(lines(frames)).toEqual([{ ...STOPPED, problemId: problems.log.idOf(record()) }]);
        expect(problems.log.idOf(record())).toBe(2);
    });
});

/* the frames a screen gets until `until` holds of one */
async function framesUntil(
    socket: WebSocket,
    until: (m: ServerWsMessage) => boolean,
): Promise<ServerWsMessage[]> {
    const frames: ServerWsMessage[] = [];
    return new Promise(resolve => {
        socket.on('message', (d: Buffer) => {
            const msg = ServerWsMessageSchema.parse(JSON.parse(d.toString('utf8')));
            frames.push(msg);
            if (until(msg)) resolve(frames);
        });
    });
}

describe('REPORTS-25: what a screen and a launch wrapper tell', () => {
    it('a screen that connects while the line is up is told it in hello', async () => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-reading-stopped-'));
        const daemon = new MabelDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: null,
            network: { saved: false, fixed: false },
        });
        const control = emptyPluginControl(tmp, undefined, daemon.consent);
        control.setLoaded(loaded());
        daemon.setPluginControl(control);
        await daemon.start();
        const socket = new WebSocket(`ws://127.0.0.1:${daemon.port}/ws`);
        try {
            daemon.reading.failed(record(), 4);
            const frames = await framesUntil(socket, m => m.type === 'hello');
            expect(frames.find(f => f.type === 'hello')).toMatchObject({
                readingStopped: STOPPED,
            });
        } finally {
            socket.close();
            await daemon.stop();
        }
    });

    /* the room is for a loaded machine, not a budget */
    it(
        "a wrapper's failed read shows the line, at the record its bridge:problem put in the log",
        { timeout: 60_000 },
        async () => {
            const { daemon, frames } = daemonWithFrames();
            wireAllowed(daemon, tmp);
            const log = new ProblemLog({
                file: path.join(tmp, 'problems.json'),
                coreVersion: '2.3.0',
                log: () => {},
            });
            /* an older record first, so the id isn't 1 by chance */
            log.add({ ...record(), plugin: { id: 'other', version: '1.0.0', sdkApi: 5 } });
            daemon.setProblems({
                log,
                routes: new ProblemRoutes({ log, coreVersion: '2.3.0', webDistDir: tmp, os: 'x' }),
            });
            await daemon.start();
            try {
                const conn = net.createConnection(path.join(tmp, 's.sock'));
                await new Promise<void>(r => conn.once('connect', () => r()));
                const send = (msg: object) => conn.write(JSON.stringify(msg) + '\n');
                send({ type: 'bridge:hello', pid: process.pid });
                send({
                    type: 'bridge:reading',
                    gameId: 'g',
                    program: 'g.elf',
                    pid: 4123,
                    buildId: BUILD_ID,
                });
                send({ type: 'bridge:problem', record: record() });
                send({ type: 'bridge:reading-stopped', record: record(), retryInMs: 240_000 });
                for (let i = 0; i < 3000 && lines(frames).length === 0; i++)
                    await new Promise(r => setTimeout(r, 10));
                conn.end();
                expect(lines(frames)).toEqual([{ ...STOPPED, problemId: 2, retryInMs: 240_000 }]);
            } finally {
                await daemon.stop();
            }
        },
    );
});
