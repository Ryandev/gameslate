import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { STANDALONE_CHECKS } from '../tools/ui-check-standalone.mjs';
import { afterEach, describe, expect, it } from 'vitest';
import { findAvahiName } from '../packages/daemon/src/tls/https-name.js';
import {
    WEBKIT_PATH_ENV,
    WEBKIT_SOCKET_ENV,
    launchWebkit,
    relayToSocket,
} from '../tools/demo-webkit.mjs';
import {
    BROWSERS_VERSION_FILE,
    BUILD_AND_DEMO,
    MAX_SHOT_BYTES,
    PRESETS_DIR_ENV,
    collectShots,
    firstLine,
    lockedVersion,
    parseLock,
    parseWsPath,
    readDemoInput,
    readDemoStamp,
    runDemo,
    stagePresets,
} from '../tools/remote-check-demo.mjs';
import { parseRunnerArgs, demoOnce, runnerLayout } from '../tools/remote-check-runner.mjs';
import { resultRecord } from '../tools/remote-check-resume.mjs';
import { checkEnv, demoEnv, sandboxed } from '../tools/remote-check-sandbox.mjs';
import { parsePlugins, pluginsEnv, readAll } from '../tools/remote-check-plugins.mjs';
import { writeProgress } from '../tools/demo-progress.mjs';
import { recordInstalled } from '../tools/demo-stamp.mjs';
import { installLocalPlugins } from '../tools/local-plugins.mjs';
import {
    cacheKey,
    cleanUp,
    prepareMirror,
    STALE_NEW_MIRROR_MS,
    pruneRunRefs,
    STALE_RUN_REF_MS,
} from '../tools/remote-check-workdir.mjs';
import type { GroupRun } from '../tools/remote-check-group.mjs';
import { ran, runnerDir } from '../tools/remote-check.mjs';
import { RUNNER_FILES, landedFor, unlandedRunnerFiles } from '../tools/runner-setup.mjs';

/*
 * The gaming PC's side of `yarn ui:demo --remote` (docs/specs/remote-check.md, REMOTE-08 to 12),
 * and the runner folds of #254, with no PC, no network and no browser.
 */

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = (name: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `gs-demo-pc-${name}-`));
    dirs.push(dir);
    return dir;
};
const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
const gitEnv = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
    GIT_AUTHOR_NAME: 'T',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 'T',
    GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_GLOBAL: '/dev/null',
};
const must = (cwd: string, args: string[], env: Record<string, string> = {}) => {
    const r = ran(spawnSync('git', args, { cwd, env: { ...gitEnv, ...env }, encoding: 'utf8' }));
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.why}`);
    return r.stdout.trim();
};

const RUN = '0123456789abcdef';
const TOKEN = `/${'ab'.repeat(16)}`;
const PLAYWRIGHT = '1.63.0';
const YARN_LOCK = `"playwright-core@npm:${PLAYWRIGHT}":\n  version: ${PLAYWRIGHT}\n  resolution: "playwright-core@npm:${PLAYWRIGHT}"\n`;
const release = (id: string, bytes: string) => ({
    id,
    version: '1.2.3',
    url: `https://github.com/mabelguide/mabelguide-${id}/releases/download/v1.2.3/${id}-1.2.3.zip`,
    sha256: sha256(bytes),
});
const quiet = () => {};
const ended = (status: number): Promise<GroupRun> =>
    Promise.resolve({ status, signal: null, ended: undefined, wasPaused: false, pausedMs: 0 });

/*
 * A runner folder with a demo run in it as the runner leaves it before the demo step: the mirror
 * holds the run's commit (with `files`), the run's folder is its clone, the socket is forwarded
 * and the browsers are installed for PLAYWRIGHT.
 */
function demoRunner(files: Record<string, string>) {
    const layout = runnerLayout(tmp('runner'));
    const laptop = tmp('laptop');
    must(laptop, ['init', '-q', '-b', 'main']);
    for (const [name, text] of Object.entries(files))
        fs.writeFileSync(path.join(laptop, name), text);
    must(laptop, ['add', '.']);
    must(laptop, ['commit', '-q', '-m', 'run']);
    const commit = must(laptop, ['rev-parse', 'HEAD']);
    fs.mkdirSync(path.dirname(layout.mirror('x')), { recursive: true });
    must(laptop, ['clone', '-q', '--bare', laptop, layout.mirror('x')]);
    fs.mkdirSync(layout.runs, { recursive: true });
    must(layout.runs, ['clone', '-q', laptop, layout.run(RUN)]);
    for (const dir of [layout.sockets, layout.browsers, layout.presets])
        fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(layout.socket(RUN), '');
    fs.writeFileSync(path.join(layout.browsers, BROWSERS_VERSION_FILE), `${PLAYWRIGHT}\n`);
    const args = {
        ...{ kind: 'run' as const, repo: 'x', runId: RUN, base: commit, commit },
        ...{ tree: '', commitPaths: '', job: 'demo' as const, wsPath: TOKEN },
    };
    return { layout, args, run: layout.run(RUN), laptop };
}

type Step = (command: readonly string[]) => Promise<GroupRun>;
/* runDemo's io: `step` runs the demo; the rule is the runner's, once more after a pause */
const demoIo = (step: Step, fetchBytes?: (url: string) => Promise<Buffer>) => ({
    say: quiet,
    abandoned: () => false,
    step,
    reset: () => undefined,
    again: async (s: Step, _io: unknown, command: readonly string[] = []) => [await s(command)],
    ...(fetchBytes === undefined ? {} : { fetchBytes }),
});

