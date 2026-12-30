import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    GONE,
    HOLDER_ENV,
    QUIET_DIR_ENV,
    POLL_MS,
    REPEAT_MS,
    ensureMarkerDir,
    fileMarkers,
    heldAbove,
    markerDir,
    markerIsLive,
    parseArgs,
    parseMarker,
    pidExists,
    procStartOf,
    readMarkers,
    OUTER_EXTRA_MS,
    STOP_GRACE_ENV,
    STOP_GRACE_MS,
    isInteractive,
    outerGraceMs,
    parentWatch,
    runGrouped,
    runHolding,
    stopGraceMs,
    waitForQuiet,
} from '../tools/wait-for-quiet.mjs';
import type { Marker, Markers, QuietDeps } from '../tools/wait-for-quiet.mjs';

const marker = (pid: number, startedAt = 1000): Marker => ({
    pid,
    procStart: null,
    startedAt,
    command: `node tools/check-and-commit.mjs #${pid}`,
    cwd: '/home/user/wt',
});

/**
 * A fake machine: markers in a map, a monotonic clock that `sleep` moves, and `onPoll` run on
 * each sleep (the n-th, from 1) to change the load or end a check.
 */
function machine(opts: { load?: number; live?: Set<number>; onPoll?: (n: number) => void } = {}) {
    const store = new Map<number, Marker>();
    const live = opts.live ?? new Set<number>();
    const logs: string[] = [];
    let clock = 0;
    let polls = 0;
    const world = {
        wallClock: 5000,
        load: opts.load ?? 1,
        store,
        live,
        logs,
        polls: () => polls,
        clock: () => clock,
    };
    const markers: Markers = {
        list: () => [...store.values()],
        write: m => void store.set(m.pid, m),
        remove: pid => void store.delete(pid),
    };
    const deps: QuietDeps = {
        now: () => clock,
        wallClock: () => world.wallClock,
        sleep: (ms: number) => {
            clock += ms;
            polls++;
            opts.onPoll?.(polls);
            return Promise.resolve();
        },
        loadAverage: () => world.load,
        markers,
        isLive: (m: Marker) => live.has(m.pid),
        log: (line: string) => void logs.push(line),
    };
    return { world, deps };
}

const SELF = marker(100, 5000);
const quick = { maxLoad: 16, timeoutMs: 60 * 60_000 };

