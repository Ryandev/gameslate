import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    checkAndCommit,
    parseArgs,
    readCommitTree,
    readHead,
    type Check,
} from '../tools/check-and-commit.mjs';
import {
    SSH_FAILED,
    SSH_OPTIONS,
    ran,
    remoteCheck,
    remoteCheckFromEnv,
    repoName,
    runRef,
    type RemoteDeps,
} from '../tools/remote-check.mjs';

/*
 * The same file is the core's `tests/remote-check.test.ts` and the plugin template's
 * `plugin/remote-check.test.ts`; the template test fails when they differ. No real PC: the
 * "PC" is a bare repo in a temporary folder, and its runner a fake that reads what was pushed.
 */

const RUN = '0123456789abcdef';
const ranHere = ran;
const TREE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const COMMIT = 'c'.repeat(40);

/* a laptop with fake ssh and git: each answers from `answers` by the command it starts with */
function laptop(answers: Record<string, { status: number; stdout?: string }> = {}, repo = 'x') {
    const calls: string[] = [];
    const answer = (line: string) => {
        const found = Object.entries(answers).find(([start]) => line.startsWith(start))?.[1];
        const status = found?.status ?? 0;
        return { status, stdout: found?.stdout ?? '', why: `exit ${status}` };
    };
    const local: string[] = [];
    const fallback: Check = ({ paths }) => {
        local.push(paths.join(' '));
        return { passed: true };
    };
    const logs: string[] = [];
    const events: string[] = [];
    const deps: RemoteDeps = {
        guard: runId => {
            events.push(`guard ${runId}`);
            return { done: () => void events.push('done') };
        },
        ssh: args => {
            const line = `ssh ${args.join(' ')}`;
            calls.push(line);
            if (args[0] === 'run') events.push('run');
            const defaults: Record<string, string> = {
                prepare: 'ready\n',
                result: JSON.stringify({ run: RUN, tree: TREE, status: 0 }),
            };
            const got = answer(line);
            return { ...got, stdout: got.stdout || (defaults[args[0] ?? ''] ?? '') };
        },
        git: args => {
            const line = `git ${args.join(' ')}`;
            calls.push(line);
            const got = answer(line);
            return {
                ...got,
                stdout: got.stdout || (args[0] === 'commit-tree' ? `${COMMIT}\n` : ''),
            };
        },
        secretScan: range => {
            const line = `scan ${range}`;
            calls.push(line);
            return answer(line);
        },
        pushUrl: 'user@192.168.1.250:mabel-runner/repos/x.git',
        repo,
        runId: RUN,
        log: line => void logs.push(line),
        pause: ms => void events.push(`pause ${ms}`),
        fallback,
    };
    return { calls, deps, events, local, logs };
}

const target = { paths: ['a.ts'], tree: TREE, head: HEAD };

