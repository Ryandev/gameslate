import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runGroup } from '../tools/remote-check-group.mjs';
import { checkOnceMoreAfterPause } from '../tools/remote-check-runner.mjs';
import {
    MAX_NAMED_FILES,
    MAX_RUNNING_FILES,
    SILENCE_LIMIT_MS,
    endedOf,
    decideSilence,
    recordHangs,
    reportedFile,
    silenceLines,
    silenceMessage,
    silenceOptions,
    silentFor,
    unreportedFiles,
} from '../tools/remote-check-silence.mjs';

/* the silence watchdog (REMOTE-29, REMOTE-30): a check that prints nothing is stopped */

const LIMIT = 300_000;

describe('silentFor and decideSilence', () => {
    it('REMOTE-29: the limit is five minutes of running time', () => {
        expect(SILENCE_LIMIT_MS).toBe(5 * 60_000);
    });

    it.each([
        ['no time has passed', { now: 10, lastOutputAt: 10, pausedMs: 0, pausedMsAtOutput: 0 }, 0],
        [
            'running only',
            { now: 400_000, lastOutputAt: 100_000, pausedMs: 0, pausedMsAtOutput: 0 },
            300_000,
        ],
        [
            'a pause since the last output is left out',
            { now: 900_000, lastOutputAt: 100_000, pausedMs: 500_000, pausedMsAtOutput: 0 },
            300_000,
        ],
        [
            'a pause before the last output is left out too',
            { now: 900_000, lastOutputAt: 800_000, pausedMs: 500_000, pausedMsAtOutput: 500_000 },
            100_000,
        ],
    ])('REMOTE-29: counts %s', (_, input, expected) => {
        expect(silentFor(input)).toBe(expected);
    });

    it.each([
        ['quiet for less than the limit', LIMIT - 1, false, 'continue'],
        ['quiet for exactly the limit', LIMIT, false, 'continue'],
        ['quiet for more than the limit', LIMIT + 1, false, 'stop'],
        ['quiet for long, but paused for a game', LIMIT * 10, true, 'continue'],
    ])('REMOTE-29: %s: %s', (_, silentForMs, paused, kind) => {
        expect(decideSilence({ silentForMs, paused, limitMs: LIMIT })).toEqual({ kind });
    });
});

describe('reading the reporter', () => {
    it.each([
        [' ✓ |node| packages/a/b.test.ts (82 tests) 3981ms', 'packages/a/b.test.ts'],
        [' ❯ |node| packages/a/b.test.ts (82 tests | 2 failed) 3981ms', 'packages/a/b.test.ts'],
        [' ✓ tests/x.test.tsx (1 test) 5ms', 'tests/x.test.tsx'],
        ['   × PAIRING-63: the primary device is told it is not the PC 6ms', undefined],
        [' Test Files  8 failed | 146 passed (154)', undefined],
    ])('REMOTE-29: %s', (line, file) => {
        expect(reportedFile(line)).toBe(file);
    });

    it('REMOTE-29: names the files not reported, sorted, at most twenty', () => {
        const all = Array.from({ length: 30 }, (_, i) => `t/${String(i).padStart(2, '0')}.test.ts`);
        const { named, more } = unreportedFiles(all, new Set(all.slice(0, 5)));
        expect(named).toHaveLength(MAX_NAMED_FILES);
        expect(named[0]).toBe('t/05.test.ts');
        expect(more).toBe(5);
        expect(unreportedFiles(all, new Set(all))).toEqual({ named: [], more: 0 });
    });

    it('REMOTE-29: the stop says "stopped: no output", that it is not a test failure, and the files', () => {
        const lines = silenceMessage({
            limitMs: LIMIT,
            named: ['a.test.ts'],
            more: 2,
            repeats: [],
        });
        expect(lines[0]).toContain('stopped: no output for 300 s');
        expect(lines[0]).toContain('not a test failure');
        expect(lines[1]).toContain('a.test.ts and 2 more');
    });
});

