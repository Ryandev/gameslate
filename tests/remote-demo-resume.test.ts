import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Progress } from '../tools/remote-check-resume.mjs';
import {
    judgeParts,
    resultRecord,
    resumeFrom,
    sealed,
    takeShots,
    takeUp,
    wholeRecord,
    writeRecord,
} from '../tools/remote-check-resume.mjs';
import { LAPTOP_CLOSED } from '../tools/remote-check-group.mjs';
import { parseRunnerArgs, runnerLayout, type RunArgs } from '../tools/remote-check-runner.mjs';
import { remoteDemo, type RemoteDemoDeps } from '../tools/remote-demo.mjs';
import { ASK_EVERY_MS, ENDING_WAIT_MS, NETWORK_WAIT_MS } from '../tools/remote-demo-resume.mjs';
import { sha256 } from '../tools/remote-check-demo.mjs';
import { SSH_FAILED } from '../tools/remote-check.mjs';
import { endedOf } from '../tools/remote-check-silence.mjs';

/*
 * A remote demo whose connection drops (docs/specs/remote-check.md, REMOTE-36 to 42), both sides: the
 * laptop's tool with fakes for ssh, git, WebKit and the clock, and a PC whose record of a run, and
 * whose word on going on from one and on what passed, are the runner's own code. The demo's side is
 * tests/demo-progress.test.ts.
 */

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const HEAD = 'a'.repeat(40);
const TREE = 'b'.repeat(40);
const COMMIT = 'c'.repeat(40);
const LOCK_TEXT = '{"plugins":[]}\n';
const YARN_LOCK =
    '"playwright-core@npm:1.0.0":\n  version: 1.0.0\n  resolution: "playwright-core@npm:1.0.0"\n';
const PARTS = ['the shell', 'doom', 'oot'];
const BUILD = 'd'.repeat(64);
const runName = (n: number) => String(n).repeat(16);

const progressOf = (passed: string[], more: Partial<Progress> = {}): Progress => ({
    ...{ build: BUILD, rebuilt: false, parts: PARTS, started: PARTS },
    passed: passed.map(name => ({ name, reach: [], checks: 3 })),
    ...{ failed: [], setAside: [] },
    ...more,
});

/* how one run on the PC goes: what its demo wrote down, how it ended there, and what ssh says here */
interface Script {
    ssh: number;
    status?: number;
    /* what ended the step on the PC; 'itself' when the demo ran to its end, 'signal' the PC restarting */
    by?: 'itself' | 'closed' | 'lease' | 'signal';
    /* undefined: cut off before its demo began */
    progress?: (kept: string[]) => Progress;
    /* the run never reached the PC */
    unheard?: boolean;
}
const passes: Script = {
    ssh: 0,
    status: 0,
    by: 'itself',
    progress: kept =>
        progressOf([], {
            passed: PARTS.map(name => ({
                name,
                reach: [],
                checks: 3,
                ...(kept.includes(name) ? { kept: true } : {}),
            })),
        }),
};
const cut = (...passed: string[]): Script => ({
    ssh: SSH_FAILED,
    status: 143,
    by: 'closed',
    progress: () => progressOf(passed),
});

/* what the PC records of `run` when it went as `script` says */
function recordOf(run: RunArgs, { status = 1, by = 'closed', progress }: Script): string {
    const wrote = progress?.((run.kept?.passed ?? []).map(p => p.name));
    const judged = status === 0 && judgeParts(run, wrote) !== undefined ? 1 : status;
    const ended = { itself: undefined, signal: undefined, closed: LAPTOP_CLOSED, lease: 'lease' }[
        by
    ];
    const attempt = { status: judged, signal: null, ended, pausedMs: 0 };
    return resultRecord(run, {
        ...{ status: judged, tree: TREE, demo: sha256(LOCK_TEXT), progress: wrote },
        attempts: progress === undefined ? [] : [attempt],
        ended: { itself: undefined, signal: 'closed', closed: 'closed', lease: 'lease' }[by],
    });
}

