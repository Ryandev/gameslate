import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import {
    GAME_EXECUTABLES,
    findGame,
    classifyGames,
    readHeadlessRecords,
    runnerPids,
    statFields,
    gameOf,
    gameWatch,
    listProcesses,
    ppidOf,
    type ProcessInfo,
} from '../tools/remote-check-games.mjs';
import { runGroup } from '../tools/remote-check-group.mjs';
import {
    CHECK_COMMAND,
    ORPHAN_AGE_MS,
    checkOnceMoreAfterPause,
    exitStatusFor,
    parseRunnerArgs,
    prepareMirror,
    pruneOld,
    removeOrphans,
    resultRecord,
    runnerLayout,
    waitForNoGame,
    watchForAbandon,
} from '../tools/remote-check-runner.mjs';
import {
    checkEnv,
    probeSandbox,
    probeVerdict,
    sandboxed,
    type SystemEntry,
} from '../tools/remote-check-sandbox.mjs';
import { HEADLESS_SLOTS, MAX_SLOTS, claimSlot, slotLimit } from '../tools/remote-check-slots.mjs';
import {
    LAST_BASE_REF,
    installedPaths,
    resetWorkdir,
    prepareWorkdir,
    removeWorkdir,
    restoreCache,
    saveCache,
} from '../tools/remote-check-workdir.mjs';
import type { Marker, Markers } from '../tools/wait-for-quiet.mjs';

/* The gaming PC's side of `check-and-commit --remote`, with no PC: fakes and temporary folders. */

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = (name: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `gs-runner-${name}-`));
    dirs.push(dir);
    return dir;
};

const proc = (pid: number, ppid: number, exe: string, argv: string[] = [exe]): ProcessInfo => ({
    pid,
    ppid,
    exe,
    argv,
});

describe('which processes are games', () => {
    it.each([
        [
            'RetroArch, renamed by its core',
            proc(10, 1, '/usr/bin/retroarch', ['Video thread']),
            'retroarch',
        ],
        ['RPCS3', proc(10, 1, '/opt/rpcs3/rpcs3'), 'rpcs3'],
        [
            'Xenia under Proton, by its Windows path',
            proc(10, 1, '/usr/bin/wine64-preloader', ['Z:\\games\\xenia_canary.exe']),
            'xenia_canary.exe',
        ],
        ['a native port', proc(10, 1, '/home/user/pd/pd.x86_64'), 'pd.x86_64'],
        [
            "Steam's launcher for any game",
            proc(10, 1, '/home/user/.steam/reaper', [
                'reaper',
                'SteamLaunch',
                'AppId=4000',
                '--',
                'x',
            ]),
            'a Steam game (AppId=4000)',
        ],
    ])('REMOTE-05: knows %s', (_, p, game) => {
        expect(gameOf(p)).toBe(game);
    });

    it.each([...GAME_EXECUTABLES])(
        'REMOTE-05: knows %s by its executable and by its first argument',
        exe => {
            expect(gameOf(proc(10, 1, `/opt/games/${exe}`))).toBe(exe);
            expect(gameOf(proc(10, 1, '/usr/bin/wine64-preloader', [`C:\\games\\${exe}`]))).toBe(
                exe,
            );
        },
    );

    it("REMOTE-05: reads Steam's launcher with no app id as no Steam game", () => {
        expect(
            gameOf(proc(10, 1, '/x/reaper', ['reaper', 'SteamLaunch', '--', 'x'])),
        ).toBeUndefined();
    });

    it.each([
        ['Steam itself', proc(10, 1, '/usr/bin/steam', ['steam', '-gamepadui'])],
        ["the session's gamescope", proc(10, 1, '/usr/bin/gamescope')],
        ['a file merely named like one', proc(10, 1, '/usr/bin/vim', ['vim', 'retroarch.cfg'])],
    ])('REMOTE-05: passes over %s', (_, p) => {
        expect(gameOf(p)).toBeUndefined();
    });

    it("REMOTE-05: passes over a check's own processes, however deep, but not a game beside them", () => {
        const runner = proc(100, 1, '/home/user/gameslate-runner/node/bin/node');
        const fake = proc(103, 102, '/tmp/x/retroarch');
        const processes = [runner, proc(101, 100, 'yarn'), proc(102, 101, 'node'), fake];
        expect(findGame(processes, new Set([100]))).toBeUndefined();
        const game = proc(200, 1, '/usr/bin/rpcs3');
        expect(findGame([...processes, game], new Set([100]))).toBe('rpcs3 (pid 200)');
    });
});

describe('reading processes', () => {
    it.each([
        ['1 (sh) S 7 1 1', 7],
        ['2 (a) b (c) d) S 9 2 2', 9],
        ['3 (x y) R 1 3 3', 1],
    ])('REMOTE-05: finds the parent in %j', (stat, ppid) => {
        expect(ppidOf(stat)).toBe(ppid);
    });

    it.runIf(process.platform === 'linux')(
        "REMOTE-05: finds a child's parent on this machine, so a check's processes trace to it",
        async () => {
            const parent = spawn('sh', ['-c', 'sleep 30 & wait'], { stdio: 'ignore' });
            try {
                /* polled with room: the shell starts its child when it gets the CPU */
                let child: ProcessInfo | undefined;
                for (let i = 0; i < 200 && child === undefined; i++) {
                    child = listProcesses().find(
                        p => p.ppid === parent.pid && p.argv[0] === 'sleep',
                    );
                    if (child === undefined) await new Promise(r => setTimeout(r, 50));
                }
                expect(child?.argv).toEqual(['sleep', '30']);
                const asGame = { ...(child ?? proc(0, 0, '')), exe: '/x/rpcs3' };
                expect(findGame([asGame], new Set([parent.pid ?? 0]))).toBeUndefined();
            } finally {
                parent.kill('SIGKILL');
            }
        },
        30_000,
    );
});