describe('what the runner keeps of a hang (REMOTE-30)', () => {
    const dirs: string[] = [];
    afterEach(() => {
        for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
    });

    it('REMOTE-30: the second time a file is named it says it hung before; the first time it does not', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-hangs-'));
        dirs.push(dir);
        const file = path.join(dir, 'hangs', 'repo.json');
        expect(recordHangs(file, ['a.test.ts'])).toEqual([]);
        expect(recordHangs(file, ['a.test.ts', 'b.test.ts'])).toEqual(['a.test.ts']);
        const lines = silenceMessage({
            limitMs: LIMIT,
            named: [],
            more: 0,
            repeats: ['a.test.ts'],
        });
        expect(lines.join('\n')).toContain('a.test.ts hung before: a bug to ticket');
    });
});

describe('only files that could have hung are recorded (REMOTE-30)', () => {
    const repoWith = (n: number) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-hangs-'));
        const repo = path.join(dir, 'repo');
        fs.mkdirSync(repo);
        execFileSync('git', ['init', '-q'], { cwd: repo });
        const names = Array.from({ length: n }, (_, i) => `f${String(i).padStart(2, '0')}.test.ts`);
        for (const name of names) fs.writeFileSync(path.join(repo, name), '');
        execFileSync('git', ['add', ...names], { cwd: repo });
        return { dir, repo, hangsFile: path.join(dir, 'hangs', 'repo.json'), names };
    };

    it('REMOTE-30: a stop with 30 files unreported records none, and never says one hung before', () => {
        const { dir, repo, hangsFile } = repoWith(30);
        try {
            const first = silenceLines({ cwd: repo, hangsFile, reported: new Set() });
            const second = silenceLines({ cwd: repo, hangsFile, reported: new Set() });
            expect(fs.existsSync(hangsFile)).toBe(false);
            expect(first.join('\n')).not.toContain('hung before');
            expect(second.join('\n')).not.toContain('hung before');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('REMOTE-30: a stop with no more files left than there are workers records them', () => {
        const { dir, repo, hangsFile, names } = repoWith(30);
        try {
            const reported = new Set(names.slice(0, 30 - MAX_RUNNING_FILES));
            silenceLines({ cwd: repo, hangsFile, reported });
            const again = silenceLines({ cwd: repo, hangsFile, reported });
            expect(again.join('\n')).toContain(`${names[29]} hung before`);
            expect(MAX_RUNNING_FILES).toBeGreaterThan(0);
            expect(MAX_RUNNING_FILES).toBeLessThanOrEqual(MAX_NAMED_FILES);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('the hang record is written whole (REMOTE-30)', () => {
    it('REMOTE-30: it goes through a temporary file that is renamed, leaving only the record', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-hangs-'));
        try {
            const file = path.join(dir, 'hangs', 'repo.json');
            recordHangs(file, ['a.test.ts']);
            recordHangs(file, ['a.test.ts']);
            expect(fs.readdirSync(path.dirname(file))).toEqual(['repo.json']);
            expect(JSON.parse(fs.readFileSync(file, 'utf8')).files).toEqual({ 'a.test.ts': 2 });
            /* the rename is what makes it atomic: a write in place is one write call to the record itself */
            const source = fs.readFileSync(
                path.join(import.meta.dirname, '../tools/remote-check-silence.mjs'),
                'utf8',
            );
            expect(source).toContain('fs.renameSync(');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('runGroup with a silence limit', () => {
    const OUTPUT_THEN_QUIET = ['sh', '-c', 'echo " ✓ |node| a.test.ts (1 test) 5ms"; sleep 60'];

    /* a clock and a watch the test steps: each poll is 100 s of running time, or of pause. It stands
     * still until the check has printed: on a loaded machine a poll or two comes before its line */
    function stepped(out: readonly string[], pausedTicks: number, endAfter: number) {
        const state = { t: 0, ticks: 0, pausedAcc: 0 };
        const watchFor = () => ({
            tick() {
                if (out.length === 0) return;
                state.ticks++;
                state.t += 100_000;
                if (state.ticks <= pausedTicks) state.pausedAcc += 100_000;
            },
            isPaused: () => state.ticks <= pausedTicks,
            wasPaused: () => pausedTicks > 0,
            pausedMs: () => state.pausedAcc,
        });
        return { state, watchFor, abandoned: () => state.ticks >= endAfter };
    }
    const base = (out: string[]) => ({
        cwd: os.tmpdir(),
        env: { PATH: process.env.PATH },
        out: (c: string | Buffer) => void out.push(String(c)),
        budgetMs: 1e12,
        silenceMs: LIMIT,
    });

    it('REMOTE-29: stops a check silent past the limit, names the unreported files, ended "silence"', async () => {
        const out: string[] = [];
        const { state, watchFor, abandoned } = stepped(out, 0, 50);
        let seen: ReadonlySet<string> = new Set();
        const done = await runGroup(
            OUTPUT_THEN_QUIET,
            {
                ...base(out),
                watchFor,
                abandoned,
                onSilence: reported => {
                    seen = reported;
                    return ['test files not reported: b.test.ts'];
                },
            },
            { now: () => state.t, pollMs: 20 },
        );
        expect(done.ended).toBe('silence');
        expect(done.status).not.toBe(0);
        /* the first poll whose silence is past the limit: each poll is 100 s, the limit is 300 s */
        expect(state.ticks).toBe(Math.floor(LIMIT / 100_000) + 1);
        expect([...seen]).toEqual(['a.test.ts']);
        expect(out.join('')).toContain('remote check: test files not reported: b.test.ts');
        expect(out.join('')).toContain('stopping the check: no output');
    }, 30_000);

    it('REMOTE-29: once the check is being stopped, no poll ticks the watch again, however long it takes to end', async () => {
        const child = Object.assign(new EventEmitter(), {
            pid: 4242,
            stdout: new EventEmitter(),
            stderr: new EventEmitter(),
        });
        const signals: string[] = [];
        const state = { t: 0, ticks: 0 };
        let stoppedAtTick = -1;
        const out: string[] = [];
        const watchFor = () => ({
            tick() {
                state.ticks++;
                state.t += 100_000;
            },
            isPaused: () => false,
            wasPaused: () => false,
            pausedMs: () => 0,
        });
        const run = runGroup(
            ['fake'],
            { ...base(out), watchFor, abandoned: () => false },
            {
                now: () => state.t,
                pollMs: 5,
                graceMs: 60_000,
                spawn: () => child as never,
                kill: (_pid: number, signal: string) => {
                    signals.push(signal);
                    if (signal === 'SIGTERM') stoppedAtTick = state.ticks;
                },
            },
        );
        await vi.waitFor(() => expect(signals).toContain('SIGTERM'), { timeout: 10_000 });
        const tickedAtStop = stoppedAtTick;
        /* the child ignores SIGTERM for a while: many polls fall before it closes */
        await new Promise(resolve => setTimeout(resolve, 100));
        expect(state.ticks).toBe(tickedAtStop);
        expect(state.ticks).toBe(Math.floor(LIMIT / 100_000) + 1);
        child.emit('close', null, 'SIGTERM');
        const done = await run;
        expect(done.ended).toBe('silence');
    }, 30_000);

    /* a check that records its pid, says one file ended and goes quiet */
    const pidCommand = (pidFile: string) => [
        'sh',
        '-c',
        `echo $$ > ${pidFile}; echo " ✓ |node| a.test.ts (1 test) 5ms"; sleep 60`,
    ];
    const gone = (pidFile: string) => {
        const pid = Number(fs.readFileSync(pidFile, 'utf8'));
        try {
            process.kill(pid, 0);
            return false;
        } catch {
            return true;
        }
    };

    it('REMOTE-29: an error while naming the files is said as a line, and the stop stands with the check gone', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-silence-'));
        try {
            const pidFile = path.join(dir, 'pid');
            const out: string[] = [];
            const { state, watchFor, abandoned } = stepped(out, 0, 50);
            const done = await runGroup(
                pidCommand(pidFile),
                {
                    ...base(out),
                    watchFor,
                    abandoned,
                    onSilence: () => {
                        throw new Error('git ls-files exited 128');
                    },
                },
                { now: () => state.t, pollMs: 20 },
            );
            expect(done.ended).toBe('silence');
            expect(done.status).not.toBe(0);
            expect(out.join('')).toContain("couldn't name the files: git ls-files exited 128");
            expect(gone(pidFile)).toBe(true);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }, 30_000);

    it('REMOTE-30: a hang record that is not JSON does not stop the stop', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-silence-'));
        try {
            const repo = path.join(dir, 'repo');
            fs.mkdirSync(repo);
            execFileSync('git', ['init', '-q'], { cwd: repo });
            fs.writeFileSync(path.join(repo, 'b.test.ts'), '');
            execFileSync('git', ['add', 'b.test.ts'], { cwd: repo });
            const hangsFile = path.join(dir, 'hangs', 'repo.json');
            fs.mkdirSync(path.dirname(hangsFile));
            fs.writeFileSync(hangsFile, '{"version": 1, "files": {');
            const pidFile = path.join(dir, 'pid');
            const out: string[] = [];
            const { state, watchFor, abandoned } = stepped(out, 0, 50);
            const done = await runGroup(
                pidCommand(pidFile),
                {
                    ...base(out),
                    cwd: repo,
                    watchFor,
                    abandoned,
                    ...silenceOptions({ cwd: repo, hangsFile }),
                },
                { now: () => state.t, pollMs: 20 },
            );
            expect(done.ended).toBe('silence');
            expect(out.join('')).toContain("couldn't name the files");
            expect(gone(pidFile)).toBe(true);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }, 30_000);

    it('REMOTE-29: time paused for a game does not count: five paused polls, then four running ones stop it', async () => {
        const out: string[] = [];
        const { state, watchFor, abandoned } = stepped(out, 5, 50);
        const done = await runGroup(
            OUTPUT_THEN_QUIET,
            { ...base(out), watchFor, abandoned },
            { now: () => state.t, pollMs: 20 },
        );
        expect(done.ended).toBe('silence');
        expect(state.ticks).toBe(9);
    }, 30_000);

    it('REMOTE-29: a check that is paused the whole time is not stopped for silence', async () => {
        const out: string[] = [];
        const { state, watchFor, abandoned } = stepped(out, 20, 12);
        const done = await runGroup(
            OUTPUT_THEN_QUIET,
            { ...base(out), watchFor, abandoned },
            { now: () => state.t, pollMs: 20 },
        );
        expect(done.ended).toBe('the laptop closed the connection');
    }, 30_000);

    it('REMOTE-29: with no limit given a quiet check is left to its budget', async () => {
        const out: string[] = [];
        const { state, watchFor, abandoned } = stepped(out, 0, 8);
        const done = await runGroup(
            OUTPUT_THEN_QUIET,
            { ...base(out), silenceMs: undefined, watchFor, abandoned },
            { now: () => state.t, pollMs: 20 },
        );
        expect(done.ended).toBe('the laptop closed the connection');
    }, 30_000);
});

describe('what the runner makes of a silence stop', () => {
    it('REMOTE-29: a silent check that was paused before is not run once more', async () => {
        const calls: Array<readonly string[]> = [];
        const step = (command: readonly string[]) => {
            calls.push(command);
            return Promise.resolve({
                status: 143,
                signal: null,
                ended: 'silence',
                wasPaused: true,
                pausedMs: 5,
            });
        };
        const attempts = await checkOnceMoreAfterPause(
            step,
            { say: () => {}, abandoned: () => false, reset: () => undefined },
            ['yarn', 'check'],
        );
        expect(attempts).toHaveLength(1);
        expect(calls).toHaveLength(1);
    });

    it.each([
        ['the last attempt was silent', { attempts: [{ ended: 'silence' }] }, false, 'silence'],
        ['the lease lapsed', { attempts: [{ ended: 'silence' }] }, true, 'lease'],
        ['an ordinary failure', { attempts: [{ ended: undefined }] }, false, undefined],
        ['no attempts', { attempts: [] }, false, undefined],
    ])('REMOTE-29: the record says how it ended when %s', (_, result, lapsed, ended) => {
        expect(endedOf(result, lapsed)).toBe(ended);
    });
});
