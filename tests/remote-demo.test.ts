import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { undemoedReason, writeRemoteDemoStamp } from '../tools/demo-stamp.mjs';
import { SSH_FAILED, SSH_OPTIONS, ran } from '../tools/remote-check.mjs';
import {
    configForwards,
    forwardOptions,
    keepShots,
    remoteDemo,
    scanPlugins,
    workingTree,
    type RemoteDemoDeps,
} from '../tools/remote-demo.mjs';
import { HIDDEN_TOO, serveWebkit, webkitNamespace } from '../tools/remote-demo-webkit.mjs';
import { parsePlugins, type SentPlugin } from '../tools/remote-check-plugins.mjs';
import { demoPlace, extractorGates, runAt } from '../tools/ui-demo.mjs';
import { stepsFor } from '../tools/verify.mjs';
import { admitUpgrade, isSwitch } from '../tools/webkit-server.mjs';

/*
 * The laptop's side of `yarn ui:demo --remote` (docs/specs/remote-check.md, REMOTE-08 to 13),
 * with no PC and no browser: a real git repo, fakes for ssh and the WebKit server. The PC's side
 * is tests/remote-demo-runner.test.ts.
 */

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = (name: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `gs-demo-${name}-`));
    dirs.push(dir);
    return dir;
};
/* a socket's path holds 107 bytes, and on the PC's check runner the suite's own folder takes 68 of them */
const socketHome = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's-'));
    dirs.push(dir);
    return dir;
};
const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');

/* git with no GIT_* of the outer repo (a pre-commit hook sets them) and a fixed identity */
const gitEnv = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
    GIT_AUTHOR_NAME: 'T',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 'T',
    GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_GLOBAL: '/dev/null',
};
const gitIn =
    (cwd: string) =>
    (args: readonly string[], env: Record<string, string> = {}) =>
        ran(spawnSync('git', args, { cwd, env: { ...gitEnv, ...env }, encoding: 'utf8' }));