/* a laptop and a PC: `scripts` are the runs in order, `down(call)` whether an ssh call finds no network */
function twoSides(scripts: Script[], down: (call: string, clock: number) => boolean = () => false) {
    let clock = 0;
    let runs = 0;
    const calls: string[] = [];
    const records = new Map<string, string>();
    const given: { from?: string; kept: string[] }[] = [];
    const log: string[] = [];
    const stamps: string[] = [];
    const live = { webkits: 0, guards: 0 };
    const tokens: string[] = [];
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-resume-'));
    dirs.push(tmpDir);

    const layout = runnerLayout(tmpDir);
    const onPc = (words: readonly string[]): number => {
        const run = parseRunnerArgs(words);
        if (typeof run === 'string' || run.kind !== 'run') throw new Error(words.join(' '));
        const script = scripts[given.length];
        if (script === undefined) throw new Error('a run nobody planned');
        const refused = takeUp(layout, run, records.get(run.from ?? ''));
        if (refused !== undefined) {
            log.push(`PC: ${refused}`);
            return 1;
        }
        given.push({ from: run.from, kept: (run.kept?.passed ?? []).map(p => p.name) });
        if (!script.unheard) records.set(run.runId, recordOf(run, script));
        return script.ssh;
    };
    const answer = (words: readonly string[]): { status: number; stdout: string } => {
        const [kind = '', id = ''] = words;
        if (kind === 'prepare') return { status: 0, stdout: 'ready\n' };
        if (kind === 'socket') return { status: 0, stdout: `/home/user/sockets/${id}.sock\n` };
        if (kind === 'run') return { status: onPc(words), stdout: '' };
        const record = records.get(id);
        if (kind === 'cancel') return { status: 0, stdout: record ? 'finished\n' : 'marked\n' };
        return record ? { status: 0, stdout: record } : { status: 1, stdout: '' };
    };
    const deps: RemoteDemoDeps = {
        git: args => {
            const line = `git ${args.join(' ')}`;
            calls.push(`git ${args[0]}`);
            const ok = (stdout: string) => ({ status: 0, stdout, why: 'exit 0' });
            if (args[0] === 'push')
                return down(line, clock) ? { status: 128, stdout: '', why: 'exit 128' } : ok('');
            if (args[0] === 'write-tree') return ok(`${TREE}\n`);
            if (args[0] === 'commit-tree') return ok(`${COMMIT}\n`);
            if (args[0] === 'cat-file')
                return ok(line.endsWith('yarn.lock') ? YARN_LOCK : LOCK_TEXT);
            return ok(args.includes('HEAD') ? `${HEAD}\n` : '/none\n');
        },
        ssh: words => {
            calls.push(`ssh ${words[0]}`);
            const got = down(`ssh ${words.join(' ')}`, clock)
                ? { status: SSH_FAILED, stdout: '' }
                : answer(words);
            return { ...got, why: `exit ${got.status}` };
        },
        secretScan: () => ({ status: 0, stdout: '', why: 'exit 0' }),
        sshConfig: () => 'user user\n',
        playwright: '1.0.0',
        pushUrl: 'user@192.168.1.250:x.git',
        repo: 'x',
        runId: runName(1),
        token: '/first',
        nextRun: () => ({ runId: runName(2 + runs++), token: `/next${runs}` }),
        sleep: ms => {
            clock += ms;
            return Promise.resolve();
        },
        now: () => clock,
        guard: () => {
            live.guards++;
            return { done: () => void live.guards-- };
        },
        serveWebkit: token => {
            tokens.push(token);
            live.webkits++;
            return Promise.resolve({ socket: '/tmp/w.sock', close: () => void live.webkits-- });
        },
        localPlugins: [],
        scanPlugins: () => ({ status: 0, stdout: '', why: 'exit 0' }),
        fetchShots: runId => {
            calls.push('shots');
            if (down(`shots ${runId}`, clock)) throw new Error('tar exited 255');
            return 0;
        },
        writeStamp: hash => void stamps.push(hash),
        tmpDir,
        outDir: tmpDir,
        log: line => void log.push(line),
        fallback: () => {
            throw new Error('no demo here');
        },
    };
    return {
        ...{ deps, calls, records, given, log, stamps, live, tokens },
        clock: () => clock,
        said: () => log.join('\n'),
    };
}

/* the network goes at the first call `at` matches, and comes back `forMs` later */
function drop(at: RegExp, forMs = 60_000) {
    let from: number | undefined;
    return (call: string, clock: number) => {
        if (from === undefined && at.test(call)) from = clock;
        return from !== undefined && clock - from < forMs;
    };
}