describe("the plugin releases a remote demo's build uses", () => {
    it("REMOTE-11: are fetched only from release URLs on GitHub, and kept only when the sha256 is the lock's", async () => {
        const cacheDir = tmp('presets');
        const into = path.join(tmp('run-presets'), RUN);
        const fetched: string[] = [];
        const lockText = JSON.stringify({ plugins: [release('n64', 'zip bytes')] });
        const fetchBytes = (url: string) => {
            fetched.push(url);
            return Promise.resolve(Buffer.from('zip bytes'));
        };
        await stagePresets({ lockText, cacheDir, into, fetchBytes, say: quiet });
        expect(fs.readFileSync(path.join(into, 'n64-1.2.3.zip'), 'utf8')).toBe('zip bytes');
        /* the next run takes it from the runner's cache */
        const next = path.join(tmp('run-presets'), RUN);
        await stagePresets({ lockText, cacheDir, into: next, fetchBytes, say: quiet });
        expect(fetched).toHaveLength(1);

        /* a cached file that isn't the lock's any more is fetched again */
        fs.writeFileSync(path.join(cacheDir, `${sha256('zip bytes')}.zip`), 'corrupted');
        await stagePresets({ lockText, cacheDir, into: next, fetchBytes, say: quiet });
        expect(fetched).toHaveLength(2);
        expect(fs.readFileSync(path.join(next, 'n64-1.2.3.zip'), 'utf8')).toBe('zip bytes');

        const tampered = JSON.stringify({ plugins: [release('ps1', 'what the lock pinned')] });
        await expect(
            stagePresets({ lockText: tampered, cacheDir, into, fetchBytes, say: quiet }),
        ).rejects.toThrow(/ps1 1\.2\.3: sha256 .* the lock says/);
        expect(fs.existsSync(path.join(into, 'ps1-1.2.3.zip'))).toBe(false);
    });

    it("REMOTE-11: go to a folder of the runner's, read-only to the sandbox, never into the run", async () => {
        const pin = release('n64', 'zip bytes');
        const { layout, args, run } = demoRunner({
            'plugins.lock.json': JSON.stringify({ plugins: [pin] }),
            'yarn.lock': YARN_LOCK,
        });
        /* the tree's code planted a link where the releases used to be copied */
        fs.symlinkSync(tmp('elsewhere'), path.join(run, '.cache'));
        const seen: string[] = [];
        const step: Step = () => {
            const staged = path.join(layout.runPresets(RUN), 'n64-1.2.3.zip');
            seen.push(fs.readFileSync(staged, 'utf8'));
            return ended(0);
        };
        await runDemo(
            layout,
            args,
            demoIo(step, () => Promise.resolve(Buffer.from('zip bytes'))),
        );
        expect(seen).toEqual(['zip bytes']);
        expect(fs.readdirSync(path.join(run, '.cache'))).toEqual([]);
        expect(path.relative(run, layout.runPresets(RUN))).toMatch(/^\.\./);
        const view = sandboxed(layout, args, ['true'], { demo: true });
        const at = view.indexOf(layout.runPresets(RUN));
        expect(view[at - 1]).toBe('--ro-bind');
        expect(demoEnv(layout, args)[PRESETS_DIR_ENV]).toBe(layout.runPresets(RUN));
    });

    it("REMOTE-11: runs the build and demo once, even after a pause: the laptop's WebKit takes one connection", async () => {
        const { layout, args } = demoRunner({
            'plugins.lock.json': '{"plugins":[]}',
            'yarn.lock': YARN_LOCK,
        });
        const steps: string[] = [];
        const said: string[] = [];
        const step: Step = command => {
            steps.push(command.join(' '));
            return Promise.resolve({
                status: 1,
                signal: null,
                ended: undefined,
                wasPaused: true,
                pausedMs: 5,
            });
        };
        const io = {
            ...demoIo(step),
            say: (line: string) => void said.push(line),
            again: demoOnce,
        };
        const result = await runDemo(layout, args, io);
        expect(result.status).toBe(1);
        const line = BUILD_AND_DEMO.join(' ');
        expect(steps).toEqual([line]);
        expect(line).toMatch(/yarn run build && .*ui-check-demo/);
        expect(said).toContain(
            'remote demo: failed after a pause for a game; run yarn ui:demo --remote again',
        );
    });

    it('REMOTE-11: the build reads the releases from the folder the runner names', () => {
        const script = fs.readFileSync(
            path.join(import.meta.dirname, '..', 'scripts', 'fetch-presets.mjs'),
            'utf8',
        );
        expect(script).toContain(`process.env.${PRESETS_DIR_ENV} ??`);
    });

    it.each([
        ['another host', { url: 'https://example.com/n64-1.2.3.zip' }],
        ['plain http', { url: 'http://github.com/a/b/releases/download/v1/n64.zip' }],
        [
            'a path that climbs',
            { url: 'https://github.com/a/../../x/releases/download/v1/n64.zip' },
        ],
        ['an owner of ..', { url: 'https://github.com/../b/releases/download/v1/n64.zip' }],
        ['a tag of ..', { url: 'https://github.com/a/b/releases/download/../n64.zip' }],
        ['a tag of .', { url: 'https://github.com/a/b/releases/download/./n64.zip' }],
        ['an id that names a path', { id: '../n64' }],
        ['a version that names a path', { version: '../1.2.3' }],
        ['no sha256', { sha256: 'abc' }],
    ])('REMOTE-11: refuses a lock with %s', (_, change) => {
        const pin = { ...release('n64', 'x'), ...change };
        expect(() => parseLock(JSON.stringify({ plugins: [pin] }))).toThrow(/won't be fetched/);
    });
});

const base64 = (text: string) => Buffer.from(text).toString('base64');
const sentPlugin = (id: string, files: Record<string, string> = {}) => ({
    id,
    files: Object.entries({
        'manifest.json': JSON.stringify({ id, version: '0.2.0' }),
        ...files,
    }).map(([name, text]) => ({ path: name, base64: base64(text) })),
});

describe('unreleased plugin builds on the PC', () => {
    it("REMOTE-33: are written into the run's own releases folder, where the build installs them over the pins, and go with the run", async () => {
        const { layout, args } = demoRunner({
            'plugins.lock.json': '{"plugins":[]}',
            'yarn.lock': YARN_LOCK,
        });
        const plugins = [sentPlugin('ps3', { 'registry/games/g/a.json': '{"a":1}' })];
        const mine = { ...args, job: 'demo-local' as const, plugins };
        const out = tmp('dist-plugins');
        const step: Step = () => {
            const dirs = pluginsEnv(layout, mine).MABEL_LOCAL_PLUGINS?.split(':') ?? [];
            expect(installLocalPlugins(dirs, out, quiet)).toEqual(['ps3']);
            return ended(0);
        };
        await runDemo(layout, mine, demoIo(step));
        expect(fs.readFileSync(path.join(out, 'ps3/registry/games/g/a.json'), 'utf8')).toBe(
            '{"a":1}',
        );
        cleanUp(layout, mine, gitEnv, quiet);
        expect(fs.readdirSync(layout.runsPresets)).toEqual([]);
    });

    it("REMOTE-33: the sandbox gets no path and no network a demo on the pins doesn't, and another run's builds are outside it", () => {
        const layout = runnerLayout('/home/user/mabel-runner');
        const other = 'fedcba9876543210';
        const pins = { repo: 'mabelguide', runId: RUN, wsPath: TOKEN };
        const local = { ...pins, plugins: [sentPlugin('ps3')] };
        const view = sandboxed(layout, local, ['true'], { demo: true });
        expect(view).toEqual(sandboxed(layout, pins, ['true'], { demo: true }));
        const dir = pluginsEnv(layout, local).MABEL_LOCAL_PLUGINS ?? '';
        expect(path.relative(layout.runPresets(RUN), dir)).toBe('local/ps3');
        expect(view[view.indexOf(layout.runPresets(RUN)) - 1]).toBe('--ro-bind');
        expect(view.filter(a => a.includes(other) || a === layout.runsPresets)).toEqual([]);
        expect(pluginsEnv(layout, { ...local, runId: other }).MABEL_LOCAL_PLUGINS).toContain(other);
    });

    it('REMOTE-33: only the demo step of a run with builds is told of them', () => {
        const layout = runnerLayout('/home/user/mabel-runner');
        expect(pluginsEnv(layout, { runId: RUN })).toEqual({});
        expect(checkEnv(layout, { runId: RUN, commitPaths: '' })).not.toHaveProperty(
            'MABEL_LOCAL_PLUGINS',
        );
    });

    it('REMOTE-33: are read after the WebKit path, whole; a cut-off send runs nothing', async () => {
        const send = (text: string) => {
            const stdin = new PassThrough();
            stdin.end(text);
            return readDemoInput('demo-local', stdin);
        };
        const text = JSON.stringify([sentPlugin('ps3')]);
        expect(await send(`${TOKEN}\n${text}`)).toEqual({
            wsPath: TOKEN,
            plugins: [sentPlugin('ps3')],
        });
        expect(await send(`${TOKEN}\n${text.slice(0, -20)}`)).toMatch(/aren't whole/);
        expect(await send(`${TOKEN}\n`)).toMatch(/aren't whole/);
        expect(await send(text)).toMatch(/WebKit endpoint .* is malformed/);
        const long = new PassThrough();
        long.end('x'.repeat(20));
        await expect(readAll(long, 10)).rejects.toThrow(/more than 10 bytes/);
    });

    it.each([
        ['climbs', [{ id: 'p', files: [{ path: '../x', base64: '' }] }], /"\.\.\/x" is refused/],
        ['is absolute', [{ id: 'p', files: [{ path: '/etc/x', base64: '' }] }], /is refused/],
        ['is a dot file', [{ id: 'p', files: [{ path: '.env', base64: '' }] }], /is refused/],
        ['is an id that climbs', [{ id: '..', files: [] }], /plugin id "\.\." is refused/],
        ['holds a list separator', [{ id: 'a:b', files: [] }], /plugin id "a:b" is refused/],
        ['is not base64', [{ id: 'p', files: [{ path: 'x', base64: '<>' }] }], /isn't base64/],
        ['is nothing', [], /no plugin builds/],
    ])('REMOTE-33: refuses again, on the PC, what %s', (_, sent, why) => {
        expect(() => parsePlugins(JSON.stringify(sent))).toThrow(why);
    });

    it('REMOTE-33: two first runs at once make one mirror, and neither fails', () => {
        const layout = runnerLayout(tmp('new-runner'));
        prepareMirror(layout, 'x', dir => {
            /* the other run gets there while this one is still making its own */
            prepareMirror(layout, 'x');
            must(dir, ['init', '-q', '--bare', '.']);
        });
        expect(fs.readdirSync(path.dirname(layout.mirror('x')))).toEqual(['x.git']);
        must(layout.mirror('x'), ['rev-parse', '--is-bare-repository']);
        const broken = runnerLayout(tmp('broken-runner'));
        expect(() =>
            prepareMirror(broken, 'x', () => {
                throw new Error('git init exited 128');
            }),
        ).toThrow(/exited 128/);
        expect(fs.readdirSync(path.dirname(broken.mirror('x')))).toEqual([]);
    });

    it('REMOTE-33: a half-made mirror is finished in its place, and old half-made ones beside it go', () => {
        const layout = runnerLayout(tmp('half-made'));
        const mirror = layout.mirror('x');
        const dir = path.dirname(mirror);
        fs.mkdirSync(path.join(mirror, 'objects'), { recursive: true });
        fs.writeFileSync(path.join(mirror, 'description'), 'cut off');
        for (const name of ['x.git.new-old', 'x.git.new-now', 'y.git.new-old'])
            fs.mkdirSync(path.join(dir, name));
        const old = new Date(Date.now() - STALE_NEW_MIRROR_MS - 60_000);
        for (const name of ['x.git.new-old', 'y.git.new-old'])
            fs.utimesSync(path.join(dir, name), old, old);
        prepareMirror(layout, 'x');
        expect(must(mirror, ['rev-parse', '--is-bare-repository'])).toBe('true');
        expect(fs.readdirSync(dir).sort()).toEqual(['x.git', 'x.git.new-now', 'y.git.new-old']);
    });

    it("REMOTE-34: the record names the builds the run's own build installed, none when it installed none", async () => {
        const { layout, args, run } = demoRunner({
            'plugins.lock.json': '{"plugins":[]}',
            'yarn.lock': YARN_LOCK,
        });
        const mine = { ...args, job: 'demo-local' as const, plugins: [sentPlugin('ps3')] };
        /* a demo step never told of the builds: the pins were built, and nothing says otherwise */
        const pinsOnly = await runDemo(
            layout,
            mine,
            demoIo(() => ended(0)),
        );
        expect(pinsOnly.builds).toEqual([]);
        fs.rmSync(layout.runPresets(RUN), { recursive: true });
        const step: Step = () => {
            recordInstalled(run, { plugins: [] }, ['ps3'], { ps3: '0.2.0' });
            return ended(0);
        };
        const ran = await runDemo(layout, mine, demoIo(step));
        const record = JSON.parse(resultRecord(mine, { ...ran, tree: 'f'.repeat(40) }));
        expect(record.builds).toEqual([{ id: 'ps3', version: '0.2.0' }]);
    });

    it("REMOTE-34: the run's job and record are its own, never the pins' demo's", () => {
        const base = ['run', 'x', RUN, 'a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40), 'Cg=='];
        expect(parseRunnerArgs([...base, 'demo-local'])).toMatchObject({ job: 'demo-local' });
        const record = resultRecord({ runId: RUN, job: 'demo-local' }, { status: 0, attempts: [] });
        expect(JSON.parse(record).job).toBe('demo-local');
    });
});

describe('the demo job on the PC', () => {
    it('REMOTE-42: an exit 0 is a pass only with a whole pass of every part, and the record keeps what the demo wrote', async () => {
        const { layout, args, run } = demoRunner({
            'plugins.lock.json': '{"plugins":[]}',
            'yarn.lock': YARN_LOCK,
        });
        const said: string[] = [];
        const demoOf = async (passed: string[]) => {
            const progress = {
                ...{ build: 'd'.repeat(64), rebuilt: false, parts: ['a', 'b'], started: ['a'] },
                passed: passed.map(name => ({ name, reach: [], checks: 3 })),
                ...{ failed: [], setAside: [] },
            };
            const step: Step = () => {
                writeProgress(run, JSON.stringify(progress));
                return ended(0);
            };
            const io = { ...demoIo(step), say: (line: string) => void said.push(line) };
            const ran = await runDemo(layout, args, io);
            expect(JSON.parse(resultRecord(args, ran)).progress).toEqual(progress);
            return ran.status;
        };
        expect(await demoOf(['a', 'b'])).toBe(0);
        expect(said).toEqual([]);
        expect(await demoOf(['a'])).toBe(1);
        expect(said.join()).toContain('it exited 0 but has not passed: no whole pass of b');
    });

    it('REMOTE-09: reads the lock from the mirror, not from the run the sandbox wrote', async () => {
        const pin = release('n64', 'zip bytes');
        const { layout, args, run } = demoRunner({
            'plugins.lock.json': JSON.stringify({ plugins: [pin] }),
            'yarn.lock': YARN_LOCK,
        });
        /* the run's own git, rewritten by the tree's code, says there are no pins */
        fs.rmSync(path.join(run, '.git'), { recursive: true });
        const fetched: string[] = [];
        const fetchBytes = (url: string) => {
            fetched.push(url);
            return Promise.resolve(Buffer.from('zip bytes'));
        };
        await runDemo(
            layout,
            args,
            demoIo(() => ended(0), fetchBytes),
        );
        expect(fetched).toEqual([pin.url]);
    });

    it.each([
        ['no socket was forwarded', 'socket', /isn't forwarded/],
        ['the tree has no plugin lock', 'lock', /no plugins\.lock\.json/],
        [
            "the PC's browsers are another Playwright's",
            'browsers',
            /Playwright 1\.62\.0's, the tree locks 1\.63\.0: run yarn runner:setup/,
        ],
        ['the browsers were never installed', 'none', /Playwright undefined's/],
    ])('REMOTE-12: fails before the demo runs when %s', async (_, what, why) => {
        const { layout, args } = demoRunner({
            ...(what === 'lock' ? {} : { 'plugins.lock.json': '{"plugins":[]}' }),
            'yarn.lock': YARN_LOCK,
        });
        if (what === 'socket') fs.rmSync(layout.socket(RUN));
        const version = path.join(layout.browsers, BROWSERS_VERSION_FILE);
        if (what === 'browsers') fs.writeFileSync(version, '1.62.0\n');
        if (what === 'none') fs.rmSync(version);
        const steps: string[] = [];
        const step: Step = command => {
            steps.push(command.join(' '));
            return ended(0);
        };
        await expect(runDemo(layout, args, demoIo(step))).rejects.toThrow(why);
        expect(steps).toEqual([]);
    });

    it("REMOTE-09: a failed demo is the run's status, with its stamp left out", async () => {
        const { layout, args } = demoRunner({
            'plugins.lock.json': '{"plugins":[]}',
            'yarn.lock': YARN_LOCK,
        });
        const result = await runDemo(
            layout,
            args,
            demoIo(() => ended(1)),
        );
        expect(result).toMatchObject({ status: 1, demo: undefined, shots: 0 });
    });

    it("REMOTE-09: the stamp the demo wrote is the record's", async () => {
        const { layout, args, run } = demoRunner({
            'plugins.lock.json': '{"plugins":[]}',
            'yarn.lock': YARN_LOCK,
        });
        const hash = sha256('{"plugins":[]}');
        const step: Step = () => {
            fs.mkdirSync(path.join(run, '.cache'), { recursive: true });
            fs.writeFileSync(
                path.join(run, '.cache/demo-passed.json'),
                JSON.stringify({ lock: hash }),
            );
            return ended(0);
        };
        const result = await runDemo(layout, args, demoIo(step));
        expect(result).toMatchObject({ status: 0, demo: hash });
        const record = JSON.parse(resultRecord(args, { ...result, tree: 'f'.repeat(40) }));
        expect(record).toMatchObject({
            run: RUN,
            job: 'demo',
            tree: 'f'.repeat(40),
            status: 0,
            demo: hash,
        });
        expect(record.attempts).toEqual([{ status: 0, signal: null, pausedMs: 0 }]);
    });

    it("REMOTE-09: reads its demo's stamp, nothing from a run that wrote none, and fails on a malformed or linked one", () => {
        const run = tmp('run');
        expect(readDemoStamp(run)).toBeUndefined();
        fs.mkdirSync(path.join(run, '.cache'));
        expect(readDemoStamp(run)).toBeUndefined();
        const stamp = path.join(run, '.cache/demo-passed.json');
        fs.writeFileSync(stamp, '{"lock":"not a hash"}');
        /* there but unreadable: the writer changed, which isn't "nothing stamped" */
        expect(() => readDemoStamp(run)).toThrow(/holds no lock/);
        const hash = sha256('lock');
        fs.writeFileSync(stamp, JSON.stringify({ lock: hash }));
        expect(readDemoStamp(run)).toBe(hash);
        /* a link to a file elsewhere on the PC is never read */
        const elsewhere = path.join(tmp('elsewhere'), 'stamp.json');
        fs.writeFileSync(elsewhere, JSON.stringify({ lock: hash }));
        fs.rmSync(stamp);
        fs.symlinkSync(elsewhere, stamp);
        expect(() => readDemoStamp(run)).toThrow(/isn't a plain file/);
        fs.rmSync(path.join(run, '.cache'), { recursive: true });
        fs.symlinkSync(path.dirname(elsewhere), path.join(run, '.cache'));
        fs.renameSync(elsewhere, path.join(path.dirname(elsewhere), 'demo-passed.json'));
        expect(() => readDemoStamp(run)).toThrow(/isn't a plain file/);
    });
});

describe('screenshots on the PC', () => {
    it('REMOTE-10: only plain PNGs at the top of .harness are kept, within the size limits', () => {
        const run = tmp('run');
        const harness = path.join(run, '.harness');
        fs.mkdirSync(path.join(harness, 'sub'), { recursive: true });
        fs.writeFileSync(path.join(harness, 'demo-doom-map.png'), 'png');
        fs.writeFileSync(path.join(harness, 'notes.txt'), 'text');
        fs.writeFileSync(path.join(harness, 'sub', 'deep.png'), 'png');
        fs.writeFileSync(path.join(harness, 'huge.png'), Buffer.alloc(MAX_SHOT_BYTES + 1));
        fs.symlinkSync('/etc/hostname', path.join(harness, 'link.png'));
        /* a FIFO would block a plain open forever, and the runner with it */
        expect(spawnSync('mkfifo', [path.join(harness, 'fifo.png')]).status).toBe(0);
        const kept = tmp('kept');
        expect(collectShots(run, kept)).toEqual({ copied: 1, skipped: 5 });
        expect(fs.readdirSync(kept)).toEqual(['demo-doom-map.png']);

        /* and, in name order, no more than the total */
        const capped = tmp('capped');
        fs.writeFileSync(path.join(harness, 'demo-a.png'), 'aaaa');
        expect(collectShots(run, capped, { each: 10, total: 5 })).toEqual({
            copied: 1,
            skipped: 6,
        });
        expect(fs.readdirSync(capped)).toEqual(['demo-a.png']);
    });

    it('REMOTE-10: none from a run with no .harness, and none through a .harness that is a link', () => {
        const run = tmp('run');
        expect(collectShots(run, tmp('none'))).toEqual({ copied: 0, skipped: 0 });
        const elsewhere = tmp('player-files');
        fs.writeFileSync(path.join(elsewhere, 'photo.png'), 'private');
        fs.symlinkSync(elsewhere, path.join(run, '.harness'));
        const kept = tmp('kept');
        expect(collectShots(run, kept)).toEqual({ copied: 0, skipped: 1 });
        expect(fs.readdirSync(kept)).toEqual([]);
    });
});

describe("a remote demo's WebKit, from the PC", () => {
    const layout = runnerLayout('/home/user/mabel-runner');
    const args = { repo: 'mabelguide', runId: RUN, wsPath: TOKEN };
    const binds = (cmd: string[]) =>
        cmd.flatMap((a, i) =>
            a.endsWith('bind') || a.endsWith('bind-try') ? [`${a} ${cmd[i + 1]}`] : [],
        );

    it("REMOTE-12: the demo's sandbox gets the run's socket, and the browsers read-only; a check's gets neither", () => {
        const demo = binds(sandboxed(layout, args, ['true'], { demo: true }));
        expect(demo).toContain(`--bind ${layout.socket(RUN)}`);
        expect(demo).toContain(`--ro-bind ${layout.browsers}`);
        expect(demo).not.toContain(`--bind ${layout.browsers}`);
        const check = binds(sandboxed(layout, args, ['true']));
        const reaches = (b: string) => [layout.sockets, layout.browsers].some(d => b.includes(d));
        expect(check.some(reaches)).toBe(false);
        /* the networked fetch of a demo never reaches the laptop's browser */
        const fetch = binds(sandboxed(layout, args, ['true'], { demo: true, network: true }));
        expect(fetch.some(b => b.includes(layout.sockets))).toBe(false);
    });

    it("REMOTE-06: every step may write the run's own git (a postinstall's git config): nothing binds it read-only", () => {
        /* 2026-12-23: a read-only .git failed idtech1's, gamecube's and four more repos' installs
         * (git config core.hooksPath, exit 255) on the shared runner */
        const view = binds(sandboxed(layout, args, ['true'], { demo: true }));
        const git = path.join(layout.run(RUN), '.git');
        expect(view.filter(b => b.includes(git))).toEqual([]);
        expect(view).toContain(`--bind ${layout.run(RUN)}`);
    });

    it('REMOTE-12: only the demo step is told the socket and the token; the install and the check never are', () => {
        const demo = demoEnv(layout, args);
        expect(demo[WEBKIT_SOCKET_ENV]).toBe(layout.socket(RUN));
        expect(demo[WEBKIT_PATH_ENV]).toBe(TOKEN);
        expect(demo.PLAYWRIGHT_BROWSERS_PATH).toBe(layout.browsers);
        const env = checkEnv(layout, { runId: RUN, commitPaths: '' });
        expect(Object.values(env)).not.toContain(TOKEN);
        const named = Object.keys(env).filter(
            k => k.includes('WEBKIT') || k.startsWith('PLAYWRIGHT'),
        );
        expect(named).toEqual([]);
    });

    it("REMOTE-12: takes the token on stdin, never as an argument, and only in the endpoint's shape", async () => {
        const base = ['run', 'x', RUN, 'a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40), 'Cg=='];
        expect(parseRunnerArgs([...base, 'demo'])).toMatchObject({ kind: 'run', job: 'demo' });
        expect(parseRunnerArgs(base)).toMatchObject({ kind: 'run', job: 'check' });
        expect(parseRunnerArgs([...base, 'demo', TOKEN])).toMatch(/^usage/);
        expect(parseRunnerArgs([...base, 'deploy'])).toMatch(/job "deploy" is malformed/);
        expect(parseWsPath(`${TOKEN}\n`)).toEqual({ wsPath: TOKEN });
        expect(parseWsPath('/x; rm -rf ~')).toMatch(/malformed/);
        expect(parseWsPath('/abc')).toMatch(/malformed/);
        expect(parseWsPath(`${TOKEN}0`)).toMatch(/malformed/);

        const stdin = new PassThrough();
        const line = firstLine(stdin);
        stdin.write(`${TOKEN.slice(0, 10)}`);
        stdin.write(`${TOKEN.slice(10)}\nmore`);
        expect(await line).toBe(TOKEN);
        const closed = new PassThrough();
        const none = firstLine(closed);
        closed.end('partial');
        expect(await none).toBe('partial');
    });

    it('REMOTE-12: the socket and screenshots are asked for by run, each its own', () => {
        expect(parseRunnerArgs(['socket', RUN])).toEqual({ kind: 'socket', runId: RUN });
        expect(parseRunnerArgs(['shots', RUN])).toEqual({ kind: 'shots', runId: RUN });
        expect(parseRunnerArgs(['shots', '../x'])).toMatch(/run "..\/x" is malformed/);
        expect(parseRunnerArgs(['socket'])).toMatch(/^usage/);
        expect(layout.socket(RUN)).not.toBe(layout.socket('fedcba9876543210'));
        expect(path.dirname(layout.socket(RUN))).toBe(layout.sockets);
    });

    it('REMOTE-12: a check of its own leaves WebKit to the demo in a remote run, whose one client that is', () => {
        /* why: on 2026-12-26 a new check launched its own WebKit, which the PC hasn't got, and
         * every remote demo failed on it while CI's and a laptop's passed */
        const tools = path.join(import.meta.dirname, '../tools');
        const openers = STANDALONE_CHECKS.map(name => ({
            name,
            text: fs.readFileSync(path.join(tools, name), 'utf8'),
        })).filter(({ text }) => /\bwebkit\b[^}]*\} from 'playwright/.test(text));
        expect(openers.map(o => o.name)).toContain('ui-check-place-plate.mjs');
        for (const { name, text } of openers) {
            expect(text, name).toContain('process.env[WEBKIT_PATH_ENV] ? []');
            expect(text, name).not.toMatch(/\bwebkit\.launch\(/);
        }
    });

    it('REMOTE-12: launches WebKit here unless both of the remote variables are set, and refuses one alone', async () => {
        const calls: string[] = [];
        const webkit = {
            launch: () => {
                calls.push('launch');
                return Promise.resolve('browser here');
            },
            connect: (ws: string, o: { exposeNetwork: string }) => {
                calls.push(`connect ${ws.replace(/:\d+\//, ':<port>/')} ${o.exposeNetwork}`);
                /* closing at once: the relay ends with the browser */
                return Promise.resolve({ on: (_: string, done: () => void) => done() });
            },
        };
        /* @ts-expect-error a fake BrowserType: only what launchWebkit calls */
        expect(await launchWebkit(webkit, {})).toBe('browser here');
        await expect(
            /* @ts-expect-error as above */
            launchWebkit(webkit, { [WEBKIT_SOCKET_ENV]: '/tmp/x.sock' }),
        ).rejects.toThrow(/come together/);
        const socketPath = path.join(tmp('sock'), 'w.sock');
        /* @ts-expect-error as above */
        await launchWebkit(webkit, { [WEBKIT_SOCKET_ENV]: socketPath, [WEBKIT_PATH_ENV]: TOKEN });
        expect(calls).toEqual([
            'launch',
            `connect ws://127.0.0.1:<port>${TOKEN}?browser=webkit <loopback>`,
        ]);
    });

    it('REMOTE-12: a local launch that fails says how to install WebKit', async () => {
        const webkit = { launch: () => Promise.reject(new Error("Executable doesn't exist")) };
        /* @ts-expect-error as above */
        await expect(launchWebkit(webkit, {})).rejects.toThrow(/yarn playwright install webkit/);
    });

    it('REMOTE-12: the relay carries bytes both ways between its loopback port and the socket', async () => {
        const socketPath = path.join(tmp('relay'), 'w.sock');
        const upstream = net.createServer(c => c.on('data', d => c.write(`echo:${String(d)}`)));
        await new Promise<void>(r => upstream.listen(socketPath, r));
        const relay = await relayToSocket(socketPath);
        try {
            const reply = await new Promise<string>((resolve, reject) => {
                const c = net.connect(relay.port, '127.0.0.1', () => c.write('hi'));
                c.on('data', d => {
                    resolve(String(d));
                    c.end();
                });
                c.on('error', reject);
            });
            expect(reply).toBe('echo:hi');
        } finally {
            relay.close();
            upstream.close();
        }
    });
});

describe("the sandbox's busctl", () => {
    const shim = path.join(import.meta.dirname, '..', 'deploy', 'gs-runner-busctl');
    const run = (_: string, args: readonly string[]) => {
        const r = spawnSync(shim, [...args], { encoding: 'utf8' });
        return r.status === 0
            ? Promise.resolve(r.stdout)
            : Promise.reject(new Error(`busctl failed: ${r.stderr}`));
    };

    it("REMOTE-06: tells the daemon there's no avahi, as on a system without it, so the network switch works", async () => {
        await expect(findAvahiName(run)).resolves.toBeNull();
    });

    it('REMOTE-06: answers no other call', async () => {
        await expect(run('busctl', ['--system', 'list'])).rejects.toThrow(/no system bus/);
    });
});

describe('the runner folds', () => {
    it("REMOTE-01: a workspace's package.json changes the node_modules cache, a doc doesn't", () => {
        const repo = tmp('ws');
        must(repo, ['init', '-q', '-b', 'main']);
        fs.writeFileSync(path.join(repo, 'yarn.lock'), 'lock\n');
        fs.writeFileSync(path.join(repo, 'package.json'), '{}\n');
        fs.mkdirSync(path.join(repo, 'packages/web'), { recursive: true });
        fs.writeFileSync(path.join(repo, 'packages/web/package.json'), '{"bin":{"a":"a.js"}}\n');
        must(repo, ['add', '.']);
        must(repo, ['commit', '-q', '-m', 'one']);
        const first = cacheKey(repo, 'HEAD', gitEnv);
        fs.writeFileSync(path.join(repo, 'packages/web/package.json'), '{"bin":{"b":"b.js"}}\n');
        must(repo, ['commit', '-q', '-am', 'two']);
        const second = cacheKey(repo, 'HEAD', gitEnv);
        expect(second).not.toBe(first);
        fs.writeFileSync(path.join(repo, 'README.md'), 'docs\n');
        must(repo, ['add', '.']);
        must(repo, ['commit', '-q', '-m', 'docs only']);
        expect(cacheKey(repo, 'HEAD', gitEnv)).toBe(second);
        /* a workspace in a folder git would quote (non-ASCII) counts too */
        fs.mkdirSync(path.join(repo, 'packages/wéb'), { recursive: true });
        fs.writeFileSync(path.join(repo, 'packages/wéb/package.json'), '{}\n');
        must(repo, ['add', '.']);
        must(repo, ['commit', '-q', '-m', 'quoted']);
        expect(cacheKey(repo, 'HEAD', gitEnv)).not.toBe(second);
    });

    it("removes a dead laptop's run refs once they are a week old, and keeps newer ones", () => {
        const mirror = tmp('mirror');
        must(mirror, ['init', '-q', '--bare']);
        const laptop = tmp('laptop');
        must(laptop, ['init', '-q', '-b', 'main']);
        fs.writeFileSync(path.join(laptop, 'a'), 'a');
        must(laptop, ['add', '.']);
        const now = Date.UTC(2026, 11, 23);
        const at = (ms: number) => `${Math.floor(ms / 1000)} +0000`;
        const commitAt = (ms: number) =>
            must(laptop, ['commit-tree', must(laptop, ['write-tree']), '-m', 'run'], {
                GIT_COMMITTER_DATE: at(ms),
                GIT_AUTHOR_DATE: at(ms),
            });
        const old = commitAt(now - STALE_RUN_REF_MS - 60_000);
        const recent = commitAt(now - STALE_RUN_REF_MS + 60_000);
        must(laptop, ['push', '-q', mirror, `${old}:refs/mabel-runs/aaaaaaaaaaaaaaaa`]);
        must(laptop, ['push', '-q', mirror, `${recent}:refs/mabel-runs/bbbbbbbbbbbbbbbb`]);
        expect(pruneRunRefs(mirror, now, gitEnv)).toEqual(['refs/mabel-runs/aaaaaaaaaaaaaaaa']);
        expect(must(mirror, ['for-each-ref', '--format=%(refname)'])).toBe(
            'refs/mabel-runs/bbbbbbbbbbbbbbbb',
        );
        /* a ref with no commit date is never taken for an old one */
        const tree = must(mirror, ['rev-parse', `${recent}^{tree}`]);
        must(mirror, ['update-ref', 'refs/mabel-runs/cccccccccccccccc', tree]);
        expect(() => pruneRunRefs(mirror, now, gitEnv)).toThrow(/names no commit with a date/);
        expect(must(mirror, ['for-each-ref', '--format=%(refname)']).split('\n')).toHaveLength(2);
    });

    it("REMOTE-12: the runner's Playwright check reads the version the tree's yarn.lock resolves", () => {
        expect(lockedVersion(YARN_LOCK, 'playwright-core')).toBe(PLAYWRIGHT);
        expect(lockedVersion(YARN_LOCK, 'playwright')).toBeUndefined();
        expect(lockedVersion('', 'playwright-core')).toBeUndefined();
    });

    it('the setup copies every module the runner imports, so the PC never runs on a stale one', () => {
        const root = path.join(import.meta.dirname, '..');
        const missing: string[] = [];
        for (const file of RUNNER_FILES.filter(f => f.endsWith('.mjs'))) {
            const text = fs.readFileSync(path.join(root, file), 'utf8');
            for (const [, spec] of text.matchAll(/from '(\.\/[^']+)'/g)) {
                const imported = path.join(path.dirname(file), spec ?? '');
                if (!RUNNER_FILES.includes(imported)) missing.push(`${file} → ${imported}`);
            }
        }
        expect(missing).toEqual([]);
    });

    it("the setup sends only a landed runner: every agent's checks share the PC's", () => {
        const answer =
            (diff: string, others: string, status = 0) =>
            (args: readonly string[]) => ({
                status,
                stdout: args[0] === 'diff' ? diff : others,
            });
        expect(unlandedRunnerFiles(answer('', ''))).toEqual({ kind: 'landed' });
        expect(
            unlandedRunnerFiles(answer('tools/remote-check-sandbox.mjs\n', 'deploy/gs-x\n')),
        ).toEqual({
            kind: 'unlanded',
            files: ['tools/remote-check-sandbox.mjs', 'deploy/gs-x'],
        });
        expect(unlandedRunnerFiles(answer('', '', 128))).toMatchObject({ kind: 'unknown' });
        const asked: string[][] = [];
        unlandedRunnerFiles(args => {
            asked.push([...args]);
            return { status: 0, stdout: '' };
        });
        expect(asked[0]?.slice(0, 3)).toEqual(['diff', '--name-only', 'origin/main']);
        expect(asked[0]).toEqual(
            expect.arrayContaining([...RUNNER_FILES, 'deploy/gs-runner-install.sh']),
        );
    });

    it('a runner change is tried in a runner folder of its own; the shared one is the default', () => {
        expect(runnerDir({})).toBe('mabel-runner');
        expect(runnerDir({ MABEL_RUNNER_DIR: '' })).toBe('mabel-runner');
        /* every runner's slots are the shared folder's, so the limit holds for the machine */
        expect(runnerLayout('/home/user/mabel-runner-rc290').slots).toBe(
            path.join(os.homedir(), 'mabel-runner', 'slots'),
        );
        const unlanded = (...files: string[]) => ({ kind: 'unlanded' as const, files });
        const games = 'tools/remote-check-games.mjs';
        const sandbox = 'tools/remote-check-sandbox.mjs';
        expect(landedFor('mabel-runner', unlanded(games))).toEqual(unlanded(games));
        expect(landedFor('mabel-runner-rc290', unlanded(games))).toEqual({ kind: 'landed' });
        expect(landedFor('mabel-runner-rc290', unlanded(games, sandbox))).toEqual(
            unlanded(sandbox),
        );
        expect(landedFor('mabel-runner-rc290', { kind: 'unknown', why: 'x' })).toEqual({
            kind: 'unknown',
            why: 'x',
        });
        expect(runnerDir({ MABEL_RUNNER_DIR: 'mabel-runner-rc290' })).toBe('mabel-runner-rc290');
        for (const bad of ['../x', 'mabel-runner/../.ssh', 'runner', 'mabel-runner-A B'])
            expect(() => runnerDir({ MABEL_RUNNER_DIR: bad })).toThrow(/isn't mabel-runner/);
    });

    it.runIf(process.platform === 'linux')(
        "a developer's runner takes no checks a day after its install; the shared one isn't timed",
        () => {
            const gsCheck = path.join(import.meta.dirname, '..', 'deploy', 'gs-check');
            const run = (name: string, installedAgoMin?: number) => {
                const root = path.join(tmp('runners'), name);
                fs.mkdirSync(path.join(root, 'bin'), { recursive: true });
                fs.mkdirSync(path.join(root, 'node/bin'), { recursive: true });
                fs.copyFileSync(gsCheck, path.join(root, 'bin/gs-check'));
                fs.writeFileSync(path.join(root, 'node/bin/node'), '#!/bin/sh\necho ran\n', {
                    mode: 0o755,
                });
                if (installedAgoMin !== undefined) {
                    fs.writeFileSync(path.join(root, 'installed'), '');
                    const at = new Date(Date.now() - installedAgoMin * 60_000);
                    fs.utimesSync(path.join(root, 'installed'), at, at);
                }
                return spawnSync('bash', [path.join(root, 'bin/gs-check'), 'ping'], {
                    encoding: 'utf8',
                });
            };
            expect(run('mabel-runner-rc290', 60).stdout).toBe('ran\n');
            const old = run('mabel-runner-rc290', 25 * 60);
            expect(old.status).toBe(1);
            expect(old.stderr).toContain('installed over a day ago');
            expect(run('mabel-runner-rc290').status).toBe(1);
            expect(run('mabel-runner', 25 * 60).stdout).toBe('ran\n');
        },
        30_000,
    );
});