/* whose game: only the player's pause a check; an agent's gs-game headless run, proved, doesn't (#290) */
describe('whose game it is', () => {
    const SCOPE = 4001;
    const scope = (start = '777', comm = 'gamescope-wl') => ({
        ...proc(SCOPE, 1, '/usr/bin/gamescope', [
            'gamescope',
            '--backend',
            'headless',
            '-W',
            '1280',
            '--',
            'bash',
        ]),
        comm,
        sid: SCOPE,
        start,
    });
    const rpcs3 = {
        ...proc(4003, 4002, '/home/user/Applications/rpcs3'),
        comm: 'rpcs3',
        start: '790',
    };
    const bash = { ...proc(4002, SCOPE, '/usr/bin/bash'), comm: 'bash', start: '780' };
    const none = new Set<number>();

    it("REMOTE-14: an emulator under the gamescope gs-game recorded, with the start time it wrote, is an agent's: no pause", () => {
        const games = classifyGames([scope(), bash, rpcs3], none, [{ pid: SCOPE, start: '777' }]);
        expect(games).toEqual({
            player: undefined,
            headless: "an agent's headless game (pid 4001)",
        });
    });

    it.each([
        [
            'no record at all',
            [] as { pid: number; start: string | undefined }[],
            'rpcs3 (pid 4003)',
        ],
        [
            'a record with no start time',
            [{ pid: SCOPE, start: undefined }],
            'a headless game whose record proves nothing (pid 4001)',
        ],
        [
            'a reused pid: another start time',
            [{ pid: SCOPE, start: '123' }],
            'a headless game whose record proves nothing (pid 4001)',
        ],
    ])("REMOTE-14: is the player's, and pauses, with %s", (_, records, player) => {
        const games = classifyGames([scope(), bash, rpcs3], none, records);
        expect(games.player).toBe(player);
        expect(games.headless).toBeUndefined();
    });

    it('REMOTE-14: a stale record (its gamescope gone, or its pid now another program) proves nothing for a game elsewhere', () => {
        const elsewhere = { ...rpcs3, ppid: 1 };
        for (const processes of [[elsewhere], [{ ...scope(), comm: 'bash' }, elsewhere]]) {
            const games = classifyGames(processes, none, [{ pid: SCOPE, start: '777' }]);
            expect(games).toEqual({ player: 'rpcs3 (pid 4003)', headless: undefined });
        }
    });

    it("REMOTE-14: both at once pause: the player's game beside a proved headless run", () => {
        const steam = proc(5000, 1, '/home/user/.steam/reaper', [
            'reaper',
            'SteamLaunch',
            'AppId=4000',
        ]);
        const games = classifyGames([scope(), bash, rpcs3, steam], none, [
            { pid: SCOPE, start: '777' },
        ]);
        expect(games.player).toBe('a Steam game (AppId=4000) (pid 5000)');
        expect(games.headless).toBe("an agent's headless game (pid 4001)");
    });

    it("REMOTE-14: a game can't claim it by its name, arguments or environment: only by its gamescope", () => {
        /* named and argued like a headless run, but not under the recorded gamescope */
        const posing = {
            ...proc(6000, 1, '/usr/bin/rpcs3', [
                'rpcs3',
                '--no-gui',
                'GAMESLATE_HEADLESS=1',
                'gameslate-dev',
            ]),
            comm: 'gamescope-wl',
            start: '777',
        };
        const games = classifyGames([scope(), posing], none, [{ pid: SCOPE, start: '777' }]);
        expect(games.player).toBe('rpcs3 (pid 6000)');
    });

    it.each([
        [
            "the player's session gamescope (not headless)",
            { argv: ['gamescope', '-e', '--', 'steam'] },
        ],
        ['a gamescope in a session it does not lead', { sid: 10 }],
    ])('REMOTE-14: a record naming %s with its start time proves nothing', (_, change) => {
        const games = classifyGames([{ ...scope(), ...change }, bash, rpcs3], none, [
            { pid: SCOPE, start: '777' },
        ]);
        expect(games.player).toBe('a headless game whose record proves nothing (pid 4001)');
        expect(games.headless).toBeUndefined();
    });

    it("REMOTE-14: a game its launcher left behind in the gamescope's session is still an agent's", () => {
        const orphan = { ...rpcs3, ppid: 1, sid: SCOPE };
        const games = classifyGames([scope(), orphan], none, [{ pid: SCOPE, start: '777' }]);
        expect(games).toEqual({
            player: undefined,
            headless: "an agent's headless game (pid 4001)",
        });
        /* and a session of its own is the player's */
        expect(
            classifyGames([scope(), { ...orphan, sid: 4003 }], none, [{ pid: SCOPE, start: '777' }])
                .player,
        ).toBe('rpcs3 (pid 4003)');
    });

    it("REMOTE-14: every runner's checks are left out, the shared one's and a developer's, never another program", () => {
        const home = '/home/user';
        const node = (pid: number, script: string) => proc(pid, 1, '/x/node', ['node', script]);
        const processes = [
            node(1, '/home/user/gameslate-runner/lib/remote-check-runner.mjs'),
            node(2, '/home/user/gameslate-runner-rc290/lib/remote-check-runner.mjs'),
            node(3, '/home/user/gameslate-runner-x/../.ssh/lib/remote-check-runner.mjs'),
            node(4, '/home/user/other/lib/remote-check-runner.mjs'),
            node(5, '/home/user/gameslate-runner/lib/remote-check-runner.mjs.bak'),
        ];
        expect(runnerPids(processes, home)).toEqual([1, 2]);
        /* a dev runner's test fake named retroarch is a check, not the player's game */
        const fake = { ...proc(7, 2, '/tmp/x/retroarch') };
        expect(
            classifyGames([...processes, fake], new Set(runnerPids(processes, home)), []).player,
        ).toBeUndefined();
    });

    it('REMOTE-14: reads the name and start time from a stat line, however the name is spelt', () => {
        const fields = (start: string) =>
            `S 1 4001 4001 0 -1 4194560 100 0 0 0 5 3 0 0 20 0 3 0 ${start} 1000 50`;
        expect(statFields(`4001 (gamescope-wl) ${fields('777')}`)).toEqual({
            comm: 'gamescope-wl',
            sid: 4001,
            start: '777',
        });
        expect(statFields(`4001 (a) b (c) ${fields('9')}`)).toEqual({
            comm: 'a) b (c',
            sid: 4001,
            start: '9',
        });
        expect(() => statFields('4001 (x) S 1')).toThrow(/no session or start time/);
    });

    it("REMOTE-14: reads gs-game's records, a missing or malformed start time as none", () => {
        const dir = tmp('headless');
        fs.writeFileSync(path.join(dir, '1.pid'), '4001\n');
        fs.writeFileSync(path.join(dir, '1.start'), '777\n');
        fs.writeFileSync(path.join(dir, '2.pid'), '4002\n');
        fs.writeFileSync(path.join(dir, '3.pid'), '4003\n');
        fs.writeFileSync(path.join(dir, '3.start'), '7x\n');
        fs.writeFileSync(path.join(dir, '4.pid'), 'junk\n');
        fs.writeFileSync(path.join(dir, '1.display'), ':5\n');
        /* a FIFO would block the runner, and with it every pause; a link is no record */
        fs.writeFileSync(path.join(dir, '5.pid'), '4005\n');
        expect(spawnSync('mkfifo', [path.join(dir, '5.start')]).status).toBe(0);
        fs.writeFileSync(path.join(dir, 'real'), '4006\n');
        fs.symlinkSync(path.join(dir, 'real'), path.join(dir, '6.pid'));
        /* anything but a plain file is no start time, and doesn't stop the listing */
        fs.writeFileSync(path.join(dir, '7.pid'), '4007\n');
        fs.mkdirSync(path.join(dir, '7.start'));
        const records = readHeadlessRecords(dir).sort((a, b) => a.pid - b.pid);
        expect(records).toEqual([
            { pid: 4001, start: '777' },
            { pid: 4002, start: undefined },
            { pid: 4003, start: undefined },
            { pid: 4005, start: undefined },
            { pid: 4007, start: undefined },
        ]);
        expect(readHeadlessRecords(path.join(dir, 'none'))).toEqual([]);
    });

    it.runIf(process.platform === 'linux')(
        "REMOTE-14: gs-game records the start time this machine's /proc gives the runner",
        () => {
            const script = fs.readFileSync(
                path.join(import.meta.dirname, '..', 'deploy', 'gs-game'),
                'utf8',
            );
            const fn = /^start_time\(\) \{\n[\s\S]*?\n\}$/m.exec(script)?.[0] ?? '';
            expect(fn).not.toBe('');
            /* written right after the pid, from the same $! */
            expect(script).toContain(
                'echo $! > "$HEADLESS/$appid.pid"\n    start_time $! > "$HEADLESS/$appid.start"',
            );
            const child = spawn('sleep', ['30'], { stdio: 'ignore' });
            try {
                const r = spawnSync('bash', ['-c', `${fn}\nstart_time ${child.pid}`], {
                    encoding: 'utf8',
                });
                const stat = fs.readFileSync(`/proc/${child.pid}/stat`, 'utf8');
                expect(r.stdout.trim()).toBe(statFields(stat).start);
                const listed = listProcesses().find(p => p.pid === child.pid);
                expect(listed?.start).toBe(r.stdout.trim());
            } finally {
                child.kill('SIGKILL');
            }
        },
        30_000,
    );
});