describe('a remote demo whose connection drops', () => {
    it('REMOTE-36: goes on in a new run with the parts that had passed, and passes and stamps once all have', async () => {
        const pc = twoSides([cut('the shell', 'doom'), passes]);
        expect(await remoteDemo(pc.deps)).toEqual({ passed: true });
        expect(pc.given).toEqual([
            { from: undefined, kept: [] },
            { from: runName(1), kept: ['the shell', 'doom'] },
        ]);
        expect(pc.stamps).toEqual([sha256(LOCK_TEXT)]);
        expect(pc.live).toEqual({ webkits: 0, guards: 0 });
        /* REMOTE-12: one client each, so each run has a WebKit and a token of its own */
        expect(pc.tokens).toEqual(['/first', '/next1']);
        /* REMOTE-42 */
        expect(pc.said()).toContain('started again: oot');
    });

    it.each([
        ['as the tree is pushed', /^git push/, [passes]],
        ['as the socket is asked for', /^ssh socket/, [passes]],
        ['before the run reached the PC', /^never/, [{ ssh: SSH_FAILED, unheard: true }, passes]],
        [
            'while it waited, installed or built',
            /^never/,
            [{ ssh: SSH_FAILED, status: 1, by: 'closed' as const }, passes],
        ],
        ['in the middle of every part', /^never/, [cut(), passes]],
        ['between the parts and the verdict', /^never/, [cut(...PARTS), passes]],
        ['as it is cancelled', /^ssh cancel/, [cut('doom'), passes]],
        ['as its record is read', /^ssh result/, [cut('doom'), passes]],
        ['as the last record is read', /^ssh result 2/, [cut('doom'), passes]],
        ['as the pictures come back', /^shots/, [passes]],
    ])('REMOTE-36: a drop %s ends in a pass, with nothing left running', async (_, at, scripts) => {
        const pc = twoSides(scripts, drop(at));
        expect(await remoteDemo(pc.deps)).toEqual({ passed: true });
        expect(pc.given).toHaveLength(scripts.length);
        expect(pc.live).toEqual({ webkits: 0, guards: 0 });
        expect(pc.stamps).toHaveLength(1);
    });

    it.each([
        ['every part had passed and was kept', cut(...PARTS), PARTS],
        ['none had begun', { ssh: SSH_FAILED, status: 1, by: 'closed' as const }, []],
    ])(
        'REMOTE-42: cut off when %s, its last words say no part was under way',
        async (_, script, kept) => {
            const pc = twoSides([script, passes]);
            expect(await remoteDemo(pc.deps)).toEqual({ passed: true });
            expect(pc.given[1]).toEqual({ from: runName(1), kept: [...kept] });
            expect(pc.said()).toContain('(the connection closed); no part was under way');
            expect(pc.said()).not.toContain('started again');
        },
    );

    it('REMOTE-36: a run that had passed when only its last word was lost has passed, and is not run again', async () => {
        const pc = twoSides([{ ...passes, ssh: SSH_FAILED }]);
        expect(await remoteDemo(pc.deps)).toEqual({ passed: true });
        expect(pc.given).toHaveLength(1);
    });

    it('REMOTE-36: a lapsed lease is a lost connection too, though ssh gives the run its own status', async () => {
        const pc = twoSides([{ ...cut('doom'), ssh: 143, by: 'lease' }, passes]);
        expect(await remoteDemo(pc.deps)).toEqual({ passed: true });
        expect(pc.said()).toContain('the PC heard nothing from the laptop for 90 s');
    });

    it('REMOTE-36: a demo that failed with the connection up is never gone on from', async () => {
        const failed = (setAside: Progress['setAside']): Script => ({
            ...{ ssh: 1, status: 1, by: 'itself' },
            progress: () => progressOf(['doom'], { setAside }),
        });
        for (const setAside of [[], [{ part: 'oot', line: 'x' }]]) {
            const pc = twoSides([failed(setAside)]);
            expect((await remoteDemo(pc.deps)).passed).toBe(false);
            expect(pc.given).toHaveLength(1);
        }
    });

    it('REMOTE-37: a real failure before the drop fails the demo, naming it, and nothing is run again', async () => {
        const failed = [{ part: 'doom', line: '[doom] tabs were Map' }];
        const pc = twoSides([
            { ...cut('oot'), progress: () => progressOf(['the shell'], { failed }) },
        ]);
        expect(await remoteDemo(pc.deps)).toMatchObject({
            passed: false,
            reason: expect.stringContaining('[doom] tabs were Map'),
        });
        expect(pc.given).toHaveLength(1);
        expect(pc.stamps).toEqual([]);
    });

    it('REMOTE-37, REMOTE-42: a demo that ended by itself on failures set aside goes on, and its last words name them', async () => {
        const setAside = [{ part: 'oot', line: '[oot] ipad: Target closed' }];
        const pc = twoSides([
            {
                ...{ ssh: SSH_FAILED, status: 1, by: 'itself' },
                progress: () => progressOf(['doom', 'the shell'], { setAside }),
            },
            passes,
        ]);
        expect(await remoteDemo(pc.deps)).toEqual({ passed: true });
        expect(pc.said()).toContain('oot: [oot] ipad: Target closed');
        const last = JSON.parse(pc.records.get(runName(2)) ?? '{}');
        expect(last.restarts).toEqual([
            { run: runName(1), why: 'closed', again: ['oot'], setAside },
        ]);
    });

    it('REMOTE-37: a demo that ended by itself with nothing to say for it (a failed build) has failed', async () => {
        const pc = twoSides([
            { ssh: SSH_FAILED, status: 1, by: 'itself', progress: () => progressOf(['doom']) },
        ]);
        expect(await remoteDemo(pc.deps)).toMatchObject({
            passed: false,
            reason: expect.stringContaining('it had ended by itself'),
        });
    });

    it('REMOTE-36, REMOTE-37: the PC restarting: only whole passes are kept, and a check that had failed fails the demo, named', async () => {
        const restarted = (progress: Progress): Script => ({
            ...{ ssh: SSH_FAILED, status: 143, by: 'signal' as const },
            progress: () => progress,
        });
        const pc = twoSides([restarted(progressOf(['doom'])), passes], drop(/^ssh cancel/));
        expect(await remoteDemo(pc.deps)).toEqual({ passed: true });
        expect(pc.given[1]).toEqual({ from: runName(1), kept: ['doom'] });
        expect(pc.said()).toContain('started again: the shell, oot');
        const failed = [{ part: 'oot', line: '[oot] tabs were Map' }];
        const bad = twoSides([restarted(progressOf(['doom'], { failed }))]);
        expect(await remoteDemo(bad.deps)).toMatchObject({
            passed: false,
            reason: expect.stringContaining('[oot] tabs were Map'),
        });
        expect(bad.given).toHaveLength(1);
    });

    it.each([
        ['none', { 'ssh cancel': 'gone\n' }, () => undefined],
        ['half of one', {}, (whole: string) => whole.slice(0, -30)],
        ['a damaged one', {}, (whole: string) => whole.replace('"doom"', '"moon"')],
    ])(
        'REMOTE-39: the PC went down and left %s of its record: every part runs again, and the last words say so',
        async (_, told: { 'ssh cancel'?: string }, left) => {
            const pc = twoSides([cut('doom', 'oot'), passes]);
            const ssh = pc.deps.ssh;
            pc.deps.ssh = (words, options) => {
                if (words[0] === 'cancel') {
                    const text = left(pc.records.get(runName(1)) ?? '');
                    if (text === undefined) pc.records.delete(runName(1));
                    else pc.records.set(runName(1), text);
                    if (told['ssh cancel'])
                        return { status: 0, stdout: told['ssh cancel'], why: 'exit 0' };
                }
                return ssh(words, options);
            };
            expect(await remoteDemo(pc.deps)).toEqual({ passed: true });
            expect(pc.given[1]).toEqual({ from: runName(1), kept: [] });
            expect(pc.said()).toContain('no whole record of it: no part was kept, all ran again');
        },
    );

    it('REMOTE-41: goes on twice, keeping what each run passed, and not a third time', async () => {
        const kept = (...more: string[]): Script => ({
            ...cut(),
            progress: was => progressOf([...was, ...more]),
        });
        const good = twoSides([kept('doom'), kept('oot'), passes]);
        expect(await remoteDemo(good.deps)).toEqual({ passed: true });
        expect(good.given.map(g => g.kept)).toEqual([[], ['doom'], ['doom', 'oot']]);
        const pc = twoSides([cut(), cut(), cut(), passes]);
        expect(await remoteDemo(pc.deps)).toMatchObject({
            passed: false,
            reason: expect.stringContaining('after 2 resumes'),
        });
        expect(pc.given).toHaveLength(3);
        expect(pc.live).toEqual({ webkits: 0, guards: 0 });
    });

    it('REMOTE-41: what a run was given is not lost when it is cut off before its demo began', async () => {
        const building: Script = { ssh: SSH_FAILED, status: 1, by: 'closed' };
        const pc = twoSides([cut('doom'), building, passes]);
        expect(await remoteDemo(pc.deps)).toEqual({ passed: true });
        expect(pc.given.map(g => g.kept)).toEqual([[], ['doom'], ['doom']]);
    });

    it('REMOTE-41: waits ten minutes in all, over every drop, and no longer', async () => {
        const gone = twoSides([cut('doom')], drop(/^ssh run/, Infinity));
        expect(await remoteDemo(gone.deps)).toMatchObject({
            passed: false,
            reason: expect.stringContaining('did not answer in 10 min'),
        });
        expect(gone.clock()).toBe(NETWORK_WAIT_MS);
        /* six minutes, then six more: the second wait has four left */
        let downUntil = 0;
        const twice = twoSides([cut('doom'), cut('doom'), passes], (call, clock) => {
            if (call.startsWith('ssh cancel') && downUntil === 0) downUntil = clock + 6 * 60_000;
            if (call.startsWith('ssh cancel 2') || call.startsWith(`ssh cancel ${runName(2)}`))
                downUntil = Math.max(downUntil, clock + 6 * 60_000);
            return clock < downUntil;
        });
        expect((await remoteDemo(twice.deps)).passed).toBe(false);
        expect(twice.clock()).toBeLessThanOrEqual(NETWORK_WAIT_MS + 4 * ASK_EVERY_MS);
    });

    it('REMOTE-41: starts nothing while the cut-off run is still going on the PC', async () => {
        const pc = twoSides([cut('doom')]);
        const ssh = pc.deps.ssh;
        pc.deps.ssh = (words, options) =>
            words[0] === 'result'
                ? { status: 1, stdout: '', why: 'exit 1' }
                : words[0] === 'cancel'
                  ? { status: 0, stdout: 'signalled\n', why: 'exit 0' }
                  : ssh(words, options);
        expect(await remoteDemo(pc.deps)).toMatchObject({
            passed: false,
            reason: expect.stringContaining("the PC hasn't ended it yet"),
        });
        expect(pc.given).toHaveLength(1);
        expect(pc.clock()).toBeGreaterThan(ENDING_WAIT_MS);
    });

    it('REMOTE-41: a record read as it is being written is asked for again', async () => {
        const pc = twoSides([cut('doom'), passes]);
        const ssh = pc.deps.ssh;
        let reads = 0;
        pc.deps.ssh = (words, options) => {
            const got = ssh(words, options);
            /* the first read is whyLost's, the second the cut-off run's */
            const half = words[0] === 'result' && ++reads === 2;
            return half ? { ...got, stdout: got.stdout.slice(0, 20) } : got;
        };
        expect(await remoteDemo(pc.deps)).toEqual({ passed: true });
        expect(pc.given.map(g => g.kept)).toEqual([[], ['doom']]);
    });

    it('REMOTE-42: a PC whose runner is from before this fails the demo, naming the setup', async () => {
        const pc = twoSides([cut('doom')]);
        const ssh = pc.deps.ssh;
        pc.deps.ssh = (words, options) => {
            const got = ssh(words, options);
            if (words[0] !== 'result' || got.status !== 0) return got;
            const { restarts: _r, progress: _p, ended: _e, ...old } = JSON.parse(got.stdout);
            return { ...got, stdout: JSON.stringify(old) };
        };
        expect(await remoteDemo(pc.deps)).toMatchObject({
            passed: false,
            reason: expect.stringContaining('yarn runner:setup'),
        });
        expect(pc.given).toHaveLength(1);
    });
});