describe('waitForQuiet', () => {
    it('starts at once on a quiet machine, holding its marker', async () => {
        const { world, deps } = machine({ load: 3 });
        await waitForQuiet(SELF, quick, deps);
        expect(world.polls()).toBe(0);
        expect(world.store.get(100)).toEqual(SELF);
    });

    it('waits while the load average is at or above the ceiling, and says so', async () => {
        const { world, deps } = machine({
            load: 16,
            onPoll: n => {
                if (n === 3) world.load = 15.9;
            },
        });
        await waitForQuiet(SELF, quick, deps);
        expect(world.polls()).toBe(3);
        expect(world.logs[0]).toContain('load average 16.0 >= 16');
        expect(world.store.has(100)).toBe(true);
    });

    it("waits while another check's marker is live, naming it, and starts when it ends", async () => {
        const live = new Set([7]);
        const { world, deps } = machine({ live, onPoll: n => n === 2 && live.delete(7) });
        world.store.set(7, marker(7));
        await waitForQuiet(SELF, quick, deps);
        expect(world.polls()).toBe(2);
        expect(world.logs[0]).toContain(
            'pid 7, "node tools/check-and-commit.mjs #7" in /home/user/wt',
        );
        /* the ended check's marker is cleared on the next look */
        expect(world.store.has(7)).toBe(false);
    });

    it("never waits on its own marker, and clears a dead check's", async () => {
        const { world, deps } = machine({ live: new Set([100]) });
        world.store.set(100, SELF);
        world.store.set(8, marker(8));
        await waitForQuiet(SELF, quick, deps);
        expect(world.polls()).toBe(0);
        expect([...world.store.keys()]).toEqual([100]);
    });

    it('withdraws when an earlier claim appears beside its own, and goes after it', async () => {
        const live = new Set([9]);
        const { world, deps } = machine({ live, onPoll: n => n === 1 && live.delete(9) });
        /* the other waiter saw quiet too and claimed between our look and our claim */
        const list = () => [...world.store.values()];
        let looks = 0;
        deps.markers.list = () => {
            if (++looks === 2) world.store.set(9, marker(9, 4000));
            return list();
        };
        await waitForQuiet(SELF, quick, deps);
        expect(world.polls()).toBe(1);
        expect(world.logs[0]).toContain('pid 9');
        expect(world.store.has(100)).toBe(true);
    });

    it('withdraws for a check that claimed first, though that one began waiting later', async () => {
        const live = new Set([9]);
        const { world, deps } = machine({ live, onPoll: n => n === 1 && live.delete(9) });
        /* we began waiting at 5000 but claim at 7000; the other claimed at 6000 and is running */
        world.wallClock = 7000;
        const list = () => [...world.store.values()];
        let looks = 0;
        deps.markers.list = () => {
            if (++looks === 2) world.store.set(9, marker(9, 6000));
            return list();
        };
        await waitForQuiet(SELF, quick, deps);
        expect(world.polls()).toBe(1);
        expect(world.store.get(100)?.startedAt).toBe(7000);
    });

    it('keeps its claim over a later one that appears beside it', async () => {
        const { world, deps } = machine({ live: new Set([9]) });
        const list = () => [...world.store.values()];
        let looks = 0;
        deps.markers.list = () => {
            if (++looks === 2) world.store.set(9, marker(9, 6000));
            return list();
        };
        await waitForQuiet(SELF, quick, deps);
        expect(world.polls()).toBe(0);
        expect(world.store.has(100)).toBe(true);
    });

    it('settles claims made in the same millisecond by pid', async () => {
        const { world, deps } = machine({ live: new Set([99]) });
        const list = () => [...world.store.values()];
        let looks = 0;
        deps.markers.list = () => {
            if (++looks === 2) world.store.set(99, marker(99, SELF.startedAt));
            if (looks === 3) world.live.delete(99);
            return list();
        };
        await waitForQuiet(SELF, quick, deps);
        expect(world.polls()).toBe(1);
    });

    it('gives up at the timeout, naming why, without its marker left behind', async () => {
        const { world, deps } = machine({ load: 30 });
        await expect(
            waitForQuiet(SELF, { maxLoad: 16, timeoutMs: 10 * 60_000 }, deps),
        ).rejects.toThrow('still busy after 600 s: load average 30.0 >= 16');
        expect(world.clock()).toBe(10 * 60_000);
        expect(world.store.has(100)).toBe(false);
    });

    it('gives up at the timeout itself, not at the next poll after it', async () => {
        const { world, deps } = machine({ load: 30 });
        const timeoutMs = POLL_MS * 2 + 1;
        await expect(waitForQuiet(SELF, { maxLoad: 16, timeoutMs }, deps)).rejects.toThrow();
        expect(world.clock()).toBe(timeoutMs);
    });

    it('counts only the markers where the load is not measured', async () => {
        const { world, deps } = machine();
        deps.loadAverage = () => null;
        await waitForQuiet(SELF, quick, deps);
        expect(world.polls()).toBe(0);
    });

    it('says a changed reason at once', async () => {
        const { world, deps } = machine({
            load: 20,
            onPoll: n => {
                if (n === 2) world.load = 18;
                if (n === 4) world.load = 2;
            },
        });
        await waitForQuiet(SELF, quick, deps);
        expect(world.logs).toEqual([
            expect.stringContaining('load average 20.0'),
            expect.stringContaining('load average 18.0'),
        ]);
    });

    it('says the same reason again only after a while', async () => {
        const { world, deps } = machine({ load: 20 });
        await expect(
            waitForQuiet(SELF, { maxLoad: 16, timeoutMs: REPEAT_MS * 2 }, deps),
        ).rejects.toThrow();
        /* at 0, at REPEAT_MS, not at every one of the polls between */
        expect(world.logs).toHaveLength(2);
        expect(world.polls()).toBe((REPEAT_MS * 2) / POLL_MS);
    });
});