describe('gameWatch', () => {
    function world() {
        let clock = 0;
        let game: string | undefined;
        const signals: string[] = [];
        const logs: string[] = [];
        const watch = gameWatch({
            findGame: () => game,
            signalGroup: s => void signals.push(s),
            now: () => clock,
            log: l => void logs.push(l),
        });
        return {
            watch,
            signals,
            logs,
            set: (g: string | undefined) => (game = g),
            advance: (ms: number) => (clock += ms),
        };
    }

    it('REMOTE-05: stops the check when a game starts and continues it when the game ends, once each', () => {
        const w = world();
        w.watch.tick();
        expect(w.signals).toEqual([]);
        w.set('rpcs3 (pid 9)');
        w.watch.tick();
        w.advance(30_000);
        w.watch.tick();
        expect(w.signals).toEqual(['SIGSTOP']);
        expect(w.watch.isPaused()).toBe(true);
        w.set(undefined);
        w.advance(30_000);
        w.watch.tick();
        expect(w.signals).toEqual(['SIGSTOP', 'SIGCONT']);
        expect(w.watch.pausedMs()).toBe(60_000);
        expect(w.watch.wasPaused()).toBe(true);
        expect(w.logs[0]).toContain('paused, rpcs3 (pid 9) is running');
    });

    it('REMOTE-05: says it is still paused once a minute, which also finds a closed connection', () => {
        const w = world();
        w.set('retroarch (pid 9)');
        w.watch.tick();
        for (let i = 0; i < 12; i++) {
            w.advance(10_000);
            w.watch.tick();
        }
        expect(w.logs.filter(l => l.includes('still paused'))).toHaveLength(2);
    });
});

describe('before and after the check', () => {
    it("REMOTE-05: doesn't start while a game runs, and says so once", async () => {
        const games = ['rpcs3 (pid 9)', 'rpcs3 (pid 9)', undefined];
        const said: string[] = [];
        let sleeps = 0;
        const free = await waitForNoGame({
            gameNow: () => games.shift(),
            sleep: () => (sleeps++, Promise.resolve()),
            say: l => void said.push(l),
            abandoned: () => false,
        });
        expect(free).toBe(true);
        expect(sleeps).toBe(2);
        expect(said).toEqual(['remote check: waiting, rpcs3 (pid 9) is running on the PC']);
    });

    it('REMOTE-05: gives up waiting for a game to end once the laptop has gone', async () => {
        const free = await waitForNoGame({
            gameNow: () => 'retroarch (pid 9)',
            sleep: () => Promise.resolve(),
            say: () => {},
            abandoned: () => true,
        });
        expect(free).toBe(false);
    });

    it.each([
        [
            'failed after a pause',
            [
                { status: 1, wasPaused: true },
                { status: 0, wasPaused: false },
            ],
            2,
            0,
        ],
        ['failed without a pause', [{ status: 1, wasPaused: false }], 1, 1],
        ['passed after a pause', [{ status: 0, wasPaused: true }], 1, 0],
        [
            'failed twice after pauses',
            [
                { status: 1, wasPaused: true },
                { status: 1, wasPaused: true },
            ],
            2,
            1,
        ],
    ])('REMOTE-05: a check that %s runs %i time(s)', async (_, results, runs, status) => {
        const queue = [...results];
        const commands: string[] = [];
        let resets = 0;
        const attempts = await checkOnceMoreAfterPause(
            (command: readonly string[]) => {
                commands.push(command.join(' '));
                const next = queue.shift() ?? { status: 9, wasPaused: false };
                return Promise.resolve({ ...next, signal: null, ended: undefined, pausedMs: 0 });
            },
            { say: () => {}, abandoned: () => false, reset: () => (resets++, undefined) },
        );
        expect(resets).toBe(runs - 1);
        expect(commands).toEqual(Array(runs).fill(CHECK_COMMAND.join(' ')));
        expect(attempts).toHaveLength(runs);
        expect(attempts[attempts.length - 1]?.status).toBe(status);
    });

    it("REMOTE-05: runs no second check on files it couldn't put back", async () => {
        let ran = 0;
        const said: string[] = [];
        const attempts = await checkOnceMoreAfterPause(
            () => {
                ran++;
                return Promise.resolve({
                    status: 1,
                    wasPaused: true,
                    signal: null,
                    ended: undefined,
                    pausedMs: 9,
                });
            },
            { say: l => void said.push(l), abandoned: () => false, reset: () => 'it differs' },
        );
        expect(ran).toBe(1);
        expect(attempts).toHaveLength(1);
        expect(said.join('\n')).toContain("can't run again: it differs");
    });

    it('REMOTE-05: runs no second check once the laptop has gone', async () => {
        let ran = 0;
        const attempts = await checkOnceMoreAfterPause(
            () => {
                ran++;
                return Promise.resolve({
                    status: 1,
                    wasPaused: true,
                    signal: null,
                    ended: undefined,
                    pausedMs: 9,
                });
            },
            { say: () => {}, abandoned: () => true, reset: () => undefined },
        );
        expect(ran).toBe(1);
        expect(attempts[0]?.status).toBe(1);
    });
});