describe('what the PC lets a run go on from', () => {
    const args: RunArgs = {
        ...{ kind: 'run', repo: 'x', runId: runName(2), base: HEAD, commit: COMMIT, tree: TREE },
        ...{ commitPaths: '', job: 'demo', from: runName(1) },
    };
    const was = (change: Partial<RunArgs> = {}, status = 143) =>
        resultRecord(
            { ...args, runId: runName(1), from: undefined, ...change },
            {
                status,
                attempts: [{ status, signal: null, ended: LAPTOP_CLOSED, pausedMs: 0 }],
                progress: progressOf(['doom']),
                ended: 'closed',
            },
        );

    it('REMOTE-39: the same demo cut off, and nothing else', () => {
        expect(resumeFrom(args, was())).toMatchObject({
            kept: { build: BUILD, passed: [{ name: 'doom' }] },
        });
        expect(resumeFrom(args, was({}, 0))).toBe('it passed');
        const plugins = [{ id: 'ps3', files: [{ path: 'a.js', base64: 'YQ==' }] }];
        const others: Partial<RunArgs>[] = [
            { repo: 'y' },
            { base: TREE },
            { commit: TREE },
            { tree: HEAD },
            { job: 'demo-local' },
            { plugins },
        ];
        for (const change of others) expect(resumeFrom(args, was(change))).toMatch(/is not this/);
        const local: RunArgs = { ...args, job: 'demo-local', plugins };
        expect(typeof resumeFrom(local, was(local))).toBe('object');
        const other = [{ id: 'ps3', files: [{ path: 'a.js', base64: 'Yg==' }] }];
        expect(resumeFrom({ ...local, plugins: other }, was(local))).toMatch(/sent is not this/);
    });

    it('REMOTE-39: from a record that is missing, cut short, zeroed or changed nothing is kept, and all run again', () => {
        const whole = was();
        expect(wholeRecord(whole)).toMatchObject({ run: runName(1), status: 143 });
        const damaged = [
            undefined,
            '',
            'null',
            whole.slice(0, -40),
            whole.slice(0, 60) + '\0'.repeat(whole.length - 60),
            whole.replace('"doom"', '"moon"'),
        ];
        for (const text of damaged)
            expect(resumeFrom(args, text)).toEqual({
                kept: {},
                restarts: [{ run: runName(1), why: 'unrecorded', again: [], setAside: [] }],
            });
    });

    it('REMOTE-39: a record is put in place whole, over nothing half written', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-resume-'));
        dirs.push(dir);
        const file = path.join(dir, 'run.json');
        fs.writeFileSync(`${file}.part`, 'x'.repeat(9999));
        writeRecord(file, was());
        expect(wholeRecord(fs.readFileSync(file, 'utf8'))).toBeDefined();
        expect(fs.readdirSync(dir)).toEqual(['run.json']);
        expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    });

    it('REMOTE-39: a run the runner itself broke in, or one stopped for its budget, is not', () => {
        const record = wholeRecord(was());
        expect(
            resumeFrom(args, sealed({ ...record, attempts: [], broke: 'a bad file' })),
        ).toContain('a bad file');
        const attempts = [{ ended: 'it ran past its 7200 s budget' }];
        expect(resumeFrom(args, sealed({ ...record, attempts }))).toContain('ended by itself');
    });

    it('REMOTE-37: a demo stopped by a signal as its connection went (the PC restarting) was cut off; a failed or budget-stopped one was not', () => {
        const ended = (attempt: object, how: string | undefined, progress = progressOf(PARTS)) =>
            resumeFrom(
                args,
                sealed({ ...wholeRecord(was()), attempts: [attempt], ended: how, progress }),
            );
        expect(ended({ status: 143, signal: 'SIGTERM' }, 'closed')).toHaveProperty(
            'kept.passed.length',
            3,
        );
        expect(ended({ status: 129, signal: 'SIGHUP' }, 'closed')).toHaveProperty('kept');
        /* the connection still up; its own exit; out of memory; a limit of the runner's */
        expect(ended({ status: 143, signal: 'SIGTERM' }, undefined)).toContain('ended by itself');
        expect(ended({ status: 1 }, 'closed')).toContain('ended by itself');
        expect(ended({ status: 137, signal: 'SIGKILL' }, 'closed')).toContain('ended by itself');
        expect(ended({ status: 143, ended: 'silence' }, 'closed')).toContain('ended by itself');
        const failed = progressOf(PARTS, { failed: [{ line: '[doom] wrong' }] });
        expect(ended({ status: 143, signal: 'SIGTERM' }, 'closed', failed)).toContain(
            '[doom] wrong',
        );
    });

    it('REMOTE-41: the PC counts the resumes too', () => {
        const restart = { run: runName(3), why: 'closed' as const, again: [], setAside: [] };
        expect(resumeFrom(args, was({ restarts: [restart] }))).toHaveProperty('restarts.length', 2);
        expect(resumeFrom(args, was({ restarts: [restart, restart] }))).toContain('2 times');
    });

    it('REMOTE-39: the run named is a demo and a run id, never itself', () => {
        const words = ['run', 'x', runName(2), HEAD, COMMIT, TREE, 'Cg=='];
        expect(parseRunnerArgs([...words, 'demo', runName(1)])).toMatchObject({ from: runName(1) });
        expect(parseRunnerArgs([...words, 'demo'])).not.toHaveProperty('from');
        for (const bad of ['../x', runName(2), ''])
            expect(parseRunnerArgs([...words, 'demo', bad])).toMatch(/^usage/);
        expect(parseRunnerArgs([...words, 'check', runName(1)])).toMatch(/malformed/);
    });
});