describe('remoteCheck', () => {
    it('REMOTE-02: passes only when the run exits 0 and the PC records that tree as passed', () => {
        const { calls, deps } = laptop();
        expect(remoteCheck(deps)(target)).toEqual({ passed: true });
        expect(calls).toEqual([
            'ssh prepare x',
            `git commit-tree ${TREE} -p ${HEAD} -m check-and-commit --remote`,
            `scan ${HEAD}..${COMMIT}`,
            `git push --no-verify --quiet user@192.168.1.250:mabel-runner/repos/x.git ${COMMIT}:${runRef(RUN)}`,
            `ssh run x ${RUN} ${HEAD} ${COMMIT} ${TREE} ${Buffer.from('a.ts').toString('base64')}`,
            `ssh result ${RUN}`,
        ]);
    });

    it('REMOTE-46: asks again for the record when the connection drops, and passes on the record alone', () => {
        const { deps, events } = laptop();
        const ssh = deps.ssh.bind(deps);
        let drops = 2;
        deps.ssh = (args, options) => {
            if (args[0] !== 'result' || drops === 0) return ssh(args, options);
            drops -= 1;
            return { status: SSH_FAILED, stdout: '', why: 'exit 255' };
        };
        expect(remoteCheck(deps)(target)).toEqual({ passed: true });
        expect(events.filter(event => event.startsWith('pause'))).toEqual([
            'pause 15000',
            'pause 15000',
        ]);
    });

    it('REMOTE-46: a connection that stays down commits nothing, and an answer is never asked twice', () => {
        const asks = (stdout: string, status: number) => {
            const { calls, deps } = laptop({ 'ssh result': { status, stdout } });
            const verdict = remoteCheck(deps)(target);
            return [verdict.passed, calls.filter(call => call.startsWith('ssh result')).length];
        };
        expect(asks('', SSH_FAILED)).toEqual([false, 4]);
        expect(asks('', 1)).toEqual([false, 1]);
        expect(asks(JSON.stringify({ tree: TREE, status: 1 }), 0)).toEqual([false, 1]);
    });

    it.each([
        ['the check was stopped', { 'ssh run': { status: 143 } }],
        ['the connection came back dead', { 'ssh run': { status: SSH_FAILED } }],
    ])(
        'REMOTE-27: says the PC heard nothing and to run it again, not a failing check, when %s after a lapsed lease',
        (_, answers) => {
            const { deps, local } = laptop({
                ...answers,
                'ssh result': {
                    status: 0,
                    stdout: JSON.stringify({ tree: TREE, status: 143, ended: 'lease' }),
                },
            });
            const verdict = remoteCheck(deps)(target);
            expect(verdict.passed).toBe(false);
            const reason = verdict.passed === false ? verdict.reason : '';
            expect(reason).toContain('heard nothing from this laptop for 90 s');
            expect(reason).toContain('run it again');
            expect(reason).toContain('nothing committed');
            expect(reason).not.toContain('exit 143');
            expect(local).toEqual([]);
        },
    );

    it('REMOTE-29: says "stopped: no output" and to run it again, not a failing check, after a silence stop', () => {
        const { deps, local } = laptop({
            'ssh run': { status: 143 },
            'ssh result': {
                status: 0,
                stdout: JSON.stringify({ tree: TREE, status: 143, ended: 'silence' }),
            },
        });
        const verdict = remoteCheck(deps)(target);
        expect(verdict.passed).toBe(false);
        const reason = verdict.passed === false ? verdict.reason : '';
        expect(reason).toContain('stopped: no output');
        expect(reason).toContain('not a test failure');
        expect(reason).toContain('run it again');
        expect(reason).toContain('nothing committed');
        expect(reason).not.toContain('exit 143');
        expect(local).toEqual([]);
    });

    it('REMOTE-27: a failed run whose record says nothing of a lease reads as before', () => {
        const { deps } = laptop({
            'ssh run': { status: 143 },
            'ssh result': { status: 0, stdout: JSON.stringify({ tree: TREE, status: 143 }) },
        });
        const verdict = remoteCheck(deps)(target);
        expect(verdict.passed === false && verdict.reason).toContain('(exit 143)');
    });

    it.each([
        [
            'the check fails there',
            { 'ssh run': { status: 1 } },
            'the check on the gaming PC failed (exit 1)',
        ],
        [
            'the connection fails during the check',
            { 'ssh run': { status: SSH_FAILED } },
            'the connection to the PC failed during the check',
        ],
        [
            'the record says it failed',
            { 'ssh result': { status: 0, stdout: JSON.stringify({ tree: TREE, status: 1 }) } },
            "doesn't say tree aaaaaaaa passed",
        ],
        [
            'the record names another tree',
            {
                'ssh result': {
                    status: 0,
                    stdout: JSON.stringify({ tree: 'd'.repeat(40), status: 0 }),
                },
            },
            "doesn't say tree aaaaaaaa passed",
        ],
        [
            'there is no record',
            { 'ssh result': { status: 1, stdout: ' ' } },
            "doesn't say tree aaaaaaaa passed",
        ],
        [
            'the record is not JSON',
            { 'ssh result': { status: 0, stdout: 'ok' } },
            "doesn't say tree",
        ],
        ['the push fails', { 'git push': { status: 128 } }, 'git push to the PC failed (exit 128)'],
        [
            'the record exists but the result command failed',
            { 'ssh result': { status: 1, stdout: JSON.stringify({ tree: TREE, status: 0 }) } },
            "doesn't say tree aaaaaaaa passed",
        ],
        [
            'the commit object fails',
            { 'git commit-tree': { status: 128 } },
            'git commit-tree failed (exit 128)',
        ],
    ])('REMOTE-02: fails, and runs nothing here, when %s', (_, answers, reason) => {
        const { deps, local } = laptop(answers);
        const verdict = remoteCheck(deps)(target);
        expect(verdict.passed).toBe(false);
        expect(verdict.passed === false && verdict.reason).toContain(reason);
        expect(verdict.passed === false && verdict.reason).toContain('nothing committed');
        expect(local).toEqual([]);
    });

    it("REMOTE-03: checks here instead, and says so, when the PC isn't reachable", () => {
        const { calls, deps, local, logs } = laptop({ 'ssh prepare': { status: SSH_FAILED } });
        expect(remoteCheck(deps)(target)).toEqual({ passed: true });
        expect(local).toEqual(['a.ts']);
        expect(calls).toEqual(['ssh prepare x', 'ssh prepare x', 'ssh prepare x']);
        expect(logs.join('\n')).toContain(
            'ssh to the gaming PC failed (255, above) on all 3 tries: checking here instead',
        );
    });

    it('REMOTE-47: one failed ssh at the start is asked again, 5 s later, and the check goes on at the PC', () => {
        const { calls, deps, events, local, logs } = laptop();
        const ssh = deps.ssh.bind(deps);
        let drops = 1;
        deps.ssh = (args, options) => {
            if (args[0] !== 'prepare' || drops === 0) return ssh(args, options);
            drops -= 1;
            return { status: SSH_FAILED, stdout: '', why: 'exit 255' };
        };
        expect(remoteCheck(deps)(target)).toEqual({ passed: true });
        expect(local).toEqual([]);
        expect(events.filter(event => event.startsWith('pause'))).toEqual(['pause 5000']);
        expect(calls.filter(call => call.startsWith('ssh prepare'))).toEqual(['ssh prepare x']);
        expect(logs.join('\n')).toContain(
            'ssh to the gaming PC failed (255, above): trying again in 5 s (try 2 of 3)',
        );
    });

    it('REMOTE-47: a runner that answers at once is asked once, and one that is not set up is never asked again', () => {
        const { calls, deps, events } = laptop({ 'ssh prepare': { status: 127, stdout: ' ' } });
        remoteCheck(deps)(target);
        expect(calls).toEqual(['ssh prepare x']);
        expect(events.filter(event => event.startsWith('pause'))).toEqual([]);
    });

    it("REMOTE-03: refuses, without checking here, when the PC answers but its runner isn't set up", () => {
        const { calls, deps, local } = laptop({ 'ssh prepare': { status: 127, stdout: ' ' } });
        const verdict = remoteCheck(deps)(target);
        expect(verdict.passed === false && verdict.reason).toContain('yarn runner:setup');
        expect(local).toEqual([]);
        expect(calls).toEqual(['ssh prepare x']);
    });

    it('REMOTE-03: checks here when there is no HEAD to send (a first commit)', () => {
        const { calls, deps, local } = laptop();
        expect(remoteCheck(deps)({ ...target, head: undefined })).toEqual({ passed: true });
        expect(local).toEqual(['a.ts']);
        expect(calls).toEqual([]);
    });

    it("REMOTE-04: never puts a path's own text on the PC's command line", () => {
        const { calls, deps } = laptop();
        const paths = ['a b.ts', "it's; rm -rf ~.ts", '$(x).ts'];
        remoteCheck(deps)({ ...target, paths });
        const run = calls.find(c => c.startsWith('ssh run'));
        expect(run?.split(' ').pop()).toBe(Buffer.from(paths.join('\n')).toString('base64'));
        expect(calls.join('\n')).not.toContain('rm -rf');
    });
});