const must = (cwd: string, args: string[]) => {
    const r = gitIn(cwd)(args);
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.why}`);
    return r.stdout.trim();
};

const RUN = '0123456789abcdef';
const TOKEN = `/${'ab'.repeat(16)}`;
const SOCKET = '/home/user/mabel-runner/sockets/0123456789abcdef.sock';
const LAPTOP_SOCKET = '/tmp/mabel-remote-demo-x/webkit-y/webkit.sock';
/* the working tree's lock, unstaged: HEAD's differs, so a read of HEAD's shows */
const LOCK_TEXT = '{"plugins":[]}\n';
const HEAD_LOCK = '{"plugins":["at HEAD"]}\n';
const PLAYWRIGHT = '1.63.0';
const YARN_LOCK = `"playwright-core@npm:${PLAYWRIGHT}":\n  version: ${PLAYWRIGHT}\n  resolution: "playwright-core@npm:${PLAYWRIGHT}"\n`;

/* a laptop repo: a commit, then a tracked change, a deletion, a new file and an ignored one */
function laptopRepo() {
    const repo = tmp('laptop');
    must(repo, ['init', '-q', '-b', 'main']);
    fs.writeFileSync(path.join(repo, '.gitignore'), '.env.local\n');
    fs.writeFileSync(path.join(repo, 'plugins.lock.json'), HEAD_LOCK);
    fs.writeFileSync(path.join(repo, 'yarn.lock'), YARN_LOCK);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'base\n');
    fs.writeFileSync(path.join(repo, 'gone.txt'), 'deleted since\n');
    must(repo, ['add', '.']);
    must(repo, ['commit', '-q', '-m', 'base']);
    fs.writeFileSync(path.join(repo, 'plugins.lock.json'), LOCK_TEXT);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'changed, not staged\n');
    fs.writeFileSync(path.join(repo, 'new.txt'), 'new\n');
    fs.rmSync(path.join(repo, 'gone.txt'));
    fs.writeFileSync(path.join(repo, '.env.local'), 'MABEL_PC=user@192.168.1.250\n');
    return repo;
}

type Answer = { status: number; stdout?: string };
type RunSent = { args: readonly string[]; input?: string; options?: readonly string[] };

/* the laptop's side with fakes: the PC answers by the command it starts with, from `answers` */
function demoLaptop(answers: Record<string, Answer> = {}) {
    const repo = laptopRepo();
    const git = gitIn(repo);
    const calls: string[] = [];
    const sent: { range?: string; refspec?: string; run?: RunSent } = {};
    const stamps: string[] = [];
    const logs: string[] = [];
    const served: { closed: boolean }[] = [];
    const guards: string[] = [];
    const shotDirs: string[] = [];
    const scanned: SentPlugin[] = [];
    let fellBack = 0;
    const lockHash = sha256(LOCK_TEXT);
    let commit = '';
    const answer = (line: string) =>
        Object.entries(answers).find(([start]) => line.startsWith(start))?.[1];
    const deps: RemoteDemoDeps = {
        git: (args, env) => {
            const line = `git ${args.join(' ')}`;
            calls.push(`git ${args[0]}`);
            const forced = answer(line);
            if (forced !== undefined)
                return { stdout: '', ...forced, why: `exit ${forced.status}` };
            /* the push goes nowhere: what it would send is recorded */
            if (args[0] === 'push') {
                sent.refspec = String(args[args.length - 1]);
                return { status: 0, stdout: '', why: 'exit 0' };
            }
            const r = git(args, env);
            if (args[0] === 'commit-tree') commit = r.stdout.trim();
            return r;
        },
        ssh: (args, opts) => {
            const line = `ssh ${args.join(' ')}`;
            calls.push(line);
            if (args[0] === 'run') sent.run = { args, input: opts.input, options: opts.options };
            const tree = sent.run?.args[5] ?? '';
            const defaults: Record<string, string> = {
                prepare: 'ready\n',
                socket: `${SOCKET}\n`,
                result: JSON.stringify({
                    run: RUN,
                    job: sent.run?.args[7],
                    tree,
                    status: 0,
                    demo: lockHash,
                    builds: deps.localPlugins.map(dir => ({
                        id: path.basename(dir),
                        version: '0.2.0',
                    })),
                }),
            };
            const found = answer(line);
            const status = found?.status ?? 0;
            return {
                status,
                stdout: found?.stdout ?? defaults[args[0] ?? ''] ?? '',
                why: `exit ${status}`,
            };
        },
        secretScan: range => {
            sent.range = range;
            calls.push('scan');
            const status = answer('scan')?.status ?? 0;
            return { status, stdout: '', why: `exit ${status}` };
        },
        sshConfig: () => answer('ssh -G')?.stdout ?? 'hostname 192.168.1.250\nuser user\n',
        playwright: PLAYWRIGHT,
        pushUrl: 'user@192.168.1.250:mabel-runner/repos/x.git',
        repo: 'x',
        runId: RUN,
        token: TOKEN,
        nextRun: () => ({ runId: 'fedcba9876543210', token: TOKEN }),
        sleep: () => Promise.resolve(),
        guard: runId => {
            guards.push(`guard ${runId}`);
            return { done: () => void guards.push('done') };
        },
        serveWebkit: () => {
            const server = { closed: false };
            served.push(server);
            return Promise.resolve({
                socket: LAPTOP_SOCKET,
                close: () => void (server.closed = true),
            });
        },
        localPlugins: [],
        scanPlugins: plugins => {
            scanned.push(...plugins);
            calls.push('scan-plugins');
            const status = answer('scan-plugins')?.status ?? 0;
            return { status, stdout: '', why: `exit ${status}` };
        },
        fetchShots: (_, outDir) => {
            shotDirs.push(outDir);
            calls.push('shots');
            if (answer('shots')) throw new Error('the Wi-Fi dropped');
            return 2;
        },
        writeStamp: hash => void stamps.push(hash),
        tmpDir: tmp('demo-tmp'),
        outDir: tmp('demo-out'),
        log: line => void logs.push(line),
        fallback: () => {
            fellBack++;
            return { passed: true };
        },
    };
    const sentCommit = () => commit;
    const fell = () => fellBack;
    return {
        repo,
        deps,
        calls,
        sent,
        stamps,
        logs,
        served,
        guards,
        shotDirs,
        scanned,
        lockHash,
        sentCommit,
        fellBack: fell,
    };
}

/* the fake's PC answers its record with `change` made to it */
function withRecord(deps: RemoteDemoDeps, change: (was: Record<string, unknown>) => object) {
    const ssh = deps.ssh;
    deps.ssh = (args, opts) => {
        const got = ssh(args, opts);
        if (args[0] !== 'result') return got;
        const was: Record<string, unknown> = JSON.parse(got.stdout);
        return { ...got, stdout: JSON.stringify(change(was)) };
    };
}

describe('the tree a remote demo sends', () => {
    it('REMOTE-08: is the working tree as the demo here would build it: changes, deletions and new files, never an ignored one', () => {
        const repo = laptopRepo();
        const sent = workingTree(gitIn(repo), tmp('index'));
        if (sent.tree === undefined) throw new Error(sent.why);
        const files = must(repo, ['ls-tree', '-r', '--name-only', sent.tree]).split('\n');
        expect(files.sort()).toEqual([
            '.gitignore',
            'a.txt',
            'new.txt',
            'plugins.lock.json',
            'yarn.lock',
        ]);
        expect(must(repo, ['cat-file', 'blob', `${sent.tree}:a.txt`])).toBe('changed, not staged');
        expect(sent.head).toBe(must(repo, ['rev-parse', 'HEAD']));
        /* the checkout's own index is left as it was */
        expect(must(repo, ['diff', '--cached', '--name-only'])).toBe('');
    });

    it("REMOTE-08: starts from the checkout's index: a file staged and then changed goes as it is now", () => {
        const repo = laptopRepo();
        fs.writeFileSync(path.join(repo, 'staged.txt'), 'staged\n');
        must(repo, ['add', 'staged.txt']);
        /* ignored now, but tracked by the index: a fresh index would leave it out */
        fs.appendFileSync(path.join(repo, '.gitignore'), 'staged.txt\n');
        fs.writeFileSync(path.join(repo, 'staged.txt'), 'changed since\n');
        const sent = workingTree(gitIn(repo), tmp('index'));
        if (sent.tree === undefined) throw new Error(sent.why);
        expect(must(repo, ['cat-file', 'blob', `${sent.tree}:staged.txt`])).toBe('changed since');
    });

    it("REMOTE-08: sends a commit of that tree on HEAD, scanned for secrets from HEAD first, to the run's ref", async () => {
        const { repo, deps, calls, sent, sentCommit } = demoLaptop();
        expect(await remoteDemo(deps)).toEqual({ passed: true });
        const commit = sentCommit();
        const head = must(repo, ['rev-parse', 'HEAD']);
        expect(sent.range).toBe(`${head}..${commit}`);
        expect(sent.refspec).toBe(`${commit}:refs/mabel-runs/${RUN}`);
        expect(must(repo, ['rev-parse', `${commit}^`])).toBe(head);
        const tree = must(repo, ['rev-parse', `${commit}^{tree}`]);
        expect(sent.run?.args).toEqual(['run', 'x', RUN, head, commit, tree, 'Cg==', 'demo']);
        const order = calls.filter(c => c === 'scan' || c === 'git push' || c.startsWith('ssh '));
        expect(order).toEqual([
            'ssh prepare x',
            'scan',
            'git push',
            `ssh socket ${RUN}`,
            expect.stringMatching(/^ssh run /),
            `ssh result ${RUN}`,
        ]);
    });

    it('REMOTE-08: sends nothing when the secret check refuses the tree', async () => {
        const { deps, calls } = demoLaptop({ scan: { status: 1 } });
        expect(await remoteDemo(deps)).toMatchObject({
            passed: false,
            reason: expect.stringMatching(/secret check/),
        });
        expect(calls.filter(c => c === 'git push' || c.startsWith('ssh run'))).toEqual([]);
    });

    it.each([
        ['prepare answers something else', { 'ssh prepare': { status: 0, stdout: 'nope\n' } }],
        ['prepare fails', { 'ssh prepare': { status: 1 } }],
        ['the socket path is relative', { 'ssh socket': { status: 0, stdout: 'relative.sock\n' } }],
        ['the socket path has a space', { 'ssh socket': { status: 0, stdout: '/a b.sock\n' } }],
        ['the socket is an option', { 'ssh socket': { status: 0, stdout: '-oProxyCommand=x\n' } }],
        ['socket fails', { 'ssh socket': { status: 1 } }],
        ['the result command fails', { 'ssh result': { status: 1 } }],
        ['commit-tree fails', { 'git commit-tree': { status: 128 } }],
        ['the push fails', { 'git push': { status: 1 } }],
    ])('REMOTE-08: fails, and runs nothing here, when %s', async (_, answers) => {
        const { deps, stamps, fellBack } = demoLaptop(answers);
        expect((await remoteDemo(deps)).passed).toBe(false);
        expect(stamps).toEqual([]);
        expect(fellBack()).toBe(0);
    });

    it("REMOTE-08: won't put a repo name the shell would read into the PC's command line", async () => {
        const { deps, calls } = demoLaptop();
        deps.repo = 'x;y';
        expect(await remoteDemo(deps)).toMatchObject({
            passed: false,
            reason: expect.stringMatching(/won't send/),
        });
        expect(calls.filter(c => c.startsWith('ssh '))).toEqual([]);
    });

    it("REMOTE-08: fails, naming the fix, when this checkout's Playwright isn't the tree's", async () => {
        const { deps, calls } = demoLaptop();
        deps.playwright = '1.62.0';
        expect(await remoteDemo(deps)).toMatchObject({
            passed: false,
            reason: expect.stringMatching(
                /Playwright is 1\.62\.0, the tree's yarn\.lock wants 1\.63\.0: run yarn install/,
            ),
        });
        expect(calls.filter(c => c === 'git push')).toEqual([]);
    });
});

describe('the demo stamp from a remote demo', () => {
    it("REMOTE-09: is written for the tree's lock when the PC's record says the demo passed and stamped it", async () => {
        const { deps, stamps, lockHash } = demoLaptop();
        await remoteDemo(deps);
        expect(stamps).toEqual([lockHash]);
    });

    it.each([
        ['the demo there failed', { 'ssh run': { status: 1 } }],
        [
            'the connection dropped, and the PC has no record of the run',
            {
                'ssh run': { status: SSH_FAILED },
                'ssh cancel': { status: 0, stdout: 'gone\n' },
                'ssh result': { status: 1 },
            },
        ],
        ['the record says it failed', { 'ssh result': { status: 0, stdout: '{"status":1}' } }],
        ['the record is no JSON', { 'ssh result': { status: 0, stdout: 'garbled' } }],
        ["the tree's lock can't be read", { 'git cat-file blob ': { status: 128 } }],
    ])('REMOTE-09: is not written, and the run fails, when %s', async (_, answers) => {
        const { deps, stamps } = demoLaptop(answers);
        expect((await remoteDemo(deps)).passed).toBe(false);
        expect(stamps).toEqual([]);
    });

    it('REMOTE-09: is not written for a record of another tree, or of a check', async () => {
        for (const record of [{ tree: 'f'.repeat(40) }, { job: 'check' }]) {
            const { deps, stamps } = demoLaptop();
            withRecord(deps, was => ({ ...was, ...record }));
            expect((await remoteDemo(deps)).passed).toBe(false);
            expect(stamps).toEqual([]);
        }
    });

    it("REMOTE-09: passes but records nothing when the PC's demo stamped no lock, HEAD's, or another", async () => {
        for (const demo of [undefined, sha256(HEAD_LOCK), sha256('x')]) {
            const { deps, stamps, logs } = demoLaptop();
            withRecord(deps, was => ({ ...was, demo }));
            expect(await remoteDemo(deps)).toEqual({ passed: true });
            expect(stamps).toEqual([]);
            expect(logs.join('\n')).toContain('nothing recorded for a pin commit');
        }
    });

    it('REMOTE-09: the stamp written opens the hook for exactly that lock', () => {
        const root = tmp('stamp');
        writeRemoteDemoStamp(root, sha256(LOCK_TEXT));
        expect(undemoedReason(root, LOCK_TEXT)).toBeNull();
        expect(undemoedReason(root, HEAD_LOCK)).toBe('yarn ui:demo has not passed on these pins');
    });
});

describe('a remote demo whose laptop vanishes', () => {
    it('REMOTE-24: starts the watchdog before the run on the PC and ends it once the run has', async () => {
        const { deps, guards } = demoLaptop();
        let guardedAtRun: string[] = [];
        const run = deps.ssh;
        deps.ssh = (args, opts) => {
            if (args[0] === 'run') guardedAtRun = [...guards];
            return run(args, opts);
        };
        await remoteDemo(deps);
        expect(guards).toEqual([`guard ${RUN}`, 'done']);
        expect(guardedAtRun).toEqual([`guard ${RUN}`]);
    });

    it('REMOTE-24: the watchdog is ended when the run fails too', async () => {
        const { deps, guards } = demoLaptop({ 'ssh run': { status: 1 } });
        await remoteDemo(deps);
        expect(guards).toEqual([`guard ${RUN}`, 'done']);
    });

    it('REMOTE-27: a demo the PC stopped for its lapsed lease says so, not that it failed', async () => {
        const { deps } = demoLaptop({ 'ssh run': { status: 143 } });
        withRecord(deps, was => ({ ...was, status: 143, ended: 'lease' }));
        const verdict = await remoteDemo(deps);
        const reason = verdict.passed === false ? verdict.reason : '';
        expect(reason).toContain('heard nothing from this laptop for 90 s');
        expect(reason).toContain('run it again');
        expect(reason).not.toContain('exit 143');
    });
});

describe('screenshots from a remote demo', () => {
    it('REMOTE-10: come back when the demo failed', async () => {
        const { deps, calls } = demoLaptop({ 'ssh run': { status: 1 } });
        await remoteDemo(deps);
        expect(calls).toContain('shots');
    });

    it("REMOTE-10: a failed fetch is said, and doesn't decide the run or its stamp", async () => {
        const { deps, stamps, logs, lockHash } = demoLaptop({ shots: { status: 1 } });
        expect(await remoteDemo(deps)).toEqual({ passed: true });
        expect(stamps).toEqual([lockHash]);
        expect(logs.join('\n')).toContain("screenshots didn't come back: the Wi-Fi dropped");
    });

    it('REMOTE-10: here, only plain PNGs at the top of the unpacking are kept, and the rest counted', () => {
        const unpacked = tmp('unpacked');
        fs.writeFileSync(path.join(unpacked, 'baseline-doom-map.png'), 'png');
        fs.writeFileSync(path.join(unpacked, '.bashrc'), 'x');
        fs.symlinkSync('/etc/passwd', path.join(unpacked, 'link.png'));
        const out = tmp('out');
        expect(keepShots(unpacked, out)).toEqual({ copied: 1, skipped: 2 });
        expect(fs.readdirSync(out)).toEqual(['baseline-doom-map.png']);
    });
});

describe("a remote demo's WebKit, on the laptop", () => {
    it('REMOTE-12: the token goes on stdin, never as an argument, and the run asks for one forward to the server', async () => {
        const { deps, calls, sent } = demoLaptop();
        await remoteDemo(deps);
        expect(sent.run?.input).toBe(`${TOKEN}\n`);
        expect(sent.run?.options).toEqual(forwardOptions(SOCKET, LAPTOP_SOCKET));
        expect(calls.join(' ')).not.toContain(TOKEN.slice(1));
    });

    it("REMOTE-12: the run's ssh asks for that forward, and still no agent or X11", () => {
        const opts = forwardOptions(SOCKET, LAPTOP_SOCKET);
        expect(opts).not.toContain('ClearAllForwardings=yes');
        expect(opts.slice(-2)).toEqual(['-R', `${SOCKET}:${LAPTOP_SOCKET}`]);
        expect(opts).toEqual(expect.arrayContaining(['-a', '-x', 'ExitOnForwardFailure=yes']));
        const options = (list: readonly string[]) => list.filter(o => o === '-o').length;
        expect(options(opts)).toBe(options(SSH_OPTIONS));
    });

    it('REMOTE-12: sends nothing when the ssh config would open a forward of its own', async () => {
        const { deps, calls } = demoLaptop({
            'ssh -G': { status: 0, stdout: 'user user\nremoteforward 9000 localhost:22\n' },
        });
        expect(await remoteDemo(deps)).toMatchObject({
            passed: false,
            reason: expect.stringMatching(/remoteforward 9000/),
        });
        expect(calls.filter(c => c.startsWith('ssh '))).toEqual([]);
        expect(configForwards('LocalForward 1 a:2\ndynamicforward 3\nforwardagent no\n')).toEqual([
            'LocalForward 1 a:2',
            'dynamicforward 3',
        ]);
    });

    it('REMOTE-12: the server closes when the run ends, however it ends', async () => {
        const runs: Record<string, Answer>[] = [{}, { 'ssh run': { status: 1 } }];
        for (const answers of runs) {
            const { deps, served } = demoLaptop(answers);
            await remoteDemo(deps);
            expect(served).toEqual([{ closed: true }]);
        }
        const { deps, served } = demoLaptop();
        const ssh = deps.ssh;
        deps.ssh = (args, opts) => {
            if (args[0] === 'run') throw new Error('ssh would not start');
            return ssh(args, opts);
        };
        await expect(remoteDemo(deps)).rejects.toThrow(/would not start/);
        expect(served).toEqual([{ closed: true }]);
    });

    it('REMOTE-12: the server ends with the run: its namespace is killed, not asked (unshare holds SIGTERM)', async () => {
        const kills: (string | number | undefined)[] = [];
        const child = Object.assign(new EventEmitter(), {
            stdout: new PassThrough(),
            kill: (signal?: string | number) => void kills.push(signal),
        });
        const fakeSpawn = (cmd: string) => {
            expect(cmd).toBe('unshare');
            setImmediate(() => child.stdout.write('ready\n'));
            return child;
        };
        /* @ts-expect-error a fake spawn: only what serveWebkit reads */
        const server = await serveWebkit('/home/user/core', socketHome(), fakeSpawn)(TOKEN);
        expect(server.socket).toMatch(/\/webkit-[^/]+\/webkit\.sock$/);
        server.close();
        expect(kills).toEqual(['SIGKILL']);
    });

    it("REMOTE-12: runs in namespaces of its own, with the user's files and the network hidden, and only its binds back", () => {
        const argv = webkitNamespace({
            node: '/home/user/node/bin/node',
            binds: ['/home/user/node', '/home/user/core/node_modules'],
            socketDir: '/tmp/x/webkit-1',
            script: '/home/user/core/tools/webkit-server.mjs',
            args: ['/tmp/x/webkit-1/webkit.sock', TOKEN, '/home/user/core/cli.js'],
            browsers: '/home/user/.cache/ms-playwright',
        });
        expect(argv.slice(0, 2)).toEqual(['unshare', '--user']);
        expect(argv).toEqual(expect.arrayContaining(['--net', '--mount', '--pid', '--kill-child']));
        const lines = (argv[argv.length - 1] ?? '').split('\n');
        const at = (line: string) => lines.indexOf(line);
        for (const hidden of ['/home', '/tmp', '/mnt'])
            expect(at(`mount -t tmpfs gs ${hidden}`)).toBeGreaterThan(0);
        /* every bind goes back after the folders are hidden, read-only but the socket's */
        const nodeBack = at("mount -o remount,bind,ro '/home/user/node'");
        expect(nodeBack).toBeGreaterThan(at('mount -t tmpfs gs /home'));
        expect(lines).toContain("mount -o remount,bind,ro '/home/user/core/node_modules'");
        expect(lines).not.toContain("mount -o remount,bind,ro '/tmp/x/webkit-1'");
        expect(lines).toContain("mount --rbind /mnt/2 '/tmp/x/webkit-1'");
        /* nothing it runs keeps the namespace root's capabilities to undo the mounts with */
        expect(lines[lines.length - 1]).toMatch(
            /^exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs env -i HOME=\/tmp\/home /,
        );
        for (const hidden of HIDDEN_TOO) expect(lines.join('\n')).toContain(` ${hidden}`);
        expect(HIDDEN_TOO).toEqual(expect.arrayContaining(['/var/tmp', '/dev/shm', '/run']));
    });

    const proxy = 'x-playwright-proxy: <loopback>\r\nUpgrade: websocket\r\nConnection: Upgrade';
    it.each([
        ['another path', `GET /x?browser=webkit HTTP/1.1\r\n${proxy}`, /isn't WebKit/],
        ['Chromium', `GET ${TOKEN}?browser=chromium HTTP/1.1\r\n${proxy}`, /isn't WebKit/],
        [
            'Chromium by header',
            `GET ${TOKEN}?browser=webkit HTTP/1.1\r\n${proxy}\r\nX-Playwright-Browser: chromium`,
            /browser asked is chromium/,
        ],
        [
            'another network',
            `GET ${TOKEN}?browser=webkit HTTP/1.1\r\nx-playwright-proxy: *`,
            /loopback/,
        ],
        ['no network named', `GET ${TOKEN}?browser=webkit HTTP/1.1`, /loopback/],
        [
            'launch options',
            `GET ${TOKEN}?browser=webkit HTTP/1.1\r\n${proxy}\r\nx-playwright-launch-options: {}`,
            /launch options/,
        ],
        [
            'a header twice',
            `GET ${TOKEN}?browser=webkit HTTP/1.1\r\n${proxy}\r\nX-Playwright-Proxy: *`,
            /twice/,
        ],
        [
            'a plain request',
            `GET ${TOKEN}?browser=webkit HTTP/1.1\r\nx-playwright-proxy: <loopback>\r\nConnection: keep-alive`,
            /isn't a WebSocket upgrade/,
        ],
        [
            'an upgrade the Connection header does not ask for',
            `GET ${TOKEN}?browser=webkit HTTP/1.1\r\nx-playwright-proxy: <loopback>\r\nUpgrade: websocket\r\nConnection: keep-alive`,
            /doesn't say upgrade/,
        ],
        [
            'a query of its own',
            `GET ${TOKEN}?browser=webkit&proxy=* HTTP/1.1\r\n${proxy}`,
            /isn't WebKit/,
        ],
    ])('REMOTE-12: the gate refuses %s', (_, head, why) => {
        expect(admitUpgrade(head, TOKEN)).toMatch(why);
    });

    it("REMOTE-12: the gate lets through Playwright's own WebKit connect", () => {
        const head = [
            `GET ${TOKEN}?browser=webkit HTTP/1.1`,
            'Sec-WebSocket-Version: 13',
            'Connection: Upgrade',
            'Upgrade: websocket',
            'User-Agent: Playwright/1.63.0',
            'x-playwright-proxy: <loopback>',
            'x-playwright-browser: webkit',
            'Host: 127.0.0.1:41000',
        ].join('\r\n');
        expect(admitUpgrade(head, TOKEN)).toBe(true);
        expect(isSwitch('HTTP/1.1 101 Switching Protocols\r\n')).toBe(true);
        expect(isSwitch('HTTP/1.1 200 OK\r\n\r\nRunning')).toBe(false);
    });
});

/* a plugin repo's built folder, dist/<id> */
function builtPlugin(id: string) {
    const dir = path.join(tmp('plugin'), 'dist', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id, version: '0.2.0' }));
    return dir;
}

describe('a remote demo over unreleased plugin builds', () => {
    it('REMOTE-32: sends them on stdin after the WebKit path, scanned first, as a job of its own', async () => {
        const { deps, calls, sent, scanned } = demoLaptop();
        const dirs = [builtPlugin('ps3'), builtPlugin('xbox360')];
        deps.localPlugins = dirs;
        expect(await remoteDemo(deps)).toEqual({ passed: true });
        const [token, text = ''] = (sent.run?.input ?? '').split('\n');
        expect(token).toBe(TOKEN);
        expect(parsePlugins(text).map(p => p.id)).toEqual(['ps3', 'xbox360']);
        expect(sent.run?.args[7]).toBe('demo-local');
        /* the bytes scanned are the bytes sent, not another read of the folders */
        expect(scanned).toEqual(parsePlugins(text));
        expect(calls).toContain('scan-plugins');
        expect(calls.indexOf('scan-plugins')).toBeLessThan(calls.indexOf('git push'));
    });

    it('REMOTE-32: sends nothing when a build is refused, or the secret check refuses its files', async () => {
        const refused = demoLaptop();
        refused.deps.localPlugins = [tmp('not-built')];
        await expect(remoteDemo(refused.deps)).rejects.toThrow(/no manifest\.json/);
        const leaky = demoLaptop({ 'scan-plugins': { status: 1 } });
        leaky.deps.localPlugins = [builtPlugin('ps3')];
        expect(await remoteDemo(leaky.deps)).toMatchObject({
            passed: false,
            reason: expect.stringMatching(/secret check refused the plugin builds.*nothing sent/),
        });
        for (const { calls } of [refused, leaky])
            expect(calls.filter(c => c === 'git push' || c.startsWith('ssh run'))).toEqual([]);
    });

    it('REMOTE-32: the secret check finds a token in any file, names the file only, and fails when it cannot look', () => {
        const scan = scanPlugins(path.join(import.meta.dirname, '../tools/secret-patterns.ere'));
        const plugin = (text: string) => ({
            id: 'ps3',
            files: ['manifest.json', 'live.js'].map((name, i) => ({
                path: name,
                base64: Buffer.from(i === 1 ? text : '{}').toString('base64'),
            })),
        });
        expect(scan([plugin('code')]).status).toBe(0);
        const token = `ghp_${'a1B2'.repeat(9)}`;
        const found = scan([plugin(`\0\0 ${token}\n${'x'.repeat(1_000_000)}`)]);
        expect(found.status).toBe(1);
        expect(found.why).toBe('shaped like a token: ps3/live.js');
        expect(scanPlugins('/nonexistent.ere')([plugin('code')]).status).not.toBe(0);
    });

    it("REMOTE-34: passes, says so, and never writes the pins' stamp, though the PC's record holds this lock", async () => {
        const { deps, stamps, logs } = demoLaptop();
        deps.localPlugins = [builtPlugin('ps3')];
        expect(await remoteDemo(deps)).toEqual({ passed: true });
        expect(stamps).toEqual([]);
        expect(logs.join('\n')).toMatch(
            /unreleased builds of ps3 0\.2\.0, not the pins: nothing recorded for a pin commit/,
        );
    });

    it("REMOTE-34: a record of the pins' demo, or one that failed, doesn't pass it", async () => {
        for (const change of [{ job: 'demo' }, { status: 1 }]) {
            const { deps } = demoLaptop();
            deps.localPlugins = [builtPlugin('ps3')];
            withRecord(deps, was => ({ ...was, ...change }));
            expect((await remoteDemo(deps)).passed).toBe(false);
        }
    });

    it("REMOTE-34: a pass whose record doesn't name every build sent, id and version, proves nothing and fails", async () => {
        const ps3 = { id: 'ps3', version: '0.2.0' };
        for (const builds of [undefined, [], [ps3], [ps3, { id: 'xbox360', version: '0.1.0' }]]) {
            const { deps } = demoLaptop();
            deps.localPlugins = [builtPlugin('ps3'), builtPlugin('xbox360')];
            withRecord(deps, was => ({ ...was, builds }));
            expect(await remoteDemo(deps)).toMatchObject({
                passed: false,
                reason: expect.stringMatching(/doesn't say it ran over .*xbox360 0\.2\.0/),
            });
        }
    });

    it('REMOTE-34: an older runner, which refuses the job and keeps no record, names yarn runner:setup first, even when ssh broke mid-send; a failed demo does not', async () => {
        for (const status of [2, -1]) {
            const old = demoLaptop({ 'ssh run': { status }, 'ssh result': { status: 1 } });
            old.deps.localPlugins = [builtPlugin('ps3')];
            expect(await remoteDemo(old.deps)).toMatchObject({
                passed: false,
                reason: expect.stringMatching(/^run yarn runner:setup/),
            });
        }
        const failed = demoLaptop({ 'ssh run': { status: 1 } });
        failed.deps.localPlugins = [builtPlugin('ps3')];
        expect(await remoteDemo(failed.deps)).toEqual({
            passed: false,
            reason: 'the demo on the gaming PC failed (exit 1)',
        });
    });

    it('REMOTE-35: its screenshots come back into a folder named for its builds', async () => {
        const local = demoLaptop();
        local.deps.localPlugins = [builtPlugin('ps3'), builtPlugin('xbox360')];
        await remoteDemo(local.deps);
        expect(local.shotDirs).toEqual([path.join(local.deps.outDir, 'local-ps3+xbox360')]);
        const pins = demoLaptop();
        await remoteDemo(pins.deps);
        expect(pins.shotDirs).toEqual([pins.deps.outDir]);
    });

    it("REMOTE-35: the Doom extractor's check gates the pins, its own plugin's builds and any demo here, no other build", () => {
        const pc = (...localPlugins: string[]) => ({ where: 'pc' as const, localPlugins });
        const ps3 = builtPlugin('ps3');
        expect(extractorGates(pc(ps3))).toBe(false);
        expect(extractorGates(pc(ps3, builtPlugin('idtech1')))).toBe(true);
        expect(extractorGates(pc())).toBe(true);
        expect(extractorGates({ where: 'here', localPlugins: [ps3] })).toBe(true);
    });

    /* `built`: whether dist/plugins here is the builds named; `reachable`: whether the PC is */
    async function ranAt(where: 'here' | 'pc', id: string, built: boolean, reachable = true) {
        const did: string[] = [];
        const result = await runAt(
            { where, localPlugins: [builtPlugin(id)] },
            {
                notBuilt: () => (built ? undefined : 'build here first'),
                gate: () => Promise.resolve(void did.push('extractor check')),
                here: () => {
                    did.push('demo here');
                    return { passed: true };
                },
                remote: fallback => {
                    if (!reachable) return fallback();
                    did.push('demo on the PC');
                    return Promise.resolve({ passed: true });
                },
                log: line => void did.push(line),
            },
        );
        return { did, result };
    }

    it("REMOTE-35: a demo here over builds that aren't installed here, the fallback's too, fails and runs nothing", async () => {
        const refused = { passed: false, reason: 'build here first' };
        const off = await ranAt('pc', 'ps3', false, false);
        expect(off.result).toEqual(refused);
        expect(off.did).not.toContain('demo here');
        expect(await ranAt('here', 'ps3', false)).toEqual({ did: [], result: refused });
        const built = await ranAt('pc', 'ps3', true, false);
        expect(built.result).toEqual({ passed: true });
        /* the fallback is a demo here, so it has the check a demo here has, once */
        expect(built.did.slice(1)).toEqual(['extractor check', 'demo here']);
        expect((await ranAt('pc', 'idtech1', true, false)).did).toEqual([
            'extractor check',
            'demo here',
        ]);
    });

    it('DEMO-73: an unbuilt checkout stops the demo before the extractor check waits, on the PC for its plugin alone', async () => {
        const asked: (string | undefined)[] = [];
        const did: string[] = [];
        const at = (where: 'here' | 'pc') =>
            runAt(
                { where, localPlugins: [] },
                {
                    notBuilt: (_, only) => {
                        asked.push(only);
                        return 'not built here: run yarn build';
                    },
                    gate: () => Promise.resolve(void did.push('extractor check')),
                    here: () => ({ passed: true }),
                    remote: () => Promise.resolve({ passed: true }),
                    log: line => void did.push(line),
                },
            );
        const refused = { passed: false, reason: 'not built here: run yarn build' };
        expect(await at('here')).toEqual(refused);
        expect(await at('pc')).toEqual(refused);
        expect(asked).toEqual([undefined, 'idtech1']);
        expect(did).toEqual([]);
    });

    it("REMOTE-35: says in one line when the extractor's check isn't run, and needs no build here for the PC", async () => {
        const { did, result } = await ranAt('pc', 'ps3', false);
        expect(result).toEqual({ passed: true });
        expect(did).toEqual([
            expect.stringMatching(/check \(DEMO-57\) isn't run/),
            'demo on the PC',
        ]);
        expect((await ranAt('pc', 'idtech1', true)).did).toEqual([
            'extractor check',
            'demo on the PC',
        ]);
    });
});

describe('where ui:demo runs', () => {
    const none = () => undefined;

    it('REMOTE-13: on the PC with --remote or MABEL_CHECK_REMOTE=1; here otherwise', () => {
        const pins = { where: 'pc', localPlugins: [] };
        expect(demoPlace(['--remote'], {}, none)).toEqual(pins);
        expect(demoPlace([], { MABEL_CHECK_REMOTE: '1' }, none)).toEqual(pins);
        const here = { where: 'here', localPlugins: [] };
        expect(demoPlace([], { MABEL_CHECK_REMOTE: '0' }, none)).toEqual(here);
        expect(demoPlace([], {}, none)).toEqual(here);
        /* yarn verify's, over unreleased builds (REMOTE-34) */
        expect(demoPlace(['--here'], { MABEL_CHECK_REMOTE: '1' }, none)).toEqual(here);
    });

    it('REMOTE-13, REMOTE-32: here, saying why, for some games or approving screenshots; local plugin builds go to the PC', () => {
        expect(demoPlace(['--remote'], { MABEL_DEMO_GAMES: 'doom' }, none)).toEqual({
            where: 'here',
            localPlugins: [],
            why: 'MABEL_DEMO_GAMES picks some games',
        });
        const local = (name: string) =>
            name === 'MABEL_LOCAL_PLUGINS' ? '/home/user/x/dist/n64' : undefined;
        expect(demoPlace(['--remote'], {}, local)).toEqual({
            where: 'pc',
            localPlugins: ['/home/user/x/dist/n64'],
        });
        for (const env of [{ MABEL_DEMO_GAMES: 'doom' }, { MABEL_APPROVE_BASELINES: '1' }])
            expect(demoPlace(['--remote'], env, local).where).toBe('here');
        /* the PC is told no variable of this shell: an approval there would compare instead */
        expect(demoPlace(['--remote'], { MABEL_APPROVE_BASELINES: '1' }, none)).toEqual({
            where: 'here',
            localPlugins: [],
            why: 'MABEL_APPROVE_BASELINES approves screenshots in this checkout',
        });
    });

    it('REMOTE-13: here when the PC cannot be reached, before anything is sent', async () => {
        const { deps, calls, fellBack, logs } = demoLaptop({
            'ssh prepare': { status: SSH_FAILED },
        });
        expect(await remoteDemo(deps)).toEqual({ passed: true });
        expect(fellBack()).toBe(1);
        expect(calls.filter(c => /push|ssh run/.test(c))).toEqual([]);
        expect(logs.join('\n')).toContain('running the demo here instead');
    });

    it('REMOTE-13: verify passes --remote to its demo', () => {
        expect(stepsFor(['--remote']).at(-1)).toEqual(['ui:demo', '--remote']);
        expect(stepsFor([])).toEqual([['check'], ['audit:deps'], ['build'], ['ui:demo']]);
    });
});