describe("how a run's end is recorded", () => {
    it('REMOTE-36: a run that did not pass and whose laptop had gone says closed; a passed one, or a lapsed lease, does not', () => {
        expect(endedOf({ attempts: [], status: 1 }, false, true)).toBe('closed');
        expect(endedOf({ attempts: [], status: 0 }, false, true)).toBeUndefined();
        expect(endedOf({ attempts: [], status: 1 }, false, false)).toBeUndefined();
        expect(endedOf({ attempts: [], status: 1 }, true, true)).toBe('lease');
        expect(endedOf({ attempts: [{ ended: 'silence' }], status: 1 }, false, true)).toBe(
            'silence',
        );
    });

    it("REMOTE-36: the kept parts' pictures come along, under the new run's", () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-resume-'));
        dirs.push(root);
        const layout = runnerLayout(root);
        takeShots(layout, { runId: runName(2), from: runName(1) });
        fs.mkdirSync(layout.shots(runName(1)), { recursive: true });
        fs.writeFileSync(path.join(layout.shots(runName(1)), 'demo-doom-map.png'), 'x');
        takeShots(layout, { runId: runName(2), from: runName(1) });
        expect(fs.readdirSync(layout.shots(runName(2)))).toEqual(['demo-doom-map.png']);
    });
});