describe('stopping a run (REMOTE-17)', () => {
    it.each([
        ['passes', {}],
        ['fails', { 'ssh run': { status: 1 } }],
        ['loses the connection', { 'ssh run': { status: SSH_FAILED } }],
    ])(
        'REMOTE-17: the watchdog starts before the PC run and is told it is done when it %s',
        (_, answers) => {
            const { deps, events } = laptop(answers);
            remoteCheck(deps)(target);
            expect(events).toEqual([`guard ${RUN}`, 'run', 'done']);
        },
    );

    it('REMOTE-17: is told done even when the run throws, so a finished run is never cancelled', () => {
        const { deps, events } = laptop();
        const throwing: RemoteDeps = {
            ...deps,
            ssh: (args, options) => {
                if (args[0] === 'run') throw new Error('boom');
                return deps.ssh(args, options);
            },
        };
        expect(() => remoteCheck(throwing)(target)).toThrow('boom');
        expect(events.at(-1)).toBe('done');
    });

    it('REMOTE-17: starts no watchdog when nothing is sent to the PC', () => {
        const { deps, events } = laptop({ 'ssh prepare': { status: SSH_FAILED } });
        remoteCheck(deps)(target);
        /* the asks for the runner pause between tries; nothing else happens, and no watchdog starts */
        expect(events).toEqual(['pause 5000', 'pause 5000']);
    });

    it('REMOTE-17: the real watchdog is its own detached process, given the PC and run, and told done once', () => {
        const { calls, spawn, restore } = fakeStop();
        try {
            const check = remoteCheckFromEnv(() => ({ passed: false, reason: 'local' }), {
                spawn: spawn.sync,
                spawnWatch: spawn.watch,
                envFile: '/home/user/none/.env.local',
            });
            expect(check(target)).toEqual({ passed: true });
        } finally {
            restore();
        }
        expect(calls.watch).toHaveLength(1);
        const [watch] = calls.watch;
        expect(watch?.options.detached).toBe(true);
        expect(watch?.options.stdio?.[0]).toBe('pipe');
        expect(watch?.args.slice(1)).toEqual([
            'user@192.168.1.250',
            'mabel-runner/bin/gs-check',
            calls.runId,
        ]);
        expect(calls.written).toEqual(['done\n']);
    });
});

