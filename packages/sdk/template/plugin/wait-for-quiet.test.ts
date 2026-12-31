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
    parentGuard,
    pidExists,
    procStartOf,
    readMarkers,
    runHolding,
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

/* COMMIT-04 */
describe('a waiter whose parent has gone', () => {
    const gone = () => {
        throw new Error('parent gone');
    };

    it('stops at its next poll instead of going on waiting, and starts nothing', async () => {
        let parentUp = true;
        const { world, deps } = machine({
            load: 99,
            onPoll: n => {
                if (n === 2) parentUp = false;
            },
        });
        deps.guardParent = () => {
            if (!parentUp) gone();
        };
        await expect(waitForQuiet(SELF, quick, deps)).rejects.toThrow('parent gone');
        expect(world.polls()).toBe(2);
        expect(world.store.has(100)).toBe(false);
    });

    it('looks once more after claiming, right before the command would start', async () => {
        const { world, deps } = machine({ load: 1 });
        let looks = 0;
        deps.guardParent = () => {
            /* quiet at once: the first look is the loop's, the second is the last one */
            if (++looks === 2) gone();
        };
        await expect(waitForQuiet(SELF, quick, deps)).rejects.toThrow('parent gone');
        expect(looks).toBe(2);
        expect(world.polls()).toBe(0);
    });

    it('is told by a changed parent id or a parent that no longer exists', () => {
        expect(() =>
            parentGuard(
                10,
                () => 10,
                () => true,
            )(),
        ).not.toThrow();
        expect(() =>
            parentGuard(
                10,
                () => 1,
                () => true,
            )(),
        ).toThrow('has gone');
        expect(() =>
            parentGuard(
                10,
                () => 10,
                () => false,
            )(),
        ).toThrow('pid 10');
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
    it('--no-wait before the -- is kept too', () => {
        expect(parseArgs(['--no-wait', '--', 'node', 'x.mjs'])).toMatchObject({
            wait: false,
            command: ['node', 'x.mjs'],
        });
    });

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

    it('a real waiter whose parent shell exits stops, says so, and leaves no marker', async () => {
        const dir = tempDir();
        /* this test's own process holds the machine, so the waiter has to wait */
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
        const out = path.join(dir, 'waiter.out');
        const pidFile = path.join(dir, 'waiter.pid');
        const env = { ...process.env, [QUIET_DIR_ENV]: dir };
        delete env[HOLDER_ENV];
        /* the middle process starts the waiter in the background, then ends: the waiter's parent is gone */
        const parent = spawn(
            process.execPath,
            [
                '-e',
                `const fd=require("fs").openSync(${JSON.stringify(out)},"w");` +
                    `const c=require("child_process").spawn(process.execPath,[${JSON.stringify(TOOL)},"--max-load","100000","--timeout-min","1","--","false"],` +
                    `{stdio:["ignore",fd,fd],detached:true});` +
                    `require("fs").writeFileSync(${JSON.stringify(pidFile)},String(c.pid));c.unref();` +
                    /* ends only once the waiter has said it waits, so it knew its parent first; a deadline so a waiter that never says it can't leave this process looping */
                    `const t0=Date.now();while(Date.now()-t0<20000&&!require("fs").readFileSync(${JSON.stringify(out)},"utf8").includes("waiting"))Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50)`,
            ],
            { env, stdio: 'ignore' },
        );
        await new Promise(r => parent.on('exit', r));
        const waiterPid = Number(fs.readFileSync(pidFile, 'utf8'));
        try {
            const deadline = Date.now() + 40_000;
            /* the waiter looks at its parent each poll (15 s) */
            while (pidExists(waiterPid) && Date.now() < deadline)
                await new Promise(r => setTimeout(r, 200));
            expect(pidExists(waiterPid)).toBe(false);
            expect(fs.readFileSync(out, 'utf8')).toContain('has gone');
            expect(fs.readdirSync(dir).filter(n => /^\d+\.json$/.test(n))).toEqual([
                `${process.pid}.json`,
            ]);
        } finally {
            /* by the recorded pid, never by name */
            if (pidExists(waiterPid)) process.kill(waiterPid, 'SIGTERM');
            if (parent.pid !== undefined && pidExists(parent.pid))
                process.kill(parent.pid, 'SIGTERM');
        }
    }, 90_000);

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