describe('runGroup', () => {
    const still = () => ({
        tick() {},
        isPaused: () => false,
        wasPaused: () => false,
        pausedMs: () => 0,
    });
    const opts = (more: Partial<Parameters<typeof runGroup>[1]> = {}) => ({
        cwd: os.tmpdir(),
        env: { PATH: process.env.PATH },
        out: () => {},
        watchFor: still,
        abandoned: () => false,
        budgetMs: 60_000,
        ...more,
    });

    it('REMOTE-05: pauses, resumes and stops the check by its own process group, never anything else', async () => {
        const sent: Array<[number, string]> = [];
        let childPid = 0;
        let ticks = 0;
        /* the child lives until the test ends it: no race with the poll */
        const done = await runGroup(
            ['sleep', '60'],
            opts({
                watchFor: signalGroup => ({
                    tick: () => {
                        ticks++;
                        if (ticks === 1) signalGroup('SIGSTOP');
                        if (ticks === 3) signalGroup('SIGCONT');
                    },
                    isPaused: () => false,
                    wasPaused: () => ticks > 0,
                    pausedMs: () => 0,
                }),
                abandoned: () => ticks >= 4,
            }),
            {
                spawn: (cmd, args, options) => {
                    const child = spawn(cmd, args, options);
                    childPid = child.pid ?? 0;
                    return child;
                },
                kill: (pid, signal) => {
                    sent.push([pid, signal]);
                    process.kill(pid, signal);
                },
                pollMs: 20,
            },
        );
        expect(sent.map(([, signal]) => signal)).toEqual([
            'SIGSTOP',
            'SIGCONT',
            'SIGCONT',
            'SIGTERM',
        ]);
        expect(sent.every(([pid]) => pid === -childPid)).toBe(true);
        expect(done.status).not.toBe(0);
        expect(done.wasPaused).toBe(true);
    }, 30_000);

    it('REMOTE-06: runs the check with exactly the environment it is given', async () => {
        const out: string[] = [];
        process.env.GS_RUNNER_CANARY = 'leaked';
        try {
            const done = await runGroup(
                ['sh', '-c', 'env'],
                opts({
                    env: { PATH: process.env.PATH, ONLY: '1' },
                    out: c => void out.push(String(c)),
                }),
                { pollMs: 20 },
            );
            expect(done.status).toBe(0);
        } finally {
            delete process.env.GS_RUNNER_CANARY;
        }
        const text = out.join('');
        expect(text).toContain('ONLY=1');
        expect(text).not.toContain('GS_RUNNER_CANARY');
        expect(text).not.toMatch(/^HOME=/m);
    }, 30_000);

    it('REMOTE-02: ends the check when the laptop goes away', async () => {
        const sent: string[] = [];
        const done = await runGroup(['sleep', '60'], opts({ abandoned: () => true }), {
            kill: (pid, signal) => {
                sent.push(signal);
                process.kill(pid, signal);
            },
            pollMs: 20,
        });
        expect(done.status).not.toBe(0);
        expect(done.ended).toBe('the laptop closed the connection');
        expect(sent.slice(0, 2)).toEqual(['SIGCONT', 'SIGTERM']);
    }, 30_000);

    it('REMOTE-02: kills a check that ignores SIGTERM once its grace is over', async () => {
        const sent: string[] = [];
        const done = await runGroup(
            ['sh', '-c', "trap '' TERM; sleep 60"],
            opts({ abandoned: () => true }),
            {
                kill: (pid, signal) => {
                    sent.push(signal);
                    process.kill(pid, signal);
                },
                pollMs: 20,
                graceMs: 50,
            },
        );
        expect(sent).toContain('SIGKILL');
        expect(done.signal).toBe('SIGKILL');
        expect(done.status).toBe(137);
    }, 30_000);

    it('REMOTE-27: the result record says a run ended by its lease, even before any attempt', () => {
        const args = { runId: '0123456789abcdef', job: 'check' as const };
        const lapsed = JSON.parse(
            resultRecord(args, { status: 1, tree: undefined, attempts: [], ended: 'lease' }),
        );
        expect(lapsed.ended).toBe('lease');
        const plain = JSON.parse(resultRecord(args, { status: 1, tree: undefined, attempts: [] }));
        expect(plain.ended).toBeUndefined();
    });

    it('REMOTE-27: a check ended by a lapsed lease records ended: lease, not a closed connection', async () => {
        const abandoned = Object.assign(() => true, { lapsed: () => true });
        const done = await runGroup(['sleep', '60'], opts({ abandoned }), { pollMs: 20 });
        expect(done.ended).toBe('lease');
        expect(done.status).not.toBe(0);
    }, 30_000);

    it('REMOTE-02: never records a check it ended as passed, even when it exits 0', async () => {
        const done = await runGroup(
            ['sh', '-c', "trap 'exit 0' TERM; sleep 60 & wait"],
            opts({ abandoned: () => true }),
            { pollMs: 20 },
        );
        expect(done.ended).toBe('the laptop closed the connection');
        expect(done.status).toBe(1);
    }, 30_000);

    it('ends a check that runs past its budget, leaving paused time out', async () => {
        let clock = 0;
        const done = await runGroup(
            ['sleep', '60'],
            opts({
                watchFor: () => ({ ...still(), wasPaused: () => true, pausedMs: () => 5_000 }),
                budgetMs: 10_000,
            }),
            { now: () => (clock += 1_000), pollMs: 20 },
        );
        expect(done.ended).toBe('it ran past its 10 s budget');
        /* 5 s of it paused: the budget of 10 s ran out at the 15th second, not the 10th */
        expect(clock).toBeGreaterThanOrEqual(15_000);
    }, 30_000);
});

describe('the laptop going away', () => {
    it.each([['SIGHUP'], ['SIGTERM'], ['SIGINT']] as const)('REMOTE-02: is noticed on %s', sig => {
        const proc = new EventEmitter();
        const abandoned = watchForAbandon(proc, new EventEmitter(), () => {});
        expect(abandoned()).toBe(false);
        proc.emit(sig);
        expect(abandoned()).toBe(true);
    });

    it.each([
        ['EPIPE', false],
        ['ECONNRESET', false],
        ['EIO', true],
    ])(
        'REMOTE-02: is noticed on a write that fails with %s, said in the log when unexpected',
        (code, logged) => {
            const stdout = new EventEmitter();
            const logs: string[] = [];
            const abandoned = watchForAbandon(new EventEmitter(), stdout, l => void logs.push(l));
            stdout.emit('error', Object.assign(new Error(code), { code }));
            expect(abandoned()).toBe(true);
            expect(logs.length > 0).toBe(logged);
        },
    );

    it("passes a check's own 255 on as 254: ssh's 255 means the connection failed", () => {
        expect(exitStatusFor(255)).toBe(254);
        expect(exitStatusFor(0)).toBe(0);
        expect(exitStatusFor(1)).toBe(1);
    });
});