/* a machine whose watchdog is a fake child: what it was started with and what it was told */
function fakeStop() {
    const calls = {
        watch: [] as Array<{
            cmd: string;
            args: readonly string[];
            options: { detached?: boolean; stdio?: readonly unknown[] };
        }>,
        written: [] as string[],
        runId: '',
    };
    const sync = (cmd: string, args: readonly string[]) => {
        const line = [cmd, ...args].join(' ');
        const out = (stdout: string) => ({ status: 0, stdout });
        if (line.includes('--git-common-dir')) return out('/home/user/none/.git\n');
        if (line.includes('get-url')) return out('git@github.com:mabelguide/mabelguide-n64.git\n');
        if (line.includes('--show-toplevel')) return out('/home/user/wt\n');
        if (line.includes(' prepare ')) return out('ready\n');
        if (cmd === 'git' && args[0] === 'commit-tree') return out(`${COMMIT}\n`);
        if (line.includes(' result ')) return out(JSON.stringify({ tree: TREE, status: 0 }));
        if (line.includes(' run ')) calls.runId = args[args.indexOf('run') + 2] ?? '';
        return out('');
    };
    const watch = (
        cmd: string,
        args: readonly string[],
        options: { detached?: boolean; stdio?: readonly unknown[] },
    ) => {
        calls.watch.push({ cmd, args, options });
        return {
            unref: () => undefined,
            on: () => undefined,
            stdin: {
                unref: () => undefined,
                on: () => undefined,
                end: (text: string) => void calls.written.push(text),
            },
        };
    };
    const before = process.env.MABEL_PC;
    process.env.MABEL_PC = 'user@192.168.1.250';
    const restore = () => {
        if (before === undefined) delete process.env.MABEL_PC;
        else process.env.MABEL_PC = before;
    };
    return { calls, spawn: { sync, watch }, restore };
}