describe('what an exit 0 of the demo is worth', () => {
    const kept = { build: BUILD, passed: [{ name: 'doom', reach: [], checks: 3 }] };
    const whole = progressOf(PARTS);
    const tookDoom = progressOf([], {
        passed: PARTS.map(name => ({ name, reach: [], checks: 3, kept: name === 'doom' })),
    });

    it('REMOTE-42: a pass, when every part has one', () => {
        expect(judgeParts({}, whole)).toBeUndefined();
        expect(judgeParts({ kept }, whole)).toBeUndefined();
        expect(judgeParts({ kept }, tookDoom)).toBeUndefined();
        /* a tree from before parts were written down, run whole */
        expect(judgeParts({}, undefined)).toBeUndefined();
    });

    it.each([
        ['a part has no pass', { kept }, progressOf(['doom', 'oot']), 'no whole pass of the shell'],
        ['it names no parts', {}, progressOf([], { parts: [] }), 'no whole pass'],
        [
            'it wrote a failure down',
            {},
            progressOf(PARTS, { failed: [{ line: 'x' }] }),
            'wrote down a failure: x',
        ],
        [
            'it set a failure aside',
            {},
            progressOf(PARTS, { setAside: [{ line: 'y' }] }),
            'wrote down a failure: y',
        ],
        ['it kept a part it was not given', {}, tookDoom, 'had not passed before'],
        [
            'it kept a part of another build',
            { kept: { ...kept, build: 'e'.repeat(64) } },
            tookDoom,
            'from another build',
        ],
        [
            'it went on from another and says nothing',
            { restarts: [{ run: runName(1), why: 'closed' as const, again: [], setAside: [] }] },
            undefined,
            "doesn't say which parts",
        ],
    ])('REMOTE-42: no pass, when %s', (_, args, progress, why) => {
        expect(judgeParts(args, progress)).toContain(why);
    });
});