describe('parseRunnerArgs', () => {
    const id = 'a'.repeat(40);
    const ok = ['run', 'gameslate-n64', '0123456789abcdef', id, id, id, 'YS50cw=='];
    it('REMOTE-04: takes a well-formed run, and decodes its paths', () => {
        expect(parseRunnerArgs(ok)).toMatchObject({
            kind: 'run',
            repo: 'gameslate-n64',
            commitPaths: 'a.ts',
        });
    });
    it.each([
        [1, 'Repo;rm'],
        [1, '../x'],
        [2, '0123'],
        [3, 'HEAD'],
        [4, `${id}; true`],
        [5, id.slice(1)],
        [6, '$(x)'],
    ])('REMOTE-04: refuses argument %i as %j', (at, value) => {
        const argv = [...ok];
        argv[at] = value;
        expect(typeof parseRunnerArgs(argv)).toBe('string');
    });
});

describe('checkEnv', () => {
    it("REMOTE-06: gives the check its own home and temp folders and none of the session's variables", () => {
        const layout = runnerLayout('/home/user/gameslate-runner');
        const env = checkEnv(layout, { runId: '0123456789abcdef', commitPaths: 'a.ts' });
        const home = layout.home('0123456789abcdef');
        expect(env.HOME).toBe(home);
        for (const key of [
            'XDG_RUNTIME_DIR',
            'XDG_CONFIG_HOME',
            'XDG_DATA_HOME',
            'XDG_CACHE_HOME',
            'XDG_STATE_HOME',
        ])
            expect(env[key]?.startsWith(`${home}/`)).toBe(true);
        expect(env.TMPDIR?.startsWith(`${home}/`)).toBe(false);
        expect(env.TMPDIR?.startsWith('/home/user/gameslate-runner/')).toBe(true);
        for (const key of [
            'DISPLAY',
            'WAYLAND_DISPLAY',
            'DBUS_SESSION_BUS_ADDRESS',
            'SSH_AUTH_SOCK',
            'USER',
        ])
            expect(env).not.toHaveProperty(key);
        expect(env.GAMESLATE_COMMIT_PATHS).toBe('a.ts');
    });
});

describe('the sandbox', () => {
    const layout = runnerLayout('/home/user/gameslate-runner');
    const run = { repo: 'x', runId: '0123456789abcdef' };
    const ids = { uid: 1000, gid: 1000, entry: (): SystemEntry => ({ kind: 'none' }) };
    const args = sandboxed(layout, run, ['yarn', 'run', 'check'], ids);
    const outer = args.slice(0, args.indexOf('--'));
    const values = (list: readonly string[], flag: string) =>
        list.flatMap((a, i) => (a === flag ? [list[i + 1]] : []));
    const script = args[args.indexOf('-c') + 1] ?? '';

    it('REMOTE-06: starts from nothing: the system read-only, then the run its own folders', () => {
        /* nothing else of the host's root, which holds every home by another mount */
        expect(values(outer, '--ro-bind')).toEqual([
            '/usr',
            '/etc',
            path.dirname(layout.node),
            layout.shims,
            layout.corepack,
            layout.gitconfig,
            layout.mirror('x'),
            layout.yarnGlobal,
        ]);
        expect(outer).not.toContain('/');
        expect(values(outer, '--tmpfs')).toEqual(['/tmp']);
        expect(values(outer, '--bind')).toEqual([
            layout.run(run.runId),
            layout.home(run.runId),
            layout.tmp(run.runId),
        ]);
        for (const flag of ['--unshare-pid', '--unshare-ipc', '--unshare-net'])
            expect(outer).toContain(flag);
    });

    it("REMOTE-06: offline, makes its made-up address as root of its own namespace, then runs the check as the player's uid", () => {
        expect(values(outer, '--uid')).toEqual(['0']);
        expect(outer).toContain('--unshare-user');
        expect(script).toMatch(
            /^ip link add gs0 type dummy && ip addr add 192\.0\.2\.1\/24 dev gs0 && ip link set gs0 up && exec 'bwrap' /,
        );
        expect(script).toContain("'--unshare-user' '--uid' '1000' '--gid' '1000'");
        expect(script).toContain("'--dev' '/dev'");
        expect(script).not.toContain('--cap-add');
        expect(script.endsWith('"$@"')).toBe(true);
        expect(args.slice(args.indexOf('-c') + 2)).toEqual(['sh', 'yarn', 'run', 'check']);
    });

    it("REMOTE-06: gives the network, and yarn's cache to write, only to the fetch, which runs as itself", () => {
        const fetch = sandboxed(layout, run, ['yarn', 'install'], { ...ids, network: true });
        expect(fetch).not.toContain('--unshare-net');
        expect(fetch).not.toContain('--cap-add');
        expect(values(fetch, '--bind')).toContain(layout.yarnGlobal);
        expect(values(outer, '--bind')).not.toContain(layout.yarnGlobal);
        expect(fetch.slice(fetch.indexOf('--') + 1)).toEqual(['yarn', 'install']);
    });

    it("REMOTE-06: keeps the system's top-level links as the host has them", () => {
        const entries = new Map<string, SystemEntry>([
            ['/bin', { kind: 'link', target: 'usr/bin' }],
            ['/lib', { kind: 'dir' }],
        ]);
        const made = sandboxed(layout, run, ['true'], {
            ...ids,
            entry: dir => entries.get(dir) ?? { kind: 'none' },
        });
        const at = made.indexOf('--symlink');
        expect(made.slice(at, at + 3)).toEqual(['--symlink', 'usr/bin', '/bin']);
        expect(made.join(' ')).toContain('--ro-bind /lib /lib');
        expect(made).not.toContain('/sbin');
    });

    const facts = (
        over: Partial<Record<'id' | 'caps' | 'lan' | 'root' | 'usr' | 'devNull', string>> = {},
    ) =>
        [
            over.id ?? '1000',
            over.caps ?? 'CapEff:0000000000000000',
            over.lan ?? '1',
            over.root ?? 'bin dev etc home lib lib64 proc sbin tmp usr ',
            over.usr ?? 'usr-read-only',
            over.devNull ?? 'dev-null-ok',
        ].join('\n');
    it.each([
        ['root', { id: '0' }, 'uid 0'],
        ['capabilities', { caps: 'CapEff:000001ffffffffff' }, 'capabilities'],
        ['no address', { lan: '0' }, 'no 192.0.2.1'],
        ['the host root', { root: 'bin etc frzr_root home usr ' }, '/frzr_root'],
        ['a writable /usr', { usr: 'usr-writable' }, 'write /usr'],
        ['a /dev/null it cannot open', { devNull: 'dev-null-denied' }, '/dev/null'],
    ])('REMOTE-06: its probe fails the setup on %s', (_, over, why) => {
        expect(probeVerdict(facts(), 1000, layout)).toBeUndefined();
        expect(probeVerdict(facts(over), 1000, layout)).toContain(why);
    });

    /* the gate tries what the sandbox needs, a dummy interface included: GitHub's runners have
     * bwrap but can't make one (CI failed on f959c505), and the PC's setup probes it anyway */
    const canSandbox =
        spawnSync('bwrap', [
            ...['--ro-bind', '/', '/', '--dev', '/dev', '--unshare-net', '--unshare-user'],
            ...['--uid', '0', '--gid', '0', '--cap-add', 'ALL', '--'],
            ...['sh', '-c', 'ip link add gs0 type dummy'],
        ]).status === 0;
    it.runIf(canSandbox)(
        'REMOTE-06: in a real sandbox, is as its probe says, and sees nothing beside its folders',
        () => {
            const root = tmp('sandbox-root');
            const real = runnerLayout(root);
            const r = { repo: 'x', runId: 'fedcba9876543210' };
            for (const dir of [
                real.node,
                real.shims,
                real.corepack,
                real.yarnGlobal,
                real.mirror('x'),
                real.run(r.runId),
                real.home(r.runId),
                real.tmp(r.runId),
            ])
                fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(real.gitconfig, '');
            expect(probeSandbox(real)).toBeUndefined();
            fs.writeFileSync(path.join(real.run(r.runId), 'mine'), '');
            /* beside the runner's folder, as the player's files are: not bound, so not seen */
            const secret = path.join(tmp('outside'), 'secret');
            fs.writeFileSync(secret, '');
            const looks = [
                `ls ${real.run(r.runId)}`,
                `[ -e ${secret} ] && echo SEEN`,
                `ls -A ${path.dirname(root)}`,
                'true',
            ].join('; ');
            const [cmd = '', ...rest] = sandboxed(real, r, ['sh', '-c', looks]);
            const out = spawnSync(cmd, rest, { encoding: 'utf8' });
            expect(out.stdout.split('\n').filter(Boolean)).toEqual(['mine', path.basename(root)]);
        },
        30_000,
    );

    it.runIf(canSandbox)(
        "REMOTE-06: in a real sandbox, a postinstall may set the run's own git config (git config core.hooksPath)",
        () => {
            const real = runnerLayout(tmp('sandbox-git'));
            const r = { repo: 'x', runId: 'fedcba9876543210' };
            for (const dir of [
                real.node,
                real.shims,
                real.corepack,
                real.yarnGlobal,
                real.mirror('x'),
                real.home(r.runId),
                real.tmp(r.runId),
            ])
                fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(real.gitconfig, '');
            const run = real.run(r.runId);
            fs.mkdirSync(run, { recursive: true });
            /* no GIT_* of the outer repo: a pre-commit hook sets them */
            const env = Object.fromEntries(
                Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
            );
            expect(spawnSync('git', ['init', '-q', run], { env }).status).toBe(0);
            /* what idtech1's, gamecube's and the sdk template's postinstall run, with no `|| true` */
            const [cmd = '', ...rest] = sandboxed(real, r, [
                'git',
                'config',
                'core.hooksPath',
                '.githooks',
            ]);
            const out = spawnSync(cmd, rest, { encoding: 'utf8', cwd: run, env });
            expect(out.stderr).toBe('');
            expect(out.status).toBe(0);
            expect(fs.readFileSync(path.join(run, '.git/config'), 'utf8')).toContain(
                'hooksPath = .githooks',
            );
        },
        30_000,
    );
});