describe('remoteCheck before anything leaves', () => {
    it('REMOTE-04: sends nothing when an argument would reach the shell as more than a word', () => {
        const { calls, deps } = laptop({}, 'x;rm');
        const verdict = remoteCheck(deps)(target);
        expect(verdict.passed === false && verdict.reason).toContain("won't send");
        expect(calls).toEqual([]);
    });

    it("REMOTE-01: sends nothing when the hook's secret check refuses the change", () => {
        const { calls, deps } = laptop({ scan: { status: 1 } });
        const verdict = remoteCheck(deps)(target);
        expect(verdict.passed === false && verdict.reason).toContain(
            'nothing sent, nothing committed',
        );
        expect(calls.some(c => c.startsWith('git push') || c.startsWith('ssh run'))).toBe(false);
    });

    it('says when the check passed only on its second run, after a pause', () => {
        const record = {
            run: RUN,
            tree: TREE,
            status: 0,
            attempts: [{ status: 1 }, { status: 0 }],
        };
        const { deps, logs } = laptop({
            'ssh result': { status: 0, stdout: JSON.stringify(record) },
        });
        expect(remoteCheck(deps)(target)).toEqual({ passed: true });
        expect(logs.join('\n')).toContain('passed on its second run, after a pause');
    });
});

describe('ran', () => {
    it.each([
        [
            { status: 0, stdout: 'x' },
            { status: 0, stdout: 'x', why: 'exit 0' },
        ],
        [{ status: 255 }, { status: 255, stdout: '', why: 'exit 255' }],
        [
            { status: null, signal: 'SIGTERM' as const },
            { status: -1, stdout: '', why: 'killed by SIGTERM' },
        ],
        [
            { status: null, error: new Error('spawn ssh ENOENT') },
            { status: -1, stdout: '', why: "couldn't start: spawn ssh ENOENT" },
        ],
    ])('reads %j as %j: never a made-up exit status', (r, expected) => {
        expect(ran(r)).toEqual(expected);
    });
});

describe('remoteCheckFromEnv', () => {
    /* never this machine's own .env.local, which may name the real PC */
    const NO_FILE = '/home/user/none/.env.local';
    function fakeMachine(pc: string | undefined) {
        const calls: Array<{ cmd: string; args: readonly string[]; env?: NodeJS.ProcessEnv }> = [];
        const spawn = (cmd: string, args: readonly string[], options: SpawnSyncOptions) => {
            calls.push({ cmd, args, env: options.env });
            const line = [cmd, ...args].join(' ');
            const out = (stdout: string) => ({ status: 0, stdout });
            if (line.includes('--git-common-dir')) return out('/home/user/none/.git\n');
            if (line.includes('get-url'))
                return out('git@github.com:mabelguide/mabelguide-n64.git\n');
            if (line.includes('--show-toplevel')) return out('/home/user/wt\n');
            if (line.includes(' prepare ')) return out('ready\n');
            if (cmd === 'git' && args[0] === 'commit-tree') return out(`${COMMIT}\n`);
            if (line.includes(' result ')) return out(JSON.stringify({ tree: TREE, status: 0 }));
            return out('');
        };
        const before = process.env.MABEL_PC;
        if (pc === undefined) delete process.env.MABEL_PC;
        else process.env.MABEL_PC = pc;
        const restore = () => {
            if (before === undefined) delete process.env.MABEL_PC;
            else process.env.MABEL_PC = before;
        };
        return { calls, spawn, restore };
    }

    it('REMOTE-02: reaches the PC only through ssh with no prompts, no forwarding and a keep-alive', () => {
        const { calls, spawn, restore } = fakeMachine('user@192.168.1.250');
        try {
            const check = remoteCheckFromEnv(() => ({ passed: false, reason: 'local' }), {
                spawn,
                spawnWatch: fakeStop().spawn.watch,
                envFile: NO_FILE,
            });
            expect(check(target)).toEqual({ passed: true });
        } finally {
            restore();
        }
        const sshes = calls.filter(c => c.cmd === 'ssh');
        expect(
            sshes.map(c => c.args.slice(SSH_OPTIONS.length + 2, SSH_OPTIONS.length + 3)[0]),
        ).toEqual(['prepare', 'run', 'result']);
        for (const c of sshes) {
            expect(c.args.slice(0, SSH_OPTIONS.length)).toEqual(SSH_OPTIONS);
            expect(c.args.slice(SSH_OPTIONS.length, SSH_OPTIONS.length + 2)).toEqual([
                'user@192.168.1.250',
                'mabel-runner/bin/gs-check',
            ]);
        }
        for (const option of ['BatchMode=yes', 'ServerAliveInterval=15', 'ClearAllForwardings=yes'])
            expect(SSH_OPTIONS).toContain(option);
        expect(SSH_OPTIONS).toContain('-a');
        const push = calls.find(c => c.cmd === 'git' && c.args[0] === 'push');
        expect(push?.args).toContain('user@192.168.1.250:mabel-runner/repos/mabelguide-n64.git');
        expect(push?.env?.GIT_SSH_COMMAND).toBe(['ssh', ...SSH_OPTIONS].join(' '));
        const scan = calls.find(c => c.cmd === 'sh');
        expect(scan?.args.slice(1)).toEqual(['range', `${HEAD}..${COMMIT}`]);
        expect(scan?.args[0]).toMatch(/tools\/secret-check\.sh$/);
    });

    it('stops before checking anything when no PC is named', () => {
        const { spawn, restore } = fakeMachine(undefined);
        try {
            expect(() =>
                remoteCheckFromEnv(() => ({ passed: true }), { spawn, envFile: NO_FILE }),
            ).toThrow(/needs MABEL_PC/);
        } finally {
            restore();
        }
    });
});