describe('markers on disk', () => {
    const dirs: string[] = [];
    afterEach(() => {
        for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
    });
    const tempDir = () => {
        const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wait-for-quiet-'));
        dirs.push(d);
        return d;
    };

    it('writes, lists and removes a marker, ignoring other files', () => {
        const dir = tempDir();
        const markers = fileMarkers(dir);
        fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
        markers.write(marker(42));
        expect(markers.list()).toEqual([marker(42)]);
        expect(fs.readdirSync(dir).sort()).toEqual(['42.json', 'notes.txt']);
        markers.remove(42);
        expect(markers.list()).toEqual([]);
    });

    it('refuses an unreadable marker, naming it: it may be a running check', () => {
        const dir = tempDir();
        fs.writeFileSync(path.join(dir, '5.json'), '{not json');
        expect(() => readMarkers(dir)).toThrow('marker 5.json is not JSON');
        fs.rmSync(path.join(dir, '5.json'));
        /* read, but not a file: not a check that has just ended */
        fs.mkdirSync(path.join(dir, '7.json'));
        expect(() => readMarkers(dir)).toThrow('EISDIR');
    });

    it('refuses a marker of the wrong shape, or whose pid is not its name', () => {
        const ok = JSON.stringify(marker(5));
        expect(parseMarker('5.json', ok)).toEqual(marker(5));
        expect(() => parseMarker('6.json', ok)).toThrow('marker 6.json has the wrong shape');
        for (const field of ['pid', 'procStart', 'startedAt', 'command', 'cwd'])
            expect(() =>
                parseMarker('5.json', JSON.stringify({ ...marker(5), [field]: undefined })),
            ).toThrow('wrong shape');
        expect(() => parseMarker('5.json', JSON.stringify({ ...marker(5), pid: '../x' }))).toThrow(
            'wrong shape',
        );
        expect(() => parseMarker('5.json', 'null')).toThrow('wrong shape');
        /* the number as a string would still match the name */
        expect(() => parseMarker('5.json', JSON.stringify({ ...marker(5), pid: '5' }))).toThrow(
            'wrong shape',
        );
    });

    it('sits in one folder per user on Linux, whatever TMPDIR says', () => {
        vi.stubEnv('TMPDIR', '/home/user/tmp');
        try {
            expect(markerDir('linux', 1000)).toBe('/tmp/mabel-full-checks-1000');
        } finally {
            vi.unstubAllEnvs();
        }
    });

    it("refuses a marker folder that isn't the user's own and private", () => {
        const dir = path.join(tempDir(), 'm');
        const uid = process.getuid?.();
        if (uid === undefined) return;
        ensureMarkerDir(dir, uid);
        expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
        expect(() => ensureMarkerDir(dir, uid + 1)).toThrow("isn't this user's own");
        /* others may not even read it: the markers hold command lines */
        fs.chmodSync(dir, 0o740);
        expect(() => ensureMarkerDir(dir, uid)).toThrow("isn't this user's own");
        fs.chmodSync(dir, 0o777);
        expect(() => ensureMarkerDir(dir, uid)).toThrow("isn't this user's own");
        const link = path.join(path.dirname(dir), 'link');
        fs.symlinkSync(dir, link);
        expect(() => ensureMarkerDir(link, uid)).toThrow('is not a folder');
    });
});

describe('a marker is live', () => {
    it('while its pid runs as the process that wrote it', () => {
        const m = { ...marker(5), procStart: '123' };
        expect(markerIsLive(m, { exists: () => true, startOf: () => '123' })).toBe(true);
        /* the pid was recycled by another process */
        expect(markerIsLive(m, { exists: () => true, startOf: () => '456' })).toBe(false);
        expect(markerIsLive(m, { exists: () => false, startOf: () => '123' })).toBe(false);
        expect(markerIsLive(marker(5), { exists: () => true, startOf: () => null })).toBe(true);
    });

    it('reads a pid as running unless kill says there is none', () => {
        const fail = (code: string) => () => {
            throw Object.assign(new Error(code), { code });
        };
        expect(pidExists(5, () => true)).toBe(true);
        expect(pidExists(5, fail('EPERM'))).toBe(true);
        expect(pidExists(5, fail('ESRCH'))).toBe(false);
        /* anything else is not an answer about the process */
        expect(() => pidExists(5, fail('ERR_INVALID_ARG_TYPE'))).toThrow('ERR_INVALID_ARG_TYPE');
    });

    it("reads this process's start time from /proc, past a name with spaces", () => {
        if (!fs.existsSync('/proc/self/stat')) return;
        const start = procStartOf(process.pid);
        expect(start).toMatch(/^\d+$/);
        /* clock ticks after boot, at Linux's USER_HZ of 100: when this process started */
        const startedSecs = os.uptime() - process.uptime();
        expect(Math.abs(Number(start) / 100 - startedSecs)).toBeLessThan(10);
        expect(procStartOf(process.pid)).toBe(start);
        expect(procStartOf(2 ** 22 + 1)).toBe(GONE);
        expect(procStartOf(process.pid, 'darwin')).toBeNull();
    });
});