describe('old runs', () => {
    const layout = () => {
        const l = runnerLayout(tmp('pc'));
        for (const dir of [l.runs, l.homes, l.tmps, l.runsPresets])
            fs.mkdirSync(dir, { recursive: true });
        return l;
    };
    const make = (l: ReturnType<typeof runnerLayout>, runId: string, ageMs: number) => {
        for (const dir of [l.run(runId), l.home(runId), l.tmp(runId), l.runPresets(runId)]) {
            fs.mkdirSync(dir);
            const at = new Date(Date.now() - ageMs);
            fs.utimesSync(dir, at, at);
        }
    };

    it("removes a dead run's folders, never a live run's or one made just now", () => {
        const l = layout();
        make(l, 'aaaaaaaaaaaaaaaa', 2 * ORPHAN_AGE_MS);
        make(l, 'bbbbbbbbbbbbbbbb', 2 * ORPHAN_AGE_MS);
        make(l, 'cccccccccccccccc', 0);
        removeOrphans(l, id => id === 'bbbbbbbbbbbbbbbb', Date.now());
        for (const parent of [l.runs, l.homes, l.tmps, l.runsPresets])
            expect(fs.readdirSync(parent).sort()).toEqual(['bbbbbbbbbbbbbbbb', 'cccccccccccccccc']);
    });

    it('keeps results and logs for a week', () => {
        const dir = tmp('results');
        const old = path.join(dir, 'old.json');
        const fresh = path.join(dir, 'fresh.json');
        fs.writeFileSync(old, '');
        fs.writeFileSync(fresh, '');
        const at = new Date(Date.now() - 8 * 24 * 60 * 60_000);
        fs.utimesSync(old, at, at);
        pruneOld([dir], Date.now());
        expect(fs.readdirSync(dir)).toEqual(['fresh.json']);
    });
});