describe('repoName', () => {
    it.each([
        ['git@github.com:mabelguide/mabelguide-n64.git', '/home/user/wt', 'mabelguide-n64'],
        ['https://github.com/mabelguide/mabelguide.git', '/home/user/wt', 'mabelguide'],
        ['https://github.com/Ryandev/Game_Slate/', '/home/user/wt', 'game-slate'],
        ['', '/home/user/mabelguide-wt-x', 'mabelguide-wt-x'],
    ])('names %j (top level %j) %j', (url, top, name) => {
        expect(repoName(url, top)).toBe(name);
    });
});

describe('parseArgs --remote', () => {
    it('takes --remote anywhere before or among the paths, and never as a path', () => {
        expect(parseArgs(['--remote', '-m', 'x(y): z', 'a.ts'])).toEqual({
            message: 'x(y): z',
            paths: ['a.ts'],
            remote: true,
        });
        expect(parseArgs(['-m', 'x(y): z', 'a.ts', '--remote'])).toEqual({
            message: 'x(y): z',
            paths: ['a.ts'],
            remote: true,
        });
        expect(parseArgs(['-m', 'x(y): z', 'a.ts'])).toMatchObject({ remote: false });
    });
});

describe('the tree sent is the tree committed', () => {
    const dirs: string[] = [];
    afterEach(() => {
        for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
    });
    /* a pre-commit hook sets GIT_DIR and friends to the outer repo: drop them all */
    const outsideGit = (env: NodeJS.ProcessEnv, keep: string[] = []) =>
        Object.fromEntries(
            Object.entries(env).filter(([k]) => !k.startsWith('GIT_') || keep.includes(k)),
        );
    /* the tools under test pass our own environment on (hook's GIT_* too): only the throwaway
       index they set themselves (readCommitTree) is theirs to keep */
    const ownIndex = (env: NodeJS.ProcessEnv = {}) =>
        env.GIT_INDEX_FILE !== process.env.GIT_INDEX_FILE ? ['GIT_INDEX_FILE'] : [];
    const tmp = (name: string) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), `gs-remote-${name}-`));
        dirs.push(dir);
        return dir;
    };

    function setup() {
        const dir = tmp('laptop');
        const pc = tmp('pc');
        const env = {
            ...outsideGit(process.env),
            GIT_AUTHOR_NAME: 'T',
            GIT_AUTHOR_EMAIL: 't@example.com',
            GIT_COMMITTER_NAME: 'T',
            GIT_COMMITTER_EMAIL: 't@example.com',
            GIT_CONFIG_GLOBAL: '/dev/null',
        };
        const git = (args: readonly string[], cwd = dir, extra: NodeJS.ProcessEnv = {}) => {
            const r = spawnSync('git', args, { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
            return {
                status: r.status ?? 1,
                stdout: String(r.stdout ?? ''),
                why: `exit ${r.status}`,
            };
        };
        const spawn = (cmd: string, args: readonly string[], options: SpawnSyncOptions) =>
            spawnSync(cmd, args, {
                ...options,
                cwd: dir,
                env: {
                    ...env,
                    ...outsideGit(options.env ?? {}, ownIndex(options.env ?? {})),
                },
            });
        git(['init', '-q', '-b', 'main']);
        git(['init', '-q', '--bare'], pc);
        const write = (file: string, text: string) => fs.writeFileSync(path.join(dir, file), text);
        write('kept.txt', 'kept\n');
        write('named.txt', 'old\n');
        write('staged-unnamed.txt', 'old\n');
        git(['add', '.']);
        git(['commit', '-q', '-m', 'base']);
        write('named.txt', 'new\n');
        git(['add', 'named.txt']);
        write('new-named.txt', 'new\n');
        write('staged-unnamed.txt', 'staged\n');
        git(['add', 'staged-unnamed.txt']);
        write('untracked.txt', 'secret\n');
        return { dir, pc, git, spawn };
    }

    function sendsHeadPlusNamedPaths() {
        const { pc, git, spawn } = setup();
        const sent: string[] = [];
        const deps: RemoteDeps = {
            guard: () => ({ done: () => {} }),
            ssh: args => {
                if (args[0] === 'prepare') return { status: 0, why: 'exit 0', stdout: 'ready\n' };
                const tree = git(['rev-parse', `${runRef(RUN)}^{tree}`], pc).stdout.trim();
                if (args[0] === 'run') {
                    sent.push(
                        ...git(['ls-tree', '-r', '--name-only', tree], pc)
                            .stdout.split('\n')
                            .filter(Boolean),
                    );
                    /* the runner is told the tree it must find in what was pushed */
                    expect(args[5]).toBe(tree);
                    return { status: 0, why: 'exit 0', stdout: '' };
                }
                return {
                    status: 0,
                    why: 'exit 0',
                    stdout: JSON.stringify({ run: RUN, tree, status: 0 }),
                };
            },
            git: args => git(args),
            secretScan: range => {
                const script = fileURLToPath(new URL('../tools/secret-check.sh', import.meta.url));
                return ranHere(spawn('sh', [script, 'range', range], { stdio: 'ignore' }));
            },
            pushUrl: pc,
            repo: 'x',
            runId: RUN,
            log: () => {},
            pause: () => {},
            fallback: () => ({ passed: false, reason: 'checked here' }),
        };
        const run = (cmd: string, args: readonly string[], env: Record<string, string> = {}) =>
            spawn(cmd, args, { env, stdio: 'ignore' }).status ?? 1;
        const paths = ['named.txt', 'new-named.txt'];
        const result = checkAndCommit(
            { message: 'test(x): y', paths, check: remoteCheck(deps) },
            run,
            {
                readTree: (p, base) => readCommitTree(p, spawn, base),
                readHead: () => readHead(spawn),
            },
            () => true,
        );
        expect(result).toEqual({ committed: true });
        expect(sent.sort()).toEqual([
            'kept.txt',
            'named.txt',
            'new-named.txt',
            'staged-unnamed.txt',
        ]);
        const pushedTree = git(['rev-parse', `${runRef(RUN)}^{tree}`], pc).stdout.trim();
        expect(git(['rev-parse', 'HEAD^{tree}']).stdout.trim()).toBe(pushedTree);
        /* the staged-but-unnamed file went as HEAD had it, not as staged */
        expect(git(['show', `${runRef(RUN)}:staged-unnamed.txt`], pc).stdout).toBe('old\n');
        expect(git(['show', `${runRef(RUN)}:named.txt`], pc).stdout).toBe('new\n');
        return result;
    }

    it('REMOTE-01: sends HEAD plus the named paths: not an untracked file, nor a staged one left unnamed', () => {
        expect(sendsHeadPlusNamedPaths()).toEqual({ committed: true });
    });

    it("REMOTE-01: the same when the hook's GIT_DIR, GIT_INDEX_FILE and GIT_WORK_TREE name another repo (a merge commit in a linked worktree)", () => {
        const bogus = path.join(os.tmpdir(), 'gs-remote-no-such-repo');
        vi.stubEnv('GIT_DIR', path.join(bogus, '.git'));
        vi.stubEnv('GIT_INDEX_FILE', path.join(bogus, 'index'));
        vi.stubEnv('GIT_WORK_TREE', bogus);
        try {
            expect(sendsHeadPlusNamedPaths()).toEqual({ committed: true });
        } finally {
            vi.unstubAllEnvs();
        }
    });
});