describe('a holder above', () => {
    const markers = (list: Marker[]): Markers => ({ list: () => list, write() {}, remove() {} });

    it('counts only while its marker is live', () => {
        const env = { [HOLDER_ENV]: '7' };
        expect(heldAbove(env, markers([marker(7)]), () => true)).toBe(true);
        expect(heldAbove(env, markers([marker(7)]), () => false)).toBe(false);
        expect(heldAbove(env, markers([marker(8)]), () => true)).toBe(false);
        expect(heldAbove({}, markers([marker(7)]), () => true)).toBe(false);
        expect(() => heldAbove({ [HOLDER_ENV]: 'x' }, markers([]), () => true)).toThrow(
            'is not a pid: x',
        );
    });
});

describe('parseArgs', () => {
    it('takes the command after --, with --no-wait taken out of it', () => {
        expect(parseArgs(['--', 'node', 'x.mjs', '-m', 'msg', '--no-wait', 'a.ts'])).toEqual({
            maxLoad: 16,
            timeoutMin: 120,
            wait: false,
            command: ['node', 'x.mjs', '-m', 'msg', 'a.ts'],
        });
        expect(parseArgs(['--max-load', '8', '--timeout-min', '5'])).toMatchObject({
            maxLoad: 8,
            timeoutMin: 5,
            wait: true,
            command: [],
        });
    });

    it('refuses what it does not know', () => {
        expect(parseArgs(['--max-load', 'x'])).toContain('positive number');
        expect(parseArgs(['--fast'])).toContain('unknown option --fast');
    });
});

describe('runHolding', () => {
    function fakeSpawn(end: (child: EventEmitter) => void) {
        const seen: { cmd: string; args: string[]; env: NodeJS.ProcessEnv | undefined }[] = [];
        const spawnChild = (cmd: string, args: string[], options: { env?: NodeJS.ProcessEnv }) => {
            seen.push({ cmd, args, env: options.env });
            const child = Object.assign(new EventEmitter(), { kill: () => true });
            setImmediate(() => end(child));
            /* the fake has only what runHolding uses: events and kill */
            return child as unknown as ChildProcess;
        };
        return { seen, spawnChild };
    }

    it("tells the command who holds, and passes on its status, or a signal's", async () => {
        const ok = fakeSpawn(c => c.emit('exit', 3, null));
        expect(await runHolding(['yarn', 'run', 'check'], process.pid, ok.spawnChild)).toBe(3);
        expect(ok.seen[0]).toMatchObject({ cmd: 'yarn', args: ['run', 'check'] });
        expect(ok.seen[0]?.env?.[HOLDER_ENV]).toBe(String(process.pid));
        /* passing through for a holder above, it names that holder, not itself */
        const through = fakeSpawn(c => c.emit('exit', 0, null));
        await runHolding(['x'], 7, through.spawnChild);
        expect(through.seen[0]?.env?.[HOLDER_ENV]).toBe('7');
        const killed = fakeSpawn(c => c.emit('exit', null, 'SIGTERM'));
        expect(await runHolding(['x'], process.pid, killed.spawnChild)).toBe(143);
        /* an OOM kill reads as one */
        const oom = fakeSpawn(c => c.emit('exit', null, 'SIGKILL'));
        expect(await runHolding(['x'], process.pid, oom.spawnChild)).toBe(137);
        const missing = fakeSpawn(c => c.emit('error', new Error('ENOENT')));
        expect(await runHolding(['x'], process.pid, missing.spawnChild)).toBe(1);
    });
});