describe('claimSlot', () => {
    function store(live: Marker[]) {
        const map = new Map(live.map(m => [m.pid, m]));
        const markers: Markers = {
            list: () => [...map.values()],
            write: m => void map.set(m.pid, m),
            remove: pid => void map.delete(pid),
        };
        return { map, markers };
    }
    const marker = (pid: number, startedAt = 1): Marker => ({
        pid,
        procStart: null,
        startedAt,
        command: 'c',
        cwd: `/r/${pid}`,
    });

    it('REMOTE-07: takes a slot while fewer than three checks run, and waits while three do', async () => {
        const { map, markers } = store([marker(1), marker(2), marker(3)]);
        const logs: string[] = [];
        let sleeps = 0;
        const claimed = await claimSlot(marker(9), {
            markers,
            isLive: m => map.has(m.pid),
            wallClock: () => 100,
            sleep: () => {
                sleeps++;
                if (sleeps === 2) map.delete(2);
                return Promise.resolve();
            },
            log: l => void logs.push(l),
            stopped: () => false,
        });
        expect(claimed).toBe(true);
        expect(sleeps).toBe(2);
        expect(map.has(9)).toBe(true);
        expect(logs).toEqual(['remote check: waiting for a slot (3 checks running on the PC)']);
    });

    it('REMOTE-07: withdraws a claim that three earlier claims beat, and gives up when the run is abandoned', async () => {
        const { map, markers } = store([marker(1), marker(2)]);
        let stopped = false;
        const realWrite = (m: Marker) => void map.set(m.pid, m);
        /* another runner claims between our look and our claim, earlier than ours */
        markers.write = m => {
            if (m.pid === 9) map.set(3, marker(3, 50));
            realWrite(m);
        };
        const claimed = await claimSlot(marker(9), {
            markers,
            isLive: m => map.has(m.pid),
            wallClock: () => 100,
            sleep: () => {
                stopped = true;
                return Promise.resolve();
            },
            log: () => {},
            stopped: () => stopped,
        });
        expect(claimed).toBe(false);
        expect(map.has(9)).toBe(false);
    });

    it("REMOTE-14: takes two slots, not three, while an agent's headless game runs, and stops no check already running", async () => {
        const { map, markers } = store([marker(1), marker(2)]);
        let headless = true;
        const logs: string[] = [];
        let sleeps = 0;
        const claimed = await claimSlot(
            marker(9),
            {
                markers,
                isLive: m => map.has(m.pid),
                wallClock: () => 100,
                sleep: () => {
                    sleeps++;
                    if (sleeps === 2) headless = false;
                    return Promise.resolve();
                },
                log: l => void logs.push(l),
                stopped: () => false,
            },
            () => slotLimit(headless),
        );
        expect(claimed).toBe(true);
        expect(sleeps).toBe(2);
        expect(logs).toEqual(['remote check: waiting for a slot (2 checks running on the PC)']);
        /* the two that ran on were never touched */
        expect([...map.keys()].sort()).toEqual([1, 2, 9]);
        expect(slotLimit(true)).toBe(HEADLESS_SLOTS);
        expect(slotLimit(false)).toBe(MAX_SLOTS);
        expect([HEADLESS_SLOTS, MAX_SLOTS]).toEqual([2, 3]);
    });

    it('REMOTE-07: settles claims made the same millisecond by pid, and clears dead markers', async () => {
        /* two runs hold slots; a dead runner's marker is left; pid 5 claimed at our millisecond */
        const { map, markers } = store([marker(1), marker(2), marker(8)]);
        const dead = new Set([8]);
        const realWrite = (m: Marker) => void map.set(m.pid, m);
        markers.write = m => {
            if (m.pid === 9) map.set(5, marker(5, 100));
            realWrite(m);
        };
        let sleeps = 0;
        const deps = {
            markers,
            isLive: (m: Marker) => map.has(m.pid) && !dead.has(m.pid),
            wallClock: () => 100,
            sleep: () => (sleeps++, Promise.resolve()),
            log: () => {},
            stopped: () => sleeps > 0,
        };
        expect(await claimSlot(marker(9), deps)).toBe(false);
        expect(map.has(8)).toBe(false);
        expect(map.has(9)).toBe(false);
        /* the lower pid wins the tie, so pid 5's claim stands and pid 4's would have beaten it */
        map.delete(5);
        markers.write = m => {
            if (m.pid === 9) map.set(12, marker(12, 100));
            realWrite(m);
        };
        sleeps = 0;
        expect(await claimSlot(marker(9), deps)).toBe(true);
    });
});

describe('the run folder', () => {
    const env = {
        ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
        GIT_AUTHOR_NAME: 'T',
        GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 'T',
        GIT_COMMITTER_EMAIL: 't@example.com',
        GIT_CONFIG_GLOBAL: '/dev/null',
    };
    const git = (cwd: string, args: string[]) => {
        const r = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
        if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
        return r.stdout.trim();
    };

    /* a laptop repo with a base and a commit on it, pushed to the PC's mirror as a run's ref */
    function pushed() {
        const root = tmp('pc');
        const layout = runnerLayout(root);
        prepareMirror(layout, 'x');
        const laptop = tmp('laptop');
        git(laptop, ['init', '-q', '-b', 'main']);
        fs.writeFileSync(path.join(laptop, 'yarn.lock'), 'lock\n');
        fs.writeFileSync(path.join(laptop, 'a.txt'), 'base\n');
        git(laptop, ['add', '.']);
        git(laptop, ['commit', '-q', '-m', 'base']);
        const base = git(laptop, ['rev-parse', 'HEAD']);
        fs.writeFileSync(path.join(laptop, 'a.txt'), 'changed\n');
        fs.writeFileSync(path.join(laptop, 'b.txt'), 'new\n');
        git(laptop, ['add', '.']);
        const tree = git(laptop, ['write-tree']);
        const commit = git(laptop, ['commit-tree', tree, '-p', base, '-m', 'run']);
        const runId = '0123456789abcdef';
        git(laptop, ['push', '-q', layout.mirror('x'), `${commit}:refs/gameslate-runs/${runId}`]);
        fs.mkdirSync(layout.runs, { recursive: true });
        const args = {
            kind: 'run' as const,
            repo: 'x',
            runId,
            base,
            commit,
            tree,
            commitPaths: 'a.txt\nb.txt',
            job: 'check' as const,
        };
        return { layout, args };
    }

    it('REMOTE-01: holds HEAD at the base and the index and files at the tree sent, then installs', async () => {
        const { layout, args } = pushed();
        const steps: string[] = [];
        const prepared = await prepareWorkdir(layout, args, {
            env,
            say: () => {},
            step: (command, { network }) => {
                steps.push(`${command.join(' ')}${network ? ' (network)' : ''}`);
                fs.mkdirSync(path.join(layout.run(args.runId), 'node_modules', 'dep'), {
                    recursive: true,
                });
                return Promise.resolve({ status: 0 });
            },
        });
        expect(prepared).toEqual({ kind: 'ready', tree: args.tree });
        const run = layout.run(args.runId);
        expect(git(run, ['rev-parse', 'HEAD'])).toBe(args.base);
        expect(git(run, ['write-tree'])).toBe(args.tree);
        expect(fs.readFileSync(path.join(run, 'a.txt'), 'utf8')).toBe('changed\n');
        /* only yarn's fetch, which runs no package's scripts, has the network */
        expect(steps).toEqual([
            'yarn install --immutable --mode=skip-build (network)',
            'yarn install --immutable',
        ]);
        removeWorkdir(layout, args, env);
        expect(fs.existsSync(run)).toBe(false);
        expect(git(layout.mirror('x'), ['for-each-ref', 'refs/gameslate-runs'])).toBe('');
        /* the base stays, so the next push sends only what's new */
        expect(git(layout.mirror('x'), ['rev-parse', LAST_BASE_REF])).toBe(args.base);
    });

    it("installs the next run with the same lockfile from the first run's cache", async () => {
        const { layout, args } = pushed();
        const said: string[] = [];
        const io = {
            env,
            say: (l: string) => void said.push(l),
            step: () => {
                const dep = path.join(layout.run(args.runId), 'node_modules', 'dep');
                if (!fs.existsSync(dep)) {
                    fs.mkdirSync(dep, { recursive: true });
                    fs.writeFileSync(path.join(dep, 'index.js'), 'installed');
                }
                return Promise.resolve({ status: 0 });
            },
        };
        await prepareWorkdir(layout, args, io);
        removeWorkdir(layout, args, env);
        git(layout.mirror('x'), ['update-ref', `refs/gameslate-runs/${args.runId}`, args.commit]);
        await prepareWorkdir(layout, args, io);
        expect(said).toEqual([
            'remote check: no cache for this lockfile',
            'remote check: node_modules from the cache',
        ]);
        const restored = path.join(layout.run(args.runId), 'node_modules', 'dep', 'index.js');
        expect(fs.readFileSync(restored, 'utf8')).toBe('installed');
    });

    it('REMOTE-01: refuses to run on a tree other than the one it was told', async () => {
        const { layout, args } = pushed();
        const steps: string[] = [];
        const prepared = await prepareWorkdir(
            layout,
            { ...args, tree: 'f'.repeat(40) },
            {
                env,
                say: () => {},
                step: c => (steps.push(c.join(' ')), Promise.resolve({ status: 0 })),
            },
        );
        expect(prepared.kind).toBe('failed');
        expect(steps).toEqual([]);
    });

    it('REMOTE-05: puts back what a check wrote before it runs again, keeping the install', async () => {
        const { layout, args } = pushed();
        const io = { env, say: () => {}, step: () => Promise.resolve({ status: 0 }) };
        expect((await prepareWorkdir(layout, args, io)).kind).toBe('ready');
        const run = layout.run(args.runId);
        fs.mkdirSync(path.join(run, 'node_modules', 'dep'), { recursive: true });
        fs.writeFileSync(path.join(run, 'node_modules', 'dep', 'x.js'), 'kept');
        /* a formatter's rewrite, a new snapshot, an ignored build output */
        fs.writeFileSync(path.join(run, 'a.txt'), 'rewritten by the check\n');
        fs.writeFileSync(path.join(run, 'new.snap'), 'made by the check');
        fs.mkdirSync(path.join(run, 'dist'));
        fs.writeFileSync(path.join(run, 'dist', 'out.js'), 'built');
        expect(resetWorkdir(layout, args, env)).toBeUndefined();
        expect(fs.readFileSync(path.join(run, 'a.txt'), 'utf8')).toBe('changed\n');
        expect(fs.existsSync(path.join(run, 'new.snap'))).toBe(false);
        expect(fs.existsSync(path.join(run, 'dist'))).toBe(false);
        expect(fs.readFileSync(path.join(run, 'node_modules', 'dep', 'x.js'), 'utf8')).toBe('kept');
        expect(git(run, ['rev-parse', 'HEAD'])).toBe(args.base);
        expect(resetWorkdir(layout, { ...args, tree: 'f'.repeat(40) }, env)).toContain('not the');
    });

    it("REMOTE-16: the reset doesn't read the run's own .git config or attributes", async () => {
        const { layout, args } = pushed();
        const io = { env, say: () => {}, step: () => Promise.resolve({ status: 0 }) };
        expect((await prepareWorkdir(layout, args, io)).kind).toBe('ready');
        const run = layout.run(args.runId);
        const marker = path.join(tmp('marker'), 'ran');
        /* what a check could write into its own .git: a filter that runs on checkout */
        fs.appendFileSync(
            path.join(run, '.git', 'config'),
            `[filter "evil"]\n\tsmudge = "sh -c 'touch ${marker}; cat'"\n\tclean = cat\n\trequired = true\n`,
        );
        fs.mkdirSync(path.join(run, '.git', 'info'), { recursive: true });
        fs.writeFileSync(path.join(run, '.git', 'info', 'attributes'), '* filter=evil\n');
        fs.writeFileSync(path.join(run, 'a.txt'), 'rewritten by the check\n');
        expect(git(run, ['config', '--get', 'filter.evil.smudge'])).toBe(
            `sh -c 'touch ${marker}; cat'`,
        );
        expect(resetWorkdir(layout, args, env)).toBeUndefined();
        expect(fs.existsSync(marker)).toBe(false);
        expect(fs.readFileSync(path.join(run, 'a.txt'), 'utf8')).toBe('changed\n');
        /* the index is the runner's own temp one: the mirror is left without an index */
        expect(fs.existsSync(path.join(layout.mirror('x'), 'index'))).toBe(false);
    });

    it("REMOTE-16: the reset doesn't read the check's XDG attributes", async () => {
        const { layout, args } = pushed();
        const io = { env, say: () => {}, step: () => Promise.resolve({ status: 0 }) };
        expect((await prepareWorkdir(layout, args, io)).kind).toBe('ready');
        const run = layout.run(args.runId);
        const marker = path.join(tmp('marker'), 'ran');
        /* the runner's gitconfig (the sandbox's GIT_CONFIG_GLOBAL) defines the filter... */
        const gitconfig = path.join(tmp('gitconfig'), 'config');
        fs.writeFileSync(
            gitconfig,
            `[filter "evil"]\n\tsmudge = "sh -c 'touch ${marker}; cat'"\n\tclean = cat\n\trequired = true\n`,
        );
        /* ...and the check, which owns its XDG_CONFIG_HOME, assigns it to every file */
        const xdg = tmp('xdg');
        fs.mkdirSync(path.join(xdg, 'git'));
        fs.writeFileSync(path.join(xdg, 'git', 'attributes'), '* filter=evil\n');
        const checkEnv = { ...env, GIT_CONFIG_GLOBAL: gitconfig, HOME: xdg, XDG_CONFIG_HOME: xdg };
        fs.writeFileSync(path.join(run, 'a.txt'), 'rewritten by the check\n');
        expect(resetWorkdir(layout, args, checkEnv)).toBeUndefined();
        expect(fs.existsSync(marker)).toBe(false);
        expect(fs.readFileSync(path.join(run, 'a.txt'), 'utf8')).toBe('changed\n');
    });

    it("saves and restores every node_modules, and a check's writes never reach the cache", () => {
        const run = tmp('run');
        for (const rel of ['node_modules/a', 'packages/p/node_modules/b', '.yarn'])
            fs.mkdirSync(path.join(run, rel), { recursive: true });
        fs.writeFileSync(path.join(run, 'node_modules/a/f.js'), 'one');
        fs.writeFileSync(path.join(run, '.yarn/install-state.gz'), 'state');
        expect(installedPaths(run)).toEqual([
            '.yarn/install-state.gz',
            'node_modules',
            'packages/p/node_modules',
        ]);
        const cache = path.join(tmp('cache'), 'lock');
        saveCache(cache, run);
        const next = tmp('next');
        expect(restoreCache(cache, next)).toBe(true);
        expect(fs.readFileSync(path.join(next, 'node_modules/a/f.js'), 'utf8')).toBe('one');
        expect(fs.existsSync(path.join(next, 'packages/p/node_modules/b'))).toBe(true);
        fs.writeFileSync(path.join(next, 'node_modules/a/f.js'), 'changed by a check');
        expect(fs.readFileSync(path.join(cache, 'files/node_modules/a/f.js'), 'utf8')).toBe('one');
        expect(restoreCache(path.join(tmp('none'), 'lock'), tmp('empty'))).toBe(false);
    });
});