describe('the command line', () => {
    const TOOL = fileURLToPath(new URL('../tools/wait-for-quiet.mjs', import.meta.url));
    const dirs: string[] = [];
    afterEach(() => {
        for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
    });

    /* runs the tool on its own marker folder, with no holder from the check running this test */
    function run(args: string[], dir: string): Promise<{ status: number | null; out: string }> {
        const env = { ...process.env, [QUIET_DIR_ENV]: dir };
        delete env[HOLDER_ENV];
        return new Promise(resolve => {
            const child = spawn(process.execPath, [TOOL, ...args], {
                env,
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            let out = '';
            child.stdout.on('data', d => (out += d));
            child.stderr.on('data', d => (out += d));
            child.on('exit', status => resolve({ status, out }));
        });
    }
    const tempDir = () => {
        const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wait-for-quiet-cli-'));
        dirs.push(d);
        return d;
    };
    /* prints the markers and the holder the innermost command sees, then exits 5 */
    const SHOW =
        'const fs=require("fs");' +
        `console.log(JSON.stringify({markers:fs.readdirSync(process.env.${QUIET_DIR_ENV}),` +
        `holder:process.env.${HOLDER_ENV}}));process.exit(5)`;
    const shown = (out: string): { markers: string[]; holder: string } => {
        const line = out.split('\n').find(l => l.startsWith('{')) ?? '';
        const seen: unknown = JSON.parse(line);
        /* the test's own child printed it, in this shape */
        return seen as { markers: string[]; holder: string };
    };

    /* a no-load ceiling far above any machine's, so the test is about markers, not the load */
    const QUIET = ['--max-load', '100000', '--timeout-min', '0.2'];

    it('nested three deep, the outer one holds alone and the inner ones pass through', async () => {
        const dir = tempDir();
        const { status, out } = await run(
            [
                ...QUIET,
                '--',
                process.execPath,
                TOOL,
                ...QUIET,
                '--',
                process.execPath,
                TOOL,
                ...QUIET,
                '--',
                process.execPath,
                '-e',
                SHOW,
            ],
            dir,
        );
        expect(status).toBe(5);
        const seen = shown(out);
        expect(seen.markers).toHaveLength(1);
        expect(seen.holder).toBe(seen.markers[0]?.replace('.json', ''));
        expect(out).not.toContain('waiting');
        /* released at the end */
        expect(fs.readdirSync(dir)).toEqual([]);
    }, 60_000);

    it('--no-wait still holds while its command runs', async () => {
        const dir = tempDir();
        const { status, out } = await run(['--', process.execPath, '-e', SHOW, '--no-wait'], dir);
        expect(status).toBe(5);
        expect(shown(out).markers).toHaveLength(1);
        expect(fs.readdirSync(dir)).toEqual([]);
    }, 60_000);

    it('with only a holder above, a plain wait returns at once', async () => {
        const dir = tempDir();
        const { status, out } = await run([...QUIET, '--', process.execPath, TOOL, ...QUIET], dir);
        expect(status).toBe(0);
        expect(out).not.toContain('waiting');
    }, 60_000);

    it("waits on another check's marker, saying why, and gives up at its timeout", async () => {
        const dir = tempDir();
        /* this test's own process stands in for a running check */
        fs.writeFileSync(
            path.join(dir, `${process.pid}.json`),
            JSON.stringify({
                pid: process.pid,
                procStart: procStartOf(process.pid),
                startedAt: 0,
                command: 'other check',
                cwd: '/home/user/wt',
            }),
        );
        const { status, out } = await run(
            ['--max-load', '100000', '--timeout-min', '0.01', '--', 'false'],
            dir,
        );
        expect(status).toBe(1);
        expect(out).toContain('"other check"');
        expect(out).toContain('still busy');
    }, 60_000);
});

describe('stopping the tool (COMMIT-04, COMMIT-05)', () => {
    const TOOL = fileURLToPath(new URL('../tools/wait-for-quiet.mjs', import.meta.url));
    /* a long command that has a child of its own; both write their pids to the file named */
    const FAKE =
        'const {spawn}=require("child_process"),fs=require("fs");' +
        'const c=spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore"});' +
        'fs.writeFileSync(process.argv[1],JSON.stringify({pid:process.pid,child:c.pid}));' +
        'setInterval(()=>{},1000)';
    const QUIET = ['--max-load', '100000', '--timeout-min', '5'];
    const dirs: string[] = [];
    const pids: number[] = [];
    afterEach(() => {
        /* a failing test never leaves a process: stop each recorded one by its pid */
        for (const pid of pids.splice(0)) {
            try {
                process.kill(pid, 'SIGKILL');
            } catch {
                /* Recovered: it has already ended, which is what is wanted. */
            }
        }
        for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
    });
    const tempDir = () => {
        const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wait-for-quiet-stop-'));
        dirs.push(d);
        return d;
    };
    const alive = (pid: number) => {
        try {
            process.kill(pid, 0);
            return true;
        } catch {
            /* Recovered: ESRCH is the answer "no such process". */
            return false;
        }
    };
    async function until(what: string, cond: () => boolean, ms = 20_000) {
        const end = Date.now() + ms;
        while (!cond()) {
            if (Date.now() > end) throw new Error(`gave up waiting for ${what}`);
            await new Promise(r => setTimeout(r, 50));
        }
    }
    const readPids = (file: string): { pid: number; child: number } => {
        const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
        /* the fake wrote it, in this shape */
        return parsed as { pid: number; child: number };
    };
    function start(args: string[], dir: string, extraEnv: Record<string, string> = {}) {
        const env = { ...process.env, [QUIET_DIR_ENV]: dir, ...extraEnv };
        delete env[HOLDER_ENV];
        const child = spawn(process.execPath, [TOOL, ...args], {
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        if (child.pid !== undefined) pids.push(child.pid);
        let out = '';
        child.stdout.on('data', d => (out += d));
        child.stderr.on('data', d => (out += d));
        const ended = new Promise<number | null>(resolve =>
            child.on('exit', status => resolve(status)),
        );
        return { child, ended, out: () => out };
    }
    /* this test's own process stands in for the check being waited on */
    const otherCheck = (dir: string) =>
        fs.writeFileSync(
            path.join(dir, `${process.pid}.json`),
            JSON.stringify({
                pid: process.pid,
                procStart: procStartOf(process.pid),
                startedAt: 0,
                command: 'other check',
                cwd: '/home/user/wt',
            }),
        );

    it.each([
        ['SIGTERM', 143],
        ['SIGINT', 130],
        ['SIGHUP', 129],
    ] as const)(
        'COMMIT-04: %s while its command runs stops the command and what it started, and gives the marker back',
        async (signal, status) => {
            const dir = tempDir();
            const pidFile = path.join(dir, 'fake-pids.txt');
            const tool = start(['--', process.execPath, '-e', FAKE, pidFile, '--no-wait'], dir);
            await until(
                'its pids',
                () => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8').endsWith('}'),
            );
            const fake = readPids(pidFile);
            pids.push(fake.pid, fake.child);
            expect(fs.readdirSync(dir).filter(f => f.endsWith('.json'))).toHaveLength(1);
            tool.child.kill(signal);
            expect(await tool.ended).toBe(status);
            await until('both to end', () => !alive(fake.pid) && !alive(fake.child));
            expect(fs.readdirSync(dir).filter(f => f.endsWith('.json'))).toEqual([]);
        },
        60_000,
    );

    it.each(['SIGTERM', 'SIGINT', 'SIGHUP'] as const)(
        'COMMIT-04: %s while it waits starts nothing and gives the marker back',
        async signal => {
            const dir = tempDir();
            otherCheck(dir);
            const pidFile = path.join(dir, 'fake-pids.txt');
            const tool = start([...QUIET, '--', process.execPath, '-e', FAKE, pidFile], dir);
            await until('it to say it waits', () => tool.out().includes('waiting'));
            tool.child.kill(signal);
            await tool.ended;
            expect(fs.existsSync(pidFile)).toBe(false);
            expect(fs.readdirSync(dir)).toEqual([`${process.pid}.json`]);
        },
        60_000,
    );

    it('COMMIT-05: a waiting tool whose parent has gone stops without starting its command', async () => {
        const dir = tempDir();
        otherCheck(dir);
        const startedFile = path.join(dir, 'started.txt');
        const toolPidFile = path.join(dir, 'tool-pid.txt');
        const logFile = path.join(dir, 'tool.log');
        /* the parent starts the tool, lets it settle in its wait, and ends */
        const PARENT =
            'const {spawn}=require("child_process"),fs=require("fs");' +
            'const [tool,started,pidFile,log]=process.argv.slice(1);' +
            'const fd=fs.openSync(log,"w");' +
            'const c=spawn(process.execPath,[tool,"--max-load","100000","--timeout-min","5","--",' +
            'process.execPath,"-e","require(\'fs\').writeFileSync(process.argv[1],\'x\')",started],' +
            '{detached:true,stdio:["ignore",fd,fd]});' +
            'fs.writeFileSync(pidFile,String(c.pid));' +
            /* ends once the tool says it waits, not after a time that a loaded machine may outrun */
            'const t=setInterval(()=>{if(fs.readFileSync(log,"utf8").includes("waiting"))process.exit(0)},50)';
        const env = { ...process.env, [QUIET_DIR_ENV]: dir };
        delete env[HOLDER_ENV];
        const parent = spawn(
            process.execPath,
            ['-e', PARENT, TOOL, startedFile, toolPidFile, logFile],
            { env, stdio: 'ignore' },
        );
        await until('the parent to end', () => parent.exitCode !== null);
        await until('the tool pid', () => fs.existsSync(toolPidFile));
        const toolPid = Number(fs.readFileSync(toolPidFile, 'utf8'));
        pids.push(toolPid);
        await until('the tool to stop by itself', () => !alive(toolPid));
        expect(fs.existsSync(startedFile)).toBe(false);
        const log = fs.readFileSync(logFile, 'utf8');
        expect(log).toContain('has gone');
        expect(log).toContain('not starting');
        expect(fs.existsSync(path.join(dir, `${toolPid}.json`))).toBe(false);
    }, 60_000);

    /* a long command that ignores SIGTERM, as does its child; it notes when it was told */
    const STUBBORN =
        'const {spawn}=require("child_process"),fs=require("fs");' +
        'process.on("SIGTERM",()=>fs.writeFileSync(process.argv[1]+".term","x"));' +
        'const c=spawn(process.execPath,["-e","process.on(\'SIGTERM\',()=>{});setInterval(()=>{},1000)"],{stdio:"ignore"});' +
        'fs.writeFileSync(process.argv[1],JSON.stringify({pid:process.pid,child:c.pid}));' +
        'setInterval(()=>{},1000)';

    async function startStubborn(graceMs: string) {
        const dir = tempDir();
        const pidFile = path.join(dir, 'fake-pids.txt');
        const tool = start(['--', process.execPath, '-e', STUBBORN, pidFile, '--no-wait'], dir, {
            [STOP_GRACE_ENV]: graceMs,
        });
        await until(
            'its pids',
            () => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8').endsWith('}'),
        );
        const fake = readPids(pidFile);
        pids.push(fake.pid, fake.child);
        return { dir, pidFile, tool, fake };
    }

    it('COMMIT-04: a command that ignores SIGTERM is killed after the grace, and the tool ends', async () => {
        const { dir, tool, fake } = await startStubborn('500');
        tool.child.kill('SIGTERM');
        expect(await tool.ended).toBe(143);
        await until('both to end', () => !alive(fake.pid) && !alive(fake.child));
        expect(fs.readdirSync(dir).filter(f => f.endsWith('.json'))).toEqual([]);
    }, 60_000);

    it('COMMIT-04: a second stop signal kills the group at once, with the grace still running', async () => {
        const { pidFile, tool, fake } = await startStubborn('600000');
        tool.child.kill('SIGTERM');
        await until('the command to be told', () => fs.existsSync(`${pidFile}.term`));
        expect(alive(fake.pid)).toBe(true);
        tool.child.kill('SIGINT');
        expect(await tool.ended).toBe(143);
        await until('both to end', () => !alive(fake.pid) && !alive(fake.child));
    }, 60_000);

    it('COMMIT-05: a running tool whose parent has gone stops its command and what it started', async () => {
        const dir = tempDir();
        const fakePids = path.join(dir, 'fake-pids.txt');
        const toolPidFile = path.join(dir, 'tool-pid.txt');
        /* the parent starts the tool, lets its command settle, and ends */
        const PARENT =
            'const {spawn}=require("child_process"),fs=require("fs");' +
            'const [tool,fake,fakePids,pidFile,code]=process.argv.slice(1);' +
            'const c=spawn(process.execPath,[tool,"--",process.execPath,"-e",code,fakePids,"--no-wait"],' +
            '{detached:true,stdio:"ignore"});' +
            'fs.writeFileSync(pidFile,String(c.pid));' +
            'const t=setInterval(()=>{if(fs.existsSync(fakePids)&&fs.readFileSync(fakePids,"utf8").endsWith("}"))process.exit(0)},50)';
        const env = { ...process.env, [QUIET_DIR_ENV]: dir };
        delete env[HOLDER_ENV];
        const parent = spawn(
            process.execPath,
            ['-e', PARENT, TOOL, '', fakePids, toolPidFile, FAKE],
            { env, stdio: 'ignore' },
        );
        await until('the parent to end', () => parent.exitCode !== null);
        await until('the tool pid', () => fs.existsSync(toolPidFile));
        const toolPid = Number(fs.readFileSync(toolPidFile, 'utf8'));
        pids.push(toolPid);
        const fake = readPids(fakePids);
        pids.push(fake.pid, fake.child);
        await until('everything to stop', () => ![toolPid, fake.pid, fake.child].some(alive));
        expect(fs.readdirSync(dir).filter(f => f.endsWith('.json'))).toEqual([]);
    }, 60_000);

    it('COMMIT-05, COMMIT-10: the parent is read once; one that was pid 1 at the start is never gone', () => {
        let ppid = 40;
        const watch = parentWatch({ platform: 'linux', readPpid: () => ppid });
        expect(watch()).toBeNull();
        ppid = 1;
        expect(watch()).toBe('its parent (pid 40) has gone');
        ppid = 40;
        expect(watch()).toBeNull();
        /* started as an orphan already: pid 1 later is no news, and no other id is either */
        let already = 1;
        const orphan = parentWatch({ platform: 'linux', readPpid: () => already });
        expect(orphan()).toBeNull();
        already = 77;
        expect(orphan()).toBeNull();
        /* Windows has no such parent id to read */
        let win = 5;
        const windows = parentWatch({ platform: 'win32', readPpid: () => win });
        win = 6;
        expect(windows()).toBeNull();
    });

    it('COMMIT-09: the layer outside waits longer than the one inside', () => {
        expect(OUTER_EXTRA_MS).toBeGreaterThanOrEqual(5000);
        expect(stopGraceMs({})).toBe(STOP_GRACE_MS);
        expect(outerGraceMs({})).toBe(STOP_GRACE_MS + OUTER_EXTRA_MS);
        expect(stopGraceMs({ [STOP_GRACE_ENV]: '250' })).toBe(250);
        expect(outerGraceMs({ [STOP_GRACE_ENV]: '250' })).toBe(250 + OUTER_EXTRA_MS);
        for (const bad of ['0', '-1', 'x', ''])
            expect(stopGraceMs({ [STOP_GRACE_ENV]: bad })).toBe(STOP_GRACE_MS);
    });

    it.each([
        [true, true, true],
        [true, false, true],
        [false, true, true],
        [false, false, false],
        [undefined, undefined, false],
    ] as const)(
        'COMMIT-08: stdin tty %s, stdout tty %s: interactive %s',
        (inTty, outTty, interactive) => {
            expect(isInteractive({ isTTY: inTty }, { isTTY: outTty })).toBe(interactive);
        },
    );

    it.each([
        [true, false],
        [false, true],
    ] as const)(
        'COMMIT-08: with a terminal %s the command is detached %s',
        async (interactive, detached) => {
            const seen: (boolean | undefined)[] = [];
            const spawnChild = (_c: string, _a: string[], options: { detached?: boolean }) => {
                seen.push(options.detached);
                const child = Object.assign(new EventEmitter(), { kill: () => true });
                setImmediate(() => child.emit('exit', 0, null));
                /* the fake has only what runGrouped uses: events and kill */
                return child as unknown as ChildProcess;
            };
            await runGrouped(['x'], { spawnChild, interactive, platform: 'linux' });
            expect(seen).toEqual([detached]);
        },
    );

    it('COMMIT-05: waitForQuiet stops, naming why and giving its marker back, when orphaned', async () => {
        const { world, deps } = machine({ load: 99 });
        let gone = false;
        await expect(
            waitForQuiet(
                SELF,
                { maxLoad: 16, timeoutMs: 60 * 60_000 },
                {
                    ...deps,
                    sleep: ms => {
                        gone = true;
                        return deps.sleep(ms);
                    },
                    orphaned: () => (gone ? 'its parent (pid 5) has gone' : null),
                },
            ),
        ).rejects.toThrow('its parent (pid 5) has gone: not starting');
        expect(world.store.has(100)).toBe(false);
    });
});
